"""Command-line interface: python -m imageflow_sim <command> ...

Exit codes: 0 ok · 1 completed with warnings/failures/not-sent · 2 association not established
            3 validation/preparation error · 4 configuration/usage error
"""
from __future__ import annotations

import argparse
import json
import platform
import sys
from pathlib import Path

from . import __version__
from .config import ConfigError, load_destination
from .dataset import PROFILES, validate_source
from .manifest import Run
from .network import JsonLog, echo, send_run
from .prepare import PreparationError, load_job, prepare

DEFAULT_RUNS = Path("runs")
NONCLINICAL = "ImageFlow simulator · non-clinical · fictional/synthetic data only"


def _dest(args):
    return load_destination(getattr(args, "config", None), host=getattr(args, "host", None), port=getattr(args, "port", None),
                            called_aet=getattr(args, "called_aet", None), calling_aet=getattr(args, "calling_aet", None),
                            max_retries=getattr(args, "max_retries", None))


def cmd_env(args) -> int:
    import pydicom, pynetdicom
    print(f"imageflow-sim {__version__} | Python {platform.python_version()} | pydicom {pydicom.__version__} | pynetdicom {pynetdicom.__version__}")
    print(f"Platform: {platform.platform()}")
    try:
        d = _dest(args)
        print(f"Destination: {d.called_aet}@{d.host}:{d.port} (calling AE {d.calling_aet})")
    except ConfigError as exc:
        print(f"Destination config: INVALID — {exc}")
        return 4
    return 0


