"""Preparation of a fictional study: copies source objects into an isolated run directory, applies the
job's fictional identity, remaps UIDs consistently and writes the step-1 manifest (announcement).

Source datasets are never modified.
"""
from __future__ import annotations

import hashlib
import json
import re
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone
from pathlib import Path

import pydicom
from pydicom.dataset import Dataset
from pydicom.uid import generate_uid

from . import __version__
from .dataset import ValidationReport, sha256_file, validate_source
from .manifest import ANNOUNCEMENT_SCHEMA, write_json

ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
NAME_RE = re.compile(r"^[A-Za-z][A-Za-z '\-]{0,63}$")
GEOMETRY = ("ImagePositionPatient", "ImageOrientationPatient", "PixelSpacing", "ImagerPixelSpacing", "SliceThickness",
            "SliceLocation", "Rows", "Columns", "BitsAllocated", "BitsStored", "HighBit", "PixelRepresentation",
            "RescaleSlope", "RescaleIntercept", "PhotometricInterpretation", "SamplesPerPixel")
# Tags written from the job (FR-SIM-004, plus Requested Procedure Description for the examination)
IDENTITY_TAGS = ("PatientName", "PatientID", "IssuerOfPatientID", "PatientBirthDate", "PatientSex", "AccessionNumber",
                 "StudyDescription", "ReferringPhysicianName", "RequestedProcedureDescription")


class PreparationError(ValueError):
    pass


@dataclass(frozen=True)
class Job:
    patient_id: str
    issuer: str | None
    family_name: str
    given_name: str
    birth_date: str | None   # YYYY-MM-DD
    sex: str
    accession_number: str | None
    study_description: str
    modality: str
    order_number: str | None = None
    requested_procedure: str | None = None
    referring_physician: str | None = None

    @staticmethod
    def from_dict(d: dict) -> tuple["Job", list[str]]:
        warnings: list[str] = []
        def s(key, default=None):
            v = d.get(key, default)
            return v.strip() if isinstance(v, str) else v
        errs = []
        pid = s("patientId")
        if not pid or not ID_RE.match(pid):
            errs.append("patientId must be 1-64 chars of letters, digits, '.', '_' or '-'")
        issuer = s("issuer")
        if issuer in ("", None):
            issuer = None
            warnings.append("issuer is empty: Issuer of Patient ID will be omitted (test scenario; ImageFlow will not auto-match)")
        elif not ID_RE.match(issuer):
            errs.append("issuer must be 1-64 chars of letters, digits, '.', '_' or '-'")
        fam, giv = s("familyName"), s("givenName")
        for k, v in (("familyName", fam), ("givenName", giv)):
            if not v or not NAME_RE.match(v):
                errs.append(f"{k} must be 1-64 letters/spaces/'/- (no '^')")
        bd = s("birthDate")
        if bd:
            try:
                parsed = date.fromisoformat(bd)
                if parsed >= date.today() or parsed.year < 1900:
                    errs.append("birthDate must be a past date after 1900")
            except ValueError:
                errs.append("birthDate must be YYYY-MM-DD")
        sex = (s("sex") or "").upper()
        if sex not in ("M", "F", "O"):
            errs.append("sex must be M, F or O")
        acc = s("accessionNumber")
        if acc in ("", None):
            acc = None
            warnings.append("accessionNumber is empty (test scenario; the study cannot be linked to an order automatically)")
        elif len(acc) > 16 or not re.match(r"^[A-Za-z0-9._-]+$", acc):
            errs.append("accessionNumber must be at most 16 chars (DICOM SH) of letters, digits, '.', '_' or '-'")
        desc = s("studyDescription") or ""
        if len(desc) > 64:
            errs.append("studyDescription must be at most 64 chars")
        mod = (s("modality") or "").upper()
        if mod not in ("CT", "MR", "DX"):
            errs.append("modality must be CT, MR or DX")
        if errs:
            raise PreparationError("invalid job: " + "; ".join(errs))
        return Job(pid, issuer, fam.upper(), giv.upper(), bd, sex, acc, desc, mod, s("orderNumber"),
                   s("requestedProcedure") or desc or None, s("referringPhysician")), warnings


def load_job(path: str | Path) -> tuple[Job, list[str]]:
    p = Path(path)
    if not p.is_file():
        raise PreparationError(f"job file not found: {p}")
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise PreparationError(f"job file is not valid JSON: {exc}") from exc
    return Job.from_dict(data)


def _remap_references(ds: Dataset, uid_map: dict[str, str]) -> int:
    """Replace every UI-valued element whose value is a remapped UID (covers Referenced SOP sequences etc.)."""
    count = 0
    def visit(dataset: Dataset):
        nonlocal count
        for elem in dataset:
            if elem.VR == "SQ":
                for item in elem.value:
                    visit(item)
            elif elem.VR == "UI" and elem.value:
                if elem.VM > 1:
                    new = [uid_map.get(str(v), str(v)) for v in elem.value]
                    if new != [str(v) for v in elem.value]:
                        elem.value, count = new, count + 1
                elif str(elem.value) in uid_map:
                    elem.value, count = uid_map[str(elem.value)], count + 1
    visit(ds)
    return count


def _pixel_hash(ds: Dataset) -> str:
    return hashlib.sha256(ds.PixelData).hexdigest()


