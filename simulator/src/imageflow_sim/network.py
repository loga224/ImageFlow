"""Real DICOM networking (pynetdicom): C-ECHO verification and C-STORE transmission.

Rules:
  * success is reported only from actual DIMSE responses (status 0x0000);
  * association retries are bounded and only for transient failures (connection refused/timeout,
    A-ASSOCIATE-RJ with result "rejected-transient"); permanent rejections are never retried;
  * DIMSE failure statuses are recorded and not retried automatically (use `retry`);
  * no transcoding: an instance whose transfer syntax was not accepted fails with NO_ACCEPTED_CONTEXT.
"""
from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

import pydicom
from pydicom.uid import ExplicitVRLittleEndian, ImplicitVRLittleEndian
from pynetdicom import AE, evt
from pynetdicom.sop_class import Verification

from .config import Destination
from .manifest import Run, now_iso

LE_SYNTAXES = [ExplicitVRLittleEndian, ImplicitVRLittleEndian]


# ---------------------------------------------------------------- structured log
class JsonLog:
    """JSON-lines log. Never logs patient names/birth dates or credentials."""

    def __init__(self, path: Path | None, echo: Callable[[str], None] | None = print):
        self.path, self.echo = path, echo

    def event(self, event: str, message: str | None = None, **fields) -> None:
        rec = {"ts": now_iso(), "event": event, **fields}
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(rec) + "\n")
        if self.echo and message:
            self.echo(message)


# ---------------------------------------------------------------- status classification
def classify_status(status_ds) -> tuple[str, int | None]:
    """Map a C-STORE response status dataset to an outcome (PS3.4 B.2.3, PS3.7 C)."""
    if status_ds is None or "Status" not in status_ds:
        return "FAILURE", None  # no/invalid response (timeout, abort, decode failure)
    code = int(status_ds.Status)
    if code == 0x0000:
        return "SUCCESS", code
    if code == 0x0001 or 0xB000 <= code <= 0xBFFF:
        return "WARNING", code
    return "FAILURE", code  # 0xA7xx out of resources, 0xA9xx data set mismatch, 0xCxxx cannot understand, 0x01xx/0x02xx general


def describe_rejection(assoc) -> str:
    try:
        rsp = assoc.acceptor.primitive  # A-ASSOCIATE-RJ primitive
        result = {0x01: "rejected-permanent", 0x02: "rejected-transient"}.get(rsp.result, str(rsp.result))
        source = {0x01: "service-user", 0x02: "service-provider (ACSE)", 0x03: "service-provider (presentation)"}.get(rsp.result_source, str(rsp.result_source))
        reasons_user = {0x01: "no-reason-given", 0x02: "application-context-name-not-supported", 0x03: "calling-AE-title-not-recognized",
                        0x07: "called-AE-title-not-recognized"}
        reason = reasons_user.get(rsp.diagnostic, f"diagnostic {rsp.diagnostic}") if rsp.result_source == 0x01 else f"diagnostic {rsp.diagnostic}"
        return f"{result}; source: {source}; reason: {reason}"
    except Exception:
        return "association rejected (details unavailable)"


def _rejection_is_transient(assoc) -> bool:
    try:
        return assoc.acceptor.primitive.result == 0x02
    except Exception:
        return False


def _make_ae(dest: Destination, contexts: list[tuple[str, list[str]]]) -> AE:
    ae = AE(ae_title=dest.calling_aet)
    ae.connection_timeout = dest.connection_timeout
    ae.acse_timeout = dest.acse_timeout
    ae.dimse_timeout = dest.dimse_timeout
    ae.network_timeout = dest.network_timeout
    for sop_class, syntaxes in contexts:
        ae.add_requested_context(sop_class, syntaxes)
    return ae


@dataclass
class AssociationAttempt:
    established: bool
    attempts: int
    seconds: float
    error: str | None = None
    permanent: bool = False
    assoc: object | None = None