def cmd_generate(args) -> int:
    from .synthetic import generate
    try:
        paths = generate(args.modality, args.out, args.count, args.size)
    except (ValueError, FileExistsError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 4
    size = sum(p.stat().st_size for p in paths)
    print(f"Generated {len(paths)} synthetic {args.modality.upper()} object(s) ({size / 1e6:.1f} MB) in {args.out}")
    print("These are artificial phantom test objects, not medical examinations.")
    return 0


def cmd_validate(args) -> int:
    try:
        rep = validate_source(args.source, args.modality)
    except (FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 4
    print("\n".join(rep.summary_lines()))
    return 0 if rep.ok else 3


def cmd_prepare(args) -> int:
    try:
        job, warnings = load_job(args.job)
        if args.modality and args.modality != job.modality:
            print(f"ERROR: --modality {args.modality} differs from job modality {job.modality}", file=sys.stderr)
            return 4
        for w in warnings:
            print(f"WARNING: {w}")
        run = prepare(args.source, job, args.runs, warnings)
    except PreparationError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 3
    r = Run(run)
    a = r.announcement
    print(f"Prepared run: {run}")
    print(f"  Manifest ID:        {a['manifestId']}")
    print(f"  Study Instance UID: {a['studyInstanceUid']}")
    print(f"  Patient ID/issuer:  {a['patientId']} / {a['issuerOfPatientId'] or '(none)'}   Accession: {a['accessionNumber'] or '(none)'}")
    print(f"  Expected instances: {a['expected']['count']} in {len(a['expected']['series'])} series")
    return 0


def cmd_echo(args) -> int:
    try:
        d = _dest(args)
    except ConfigError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 4
    print(f"C-ECHO {d.calling_aet} -> {d.called_aet}@{d.host}:{d.port} ...")
    res = echo(d, JsonLog(Path(args.log) if args.log else None, None))
    print(res.message)
    return 0 if res.ok else 2


def _print_report(rep, run: Run) -> None:
    s = run.summary()
    print("-" * 72)
    print(f"Transmission {rep.session_id}  association: {rep.association_end}  attempts: {rep.association_attempts}")
    if rep.association_seconds is not None:
        print(f"Association established in {rep.association_seconds * 1000:.0f} ms")
    print(f"This session: attempted {rep.attempted} · success {rep.success} · warning {rep.warning} · failure {rep.failure} · "
          f"not sent {rep.not_sent} · {rep.duration_seconds:.2f} s")
    print(f"Run totals:   expected {s['expected']} · transmitted (success+warning) {s['transmitted']} · failure {s['failure']} · remaining {s['notSent']}")
    if rep.error:
        print(f"ERROR: {rep.error}")
    print("Note: C-STORE responses are the receiver's claims; completeness is verified against the PACS, not here.")


def cmd_send(args, retry: bool = False) -> int:
    try:
        run = Run(args.run)
        d = _dest(args)
        if not args.config and not args.calling_aet:  # default calling AE per modality (IFSIM_CT/MR/DX)
            from dataclasses import replace
            d = replace(d, calling_aet=f"IFSIM_{run.announcement['modalityProfile']}").validated()
    except (ConfigError, FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 4
    targets = None
    if retry:
        targets = run.pending_for_retry()
        if not targets:
            print("Nothing to retry: every instance already has a SUCCESS or WARNING response.")
            return 0
        print(f"Retrying {len(targets)} instance(s) with the same prepared objects and UIDs.")
    from . import api
    use_api = api.configured() and not args.no_manifest
    if use_api:
        try:
            st = api.announce(run)   # step 1 BEFORE any C-STORE; without it the study could never be verified complete
            print(f"Manifest announced to ImageFlow (HTTP {st})")
        except api.ApiError as exc:
            print(f"ERROR: manifest announcement failed, nothing was sent: {exc}", file=sys.stderr)
            return 4
    elif not args.no_manifest:
        print("NOTE: IMAGEFLOW_API_URL/IMAGEFLOW_API_KEY not set - manifest kept locally only (study will need manual verification).")
    print(f"{NONCLINICAL}\nSending run {run.manifest_id} ({len(targets) if targets else len(run.expected_instances())} instance(s)) "
          f"to {d.called_aet}@{d.host}:{d.port} as {d.calling_aet}")
    rep = send_run(run, d, targets, abort_after=args.abort_after, progress=None if args.quiet else print)
    _print_report(rep, run)
    if use_api:
        try:
            print(f"Transmission result reported to ImageFlow (HTTP {api.report(Run(args.run))})")
        except api.ApiError as exc:
            print(f"ERROR: result report failed (kept in result.json): {exc}", file=sys.stderr)
            return 1
    if not rep.association_ok:
        return 2
    return 0 if (rep.success == rep.attempted and rep.not_sent == 0 and rep.attempted > 0) else 1


def cmd_status(args) -> int:
    try:
        run = Run(args.run)
    except (FileNotFoundError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 4
    a, s = run.announcement, run.summary()
    if args.json:
        print(json.dumps({"announcement": {k: a[k] for k in ("manifestId", "studyInstanceUid", "patientId", "issuerOfPatientId", "accessionNumber", "modalityProfile")},
                          "summary": s, "sessions": run.result["sessions"]}, indent=2))
        return 0
    print(f"Run {a['manifestId']}  ({a['modalityProfile']})  study {a['studyInstanceUid']}")
    print(f"Expected {s['expected']} · success {s['success']} · warning {s['warning']} · failure {s['failure']} · not sent {s['notSent']}")
    for sess in run.result["sessions"]:
        print(f"  {sess['startedAt']}  {sess['association']:<16} attempted {sess['attempted']:>4}  ok {sess['success']:>4}  "
              f"warn {sess['warning']}  fail {sess['failure']}  notSent {sess['notSent']}  {sess['durationSeconds']}s" + (f"  error: {sess['error']}" if sess["error"] else ""))
    fails = [(u, r) for u, r in run.result["instances"].items() if r["outcome"] in ("FAILURE", "NOT_SENT", "PENDING")]
    for uid, r in fails[:20]:
        print(f"  {r['outcome']:<8} {uid}  status={r['dimseStatus']}  {r['detail'] or ''}")
    print("Completeness is not determined by the simulator.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m imageflow_sim", description=f"ImageFlow virtual modality simulator {__version__} ({NONCLINICAL})")
    sub = p.add_subparsers(dest="command", required=True)

    def dest_opts(sp):
        sp.add_argument("--config", help="destination JSON (see configs/destination.local.json)")
        sp.add_argument("--host"); sp.add_argument("--port", type=int)
        sp.add_argument("--called-aet", dest="called_aet"); sp.add_argument("--calling-aet", dest="calling_aet")
        sp.add_argument("--max-retries", dest="max_retries", type=int, help="extra association attempts for transient failures (0-5)")

    sp = sub.add_parser("env", help="show versions and the effective destination"); dest_opts(sp); sp.set_defaults(fn=cmd_env)
    sp = sub.add_parser("generate", help="generate synthetic phantom DICOM test objects")
    sp.add_argument("--modality", required=True, choices=sorted(PROFILES)); sp.add_argument("--out", required=True)
    sp.add_argument("--count", type=int); sp.add_argument("--size", type=int); sp.set_defaults(fn=cmd_generate)
    sp = sub.add_parser("validate", help="validate a DICOM file or directory (recursive)")
    sp.add_argument("--source", required=True); sp.add_argument("--modality", choices=sorted(PROFILES)); sp.set_defaults(fn=cmd_validate)
    sp = sub.add_parser("prepare", help="prepare a fictional study + step-1 manifest in an isolated run directory")
    sp.add_argument("--source", required=True); sp.add_argument("--job", required=True, help="job JSON (fictional patient/order)")
    sp.add_argument("--modality", choices=sorted(PROFILES)); sp.add_argument("--runs", default=str(DEFAULT_RUNS)); sp.set_defaults(fn=cmd_prepare)
    sp = sub.add_parser("echo", help="DICOM C-ECHO verification"); dest_opts(sp); sp.add_argument("--log"); sp.set_defaults(fn=cmd_echo)
    sp = sub.add_parser("send", help="send all prepared instances with C-STORE"); dest_opts(sp)
    sp.add_argument("--run", required=True); sp.add_argument("--abort-after", type=int, help="TEST ONLY: abort the association after N instances")
    sp.add_argument("--no-manifest", action="store_true", help="do not register the manifest with ImageFlow (study then needs manual verification)")
    sp.add_argument("--quiet", action="store_true"); sp.set_defaults(fn=lambda a: cmd_send(a, False))
    sp = sub.add_parser("retry", help="resend only instances without a SUCCESS/WARNING response"); dest_opts(sp)
    sp.add_argument("--run", required=True); sp.add_argument("--abort-after", type=int); sp.add_argument("--quiet", action="store_true")
    sp.add_argument("--no-manifest", action="store_true")
    sp.set_defaults(fn=lambda a: cmd_send(a, True))
    sp = sub.add_parser("status", help="show recorded transmission results"); sp.add_argument("--run", required=True)
    sp.add_argument("--json", action="store_true"); sp.set_defaults(fn=cmd_status)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.fn(args)
    except KeyboardInterrupt:
        print("Interrupted. Results recorded so far are kept in result.json.", file=sys.stderr)
        return 1