def prepare(source: str | Path, job: Job, runs_dir: str | Path, job_warnings: list[str] | None = None) -> Path:
    report: ValidationReport = validate_source(source, job.modality)
    if not report.ok:
        raise PreparationError("source validation failed:\n  " + "\n  ".join(report.errors or ["no valid instances"]))
    studies = report.studies()
    if len(studies) != 1:
        raise PreparationError(f"a job must contain exactly one study; source contains {len(studies)}")
    run_id = str(uuid.uuid4())
    run = Path(runs_dir) / run_id
    prepared = run / "prepared"
    prepared.mkdir(parents=True)
    # one-to-one UID mapping for this run (study, series, SOP instance, frame of reference)
    uid_map: dict[str, str] = {}
    def new_uid(old: str) -> str:
        if old not in uid_map:
            uid_map[old] = generate_uid(prefix=None)  # 2.25.<uuid-integer> form (D-020)
        return uid_map[old]
    sources = sorted(report.instances, key=lambda i: (i.series_number or 0, i.series_uid, i.instance_number or 0, i.sop_instance_uid))
    for inst in sources:
        new_uid(inst.study_uid); new_uid(inst.series_uid); new_uid(inst.sop_instance_uid)
    series_out: dict[str, dict] = {}
    files_meta = []
    for idx, inst in enumerate(sources, 1):
        ds = pydicom.dcmread(inst.path)
        src_pixel = _pixel_hash(ds)
        src_geometry = {k: str(ds.get(k)) for k in GEOMETRY if k in ds}
        src_ts = str(ds.file_meta.TransferSyntaxUID)
        if "FrameOfReferenceUID" in ds:
            new_uid(str(ds.FrameOfReferenceUID))
        # identity (fictional) — only the defined tag set
        ds.PatientName = f"{job.family_name}^{job.given_name}"
        ds.PatientID = job.patient_id
        if job.issuer:
            ds.IssuerOfPatientID = job.issuer
        elif "IssuerOfPatientID" in ds:
            del ds.IssuerOfPatientID
        ds.PatientBirthDate = job.birth_date.replace("-", "") if job.birth_date else ""
        ds.PatientSex = job.sex
        ds.AccessionNumber = job.accession_number or ""
        ds.StudyDescription = job.study_description
        ds.ReferringPhysicianName = (job.referring_physician or "").replace(" ", "^", 1) if job.referring_physician else ""
        if job.requested_procedure:
            ds.RequestedProcedureDescription = job.requested_procedure[:64]
        ds.remove_private_tags()  # MC-10
        _remap_references(ds, uid_map)
        ds.file_meta.MediaStorageSOPInstanceUID = ds.SOPInstanceUID
        out = prepared / f"{idx:05d}.dcm"
        ds.save_as(out, enforce_file_format=True)
        # verify the prepared object before it can ever be sent
        chk = pydicom.dcmread(out)
        problems = []
        if _pixel_hash(chk) != src_pixel:
            problems.append("pixel data changed")
        if {k: str(chk.get(k)) for k in GEOMETRY if k in chk} != src_geometry:
            problems.append("geometry changed")
        if str(chk.file_meta.TransferSyntaxUID) != src_ts:
            problems.append("transfer syntax changed")
        if str(chk.StudyInstanceUID) != uid_map[inst.study_uid] or str(chk.SeriesInstanceUID) != uid_map[inst.series_uid] \
                or str(chk.SOPInstanceUID) != uid_map[inst.sop_instance_uid]:
            problems.append("UID mapping not applied")
        if str(chk.PatientID) != job.patient_id or str(chk.get("AccessionNumber", "")) != (job.accession_number or ""):
            problems.append("identity not applied")
        if problems:
            raise PreparationError(f"prepared object {out.name} failed verification: {', '.join(problems)}")
        sha = sha256_file(out)
        ser = series_out.setdefault(uid_map[inst.series_uid], {"seriesInstanceUid": uid_map[inst.series_uid], "modality": inst.modality,
                                                              "seriesNumber": inst.series_number, "count": 0, "instances": []})
        ser["count"] += 1
        ser["instances"].append({"sopInstanceUid": str(chk.SOPInstanceUID), "sopClassUid": inst.sop_class_uid,
                                 "transferSyntaxUid": src_ts, "file": f"prepared/{out.name}", "sha256": sha,
                                 "pixelSha256": src_pixel})  # lets the PACS side detect same-UID/different-content
        files_meta.append(out)
    expected_count = sum(s["count"] for s in series_out.values())
    announcement = {
        "schema": ANNOUNCEMENT_SCHEMA,
        "manifestId": run_id,
        "jobId": run_id,
        "simulatorVersion": __version__,
        "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "modalityProfile": job.modality,
        "studyInstanceUid": uid_map[next(iter(studies))],
        "patientId": job.patient_id,
        "issuerOfPatientId": job.issuer,
        "accessionNumber": job.accession_number,
        "orderNumber": job.order_number,
        "datasetSource": str(Path(source)),
        "expected": {"count": expected_count, "series": list(series_out.values())},
        "note": "This manifest states what the simulator intends to send. It never declares the study complete; "
                "completeness is verified against the instances actually present in the PACS.",
    }
    write_json(run / "manifest.json", announcement)
    write_json(run / "uid-map.json", {"runId": run_id, "uidMap": uid_map})
    write_json(run / "job.json", {**job.__dict__, "warnings": job_warnings or []})
    return run