def associate(dest: Destination, contexts, log: JsonLog, ae_factory=_make_ae, sleep=time.sleep, **ids) -> AssociationAttempt:
    """Request an association with bounded retries for transient failures only."""
    tries, backoff, t0 = 0, dest.retry_backoff, time.perf_counter()
    last_error = None
    while True:
        tries += 1
        ae = ae_factory(dest, contexts)
        log.event("association_requested", None, attempt=tries, host=dest.host, port=dest.port, calledAet=dest.called_aet, callingAet=dest.calling_aet, **ids)
        tcp = {"connected": False}  # pynetdicom reports a failed TCP connect as "aborted"; EVT_CONN_OPEN tells them apart
        assoc = ae.associate(dest.host, dest.port, ae_title=dest.called_aet,
                             evt_handlers=[(evt.EVT_CONN_OPEN, lambda event: tcp.__setitem__("connected", True))])
        if assoc.is_established:
            secs = time.perf_counter() - t0
            log.event("association_established", None, attempt=tries, seconds=round(secs, 4), **ids)
            return AssociationAttempt(True, tries, secs, assoc=assoc)
        if assoc.is_rejected:
            detail = describe_rejection(assoc)
            transient = _rejection_is_transient(assoc)
            last_error = f"association rejected by {dest.called_aet}@{dest.host}:{dest.port}: {detail}"
            log.event("association_rejected", None, attempt=tries, detail=detail, transient=transient, **ids)
            if not transient:
                return AssociationAttempt(False, tries, time.perf_counter() - t0, last_error, permanent=True)
        elif assoc.is_aborted and tcp["connected"]:
            last_error = f"association aborted by peer during negotiation ({dest.host}:{dest.port})"
            log.event("association_aborted", None, attempt=tries, **ids)
        else:
            last_error = (f"could not connect to {dest.host}:{dest.port} within {dest.connection_timeout}s "
                          f"(connection refused, unreachable or timed out)")
            log.event("association_failed", None, attempt=tries, detail=last_error, **ids)
        if tries > dest.max_retries:
            return AssociationAttempt(False, tries, time.perf_counter() - t0, last_error + f" - gave up after {tries} attempt(s)")
        log.event("association_retry", None, attempt=tries, waitSeconds=backoff, **ids)
        sleep(backoff)
        backoff *= 2


# ---------------------------------------------------------------- C-ECHO
@dataclass
class EchoResult:
    ok: bool
    message: str
    association_seconds: float | None = None
    status: int | None = None
    attempts: int = 0


def echo(dest: Destination, log: JsonLog | None = None, ae_factory=_make_ae, sleep=time.sleep) -> EchoResult:
    log = log or JsonLog(None, None)
    att = associate(dest, [(Verification, LE_SYNTAXES)], log, ae_factory, sleep, operation="C-ECHO")
    if not att.established:
        return EchoResult(False, att.error or "association failed", None, None, att.attempts)
    assoc = att.assoc
    try:
        status = assoc.send_c_echo()
        code = int(status.Status) if status is not None and "Status" in status else None
        ok = code == 0x0000
        msg = (f"C-ECHO {'succeeded' if ok else 'failed'}: association accepted by {dest.called_aet}@{dest.host}:{dest.port} "
               f"in {att.seconds * 1000:.0f} ms; response status " + (f"0x{code:04X}" if code is not None else "none (no response / timeout)"))
        log.event("c_echo", None, status=code, ok=ok)
        return EchoResult(ok, msg, att.seconds, code, att.attempts)
    finally:
        if assoc.is_established:
            assoc.release()


# ---------------------------------------------------------------- C-STORE
@dataclass
class SendReport:
    session_id: str
    association_ok: bool
    association_seconds: float | None
    association_attempts: int
    association_end: str  # RELEASED | ABORTED_BY_PEER | ABORTED_LOCAL | NOT_ESTABLISHED
    attempted: int = 0
    success: int = 0
    warning: int = 0
    failure: int = 0
    not_sent: int = 0
    duration_seconds: float = 0.0
    error: str | None = None
    permanent_failure: bool = False
    statuses: dict = field(default_factory=dict)


def send_run(run: Run, dest: Destination, sop_uids: list[str] | None = None, abort_after: int | None = None,
             log: JsonLog | None = None, progress: Callable[[str], None] | None = print, ae_factory=_make_ae, sleep=time.sleep) -> SendReport:
    """Send the run's prepared instances (all, or only `sop_uids`). Records every outcome in result.json."""
    session_id = str(uuid.uuid4())
    log = log or JsonLog(run.dir / "simulator.log.jsonl", None)
    ids = {"transmissionId": session_id, "manifestId": run.manifest_id, "studyInstanceUid": run.study_uid}
    expected = {i["sopInstanceUid"]: i for i in run.expected_instances()}
    targets = list(expected) if sop_uids is None else [u for u in sop_uids if u in expected]
    contexts_map: dict[str, set[str]] = {}
    for uid in targets:
        e = expected[uid]
        contexts_map.setdefault(e["sopClassUid"], set()).add(e["transferSyntaxUid"])
    contexts = [(sc, sorted(ts) + [s for s in LE_SYNTAXES if s not in ts]) for sc, ts in contexts_map.items()]
    t_start = time.perf_counter()
    started_at = now_iso()
    log.event("session_started", None, instances=len(targets), destination=f"{dest.called_aet}@{dest.host}:{dest.port}", callingAet=dest.calling_aet, **ids)
    rep = SendReport(session_id, False, None, 0, "NOT_ESTABLISHED")
    att = associate(dest, contexts, log, ae_factory, sleep, **ids)
    rep.association_attempts = att.attempts
    if not att.established:
        rep.error, rep.permanent_failure = att.error, att.permanent
        for uid in targets:
            run.record(uid, "NOT_SENT", None, "association not established")
        rep.not_sent = len(targets)
        _finish(run, rep, started_at, t_start, dest, log, ids)
        return rep
    assoc = att.assoc
    rep.association_ok, rep.association_seconds = True, att.seconds
    accepted = {(cx.abstract_syntax, cx.transfer_syntax[0]) for cx in assoc.accepted_contexts}
    total = len(targets)
    try:
        for n, uid in enumerate(targets, 1):
            if not assoc.is_established:
                for rest in targets[n - 1:]:
                    run.record(rest, "NOT_SENT", None, "association lost before send")
                    rep.not_sent += 1
                rep.association_end = "ABORTED_BY_PEER"
                rep.error = "association was aborted or closed by the peer during transmission"
                log.event("association_lost", None, remaining=total - n + 1, **ids)
                break
            if abort_after is not None and rep.attempted >= abort_after:
                assoc.abort()
                rep.association_end = "ABORTED_LOCAL"
                for rest in targets[n - 1:]:
                    run.record(rest, "NOT_SENT", None, f"fault injection: aborted after {abort_after}")
                    rep.not_sent += 1
                log.event("fault_injection_abort", None, after=abort_after, **ids)
                break
            e = expected[uid]
            ds = pydicom.dcmread(run.dir / e["file"])
            rep.attempted += 1
            ts = e["transferSyntaxUid"]
            if not _context_ok(accepted, e["sopClassUid"], ts):
                outcome, code, detail = "FAILURE", None, "NO_ACCEPTED_CONTEXT (SOP class / transfer syntax not accepted; no transcoding)"
            else:
                try:
                    status = assoc.send_c_store(ds)
                    outcome, code = classify_status(status)
                    detail = None if code is not None else "no response (timeout, abort or invalid response)"
                except Exception as exc:  # e.g. encoding/conversion error
                    outcome, code, detail = "FAILURE", None, f"{type(exc).__name__}: {exc}"
            run.record(uid, outcome, code, detail)
            rep.statuses[uid] = code
            setattr(rep, outcome.lower(), getattr(rep, outcome.lower()) + 1)
            log.event("c_store", None, sopInstanceUid=uid, outcome=outcome, status=code, detail=detail, index=n, of=total, **ids)
            if progress:
                progress(f"[{n:>4}/{total}] {outcome:<7} " + (f"0x{code:04X}" if code is not None else "  -   ") +
                         f"  ok={rep.success} warn={rep.warning} fail={rep.failure} remaining={total - n}")
        else:
            if assoc.is_established:
                rep.association_end = "RELEASED"
            else:
                rep.association_end = "ABORTED_BY_PEER"
                rep.error = rep.error or "association was closed by the peer during transmission"
    finally:
        if assoc.is_established:
            assoc.release()
        elif rep.association_end == "NOT_ESTABLISHED":
            rep.association_end = "ABORTED_BY_PEER"
        _finish(run, rep, started_at, t_start, dest, log, ids)
    return rep


def _context_ok(accepted: set, sop_class: str, ts: str) -> bool:
    """Exact (SOP class, TS) accepted, or a lossless switch between uncompressed little-endian syntaxes."""
    if (sop_class, ts) in accepted:
        return True
    return ts in LE_SYNTAXES and any((sop_class, t) in accepted for t in LE_SYNTAXES)


def _finish(run: Run, rep: SendReport, started_at: str, t_start: float, dest: Destination, log: JsonLog, ids: dict) -> None:
    rep.duration_seconds = time.perf_counter() - t_start
    run.add_session({"transmissionId": rep.session_id, "startedAt": started_at, "completedAt": now_iso(),
                     "destination": {"host": dest.host, "port": dest.port, "calledAet": dest.called_aet, "callingAet": dest.calling_aet},
                     "association": rep.association_end, "associationAttempts": rep.association_attempts,
                     "associationSeconds": None if rep.association_seconds is None else round(rep.association_seconds, 4),
                     "durationSeconds": round(rep.duration_seconds, 4), "attempted": rep.attempted, "success": rep.success,
                     "warning": rep.warning, "failure": rep.failure, "notSent": rep.not_sent, "error": rep.error})
    run.save()
    log.event("session_finished", None, association=rep.association_end, attempted=rep.attempted, success=rep.success, warning=rep.warning,
              failure=rep.failure, notSent=rep.not_sent, seconds=round(rep.duration_seconds, 4), error=rep.error, **ids)
