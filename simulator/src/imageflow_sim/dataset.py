"""DICOM dataset discovery and validation. Source files are only read, never modified."""
from __future__ import annotations

import hashlib
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import pydicom
from pydicom.errors import InvalidDicomError
from pydicom.uid import ExplicitVRLittleEndian, ImplicitVRLittleEndian

# Storage SOP classes supported in Release A (DICOM PS3.4 Annex B)
CT_IMAGE = "1.2.840.10008.5.1.4.1.1.2"
MR_IMAGE = "1.2.840.10008.5.1.4.1.1.4"
DX_PRESENTATION = "1.2.840.10008.5.1.4.1.1.1.1"
CR_IMAGE = "1.2.840.10008.5.1.4.1.1.1"

SOP_CLASS_NAMES = {CT_IMAGE: "CT Image Storage", MR_IMAGE: "MR Image Storage",
                   DX_PRESENTATION: "Digital X-Ray Image Storage - For Presentation", CR_IMAGE: "Computed Radiography Image Storage"}

# modality profile -> allowed (Modality value, SOP Class UID) pairs. Data is never relabelled.
PROFILES = {
    "CT": {("CT", CT_IMAGE)},
    "MR": {("MR", MR_IMAGE)},
    "DX": {("DX", DX_PRESENTATION), ("CR", CR_IMAGE)},
}
SUPPORTED_TS = {ExplicitVRLittleEndian: "Explicit VR Little Endian", ImplicitVRLittleEndian: "Implicit VR Little Endian"}
REQUIRED = ("SOPClassUID", "SOPInstanceUID", "StudyInstanceUID", "SeriesInstanceUID", "Modality")
IMAGE_REQUIRED = ("Rows", "Columns", "BitsAllocated", "PixelData")


@dataclass
class Instance:
    path: Path
    sop_class_uid: str
    sop_instance_uid: str
    study_uid: str
    series_uid: str
    modality: str
    transfer_syntax: str
    series_number: int | None
    instance_number: int | None
    series_description: str
    study_description: str
    sha256: str


@dataclass
class ValidationReport:
    source: Path
    profile: str | None
    files_scanned: int = 0
    instances: list[Instance] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)       # blocking problems
    warnings: list[str] = field(default_factory=list)     # non-blocking notes
    duplicates_identical: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors and bool(self.instances)

    def studies(self) -> dict[str, dict[str, list[Instance]]]:
        tree: dict[str, dict[str, list[Instance]]] = defaultdict(lambda: defaultdict(list))
        for inst in self.instances:
            tree[inst.study_uid][inst.series_uid].append(inst)
        return tree

    def summary_lines(self) -> list[str]:
        lines = [f"Source: {self.source}", f"Files scanned: {self.files_scanned}  |  valid instances: {len(self.instances)}"]
        for study_uid, series in self.studies().items():
            first = next(iter(series.values()))[0]
            lines.append(f"Study {study_uid}  ({first.study_description or 'no description'})")
            for series_uid, insts in sorted(series.items(), key=lambda kv: kv[1][0].series_number or 0):
                i0 = insts[0]
                lines.append(f"  Series {i0.series_number}: {i0.modality} · {SOP_CLASS_NAMES.get(i0.sop_class_uid, i0.sop_class_uid)} · "
                             f"{len(insts)} instance(s) · {SUPPORTED_TS.get(i0.transfer_syntax, i0.transfer_syntax)} · {i0.series_description or '-'}")
        for w in self.warnings:
            lines.append(f"WARNING: {w}")
        for e in self.errors:
            lines.append(f"ERROR: {e}")
        lines.append("RESULT: " + ("VALID" if self.ok else "INVALID"))
        return lines


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def discover(source: Path) -> list[Path]:
    if source.is_file():
        return [source]
    if not source.is_dir():
        raise FileNotFoundError(f"source not found: {source}")
    return sorted(p for p in source.rglob("*") if p.is_file() and not p.name.startswith("."))


def validate_source(source: str | Path, profile: str | None = None) -> ValidationReport:
    source = Path(source)
    if profile is not None and profile not in PROFILES:
        raise ValueError(f"unknown modality profile {profile!r}; choose one of {sorted(PROFILES)}")
    report = ValidationReport(source=source, profile=profile)
    files = discover(source)
    report.files_scanned = len(files)
    seen: dict[str, Instance] = {}
    for path in files:
        rel = path.relative_to(source) if source.is_dir() else path.name
        try:
            ds = pydicom.dcmread(path, stop_before_pixels=False)  # force=False: Part 10 preamble + DICM required
        except InvalidDicomError:
            report.errors.append(f"{rel}: not a DICOM Part 10 file (missing preamble/DICM marker)")
            continue
        except Exception as exc:  # truncated / corrupt files
            report.errors.append(f"{rel}: malformed DICOM ({type(exc).__name__}: {exc})")
            continue
        missing = [k for k in REQUIRED if not str(ds.get(k, "")).strip()]
        ts = str(getattr(getattr(ds, "file_meta", None), "TransferSyntaxUID", "") or "")
        if not ts:
            missing.append("TransferSyntaxUID (file meta)")
        if missing:
            report.errors.append(f"{rel}: missing required attribute(s): {', '.join(missing)}")
            continue
        sop_class = str(ds.SOPClassUID)
        if sop_class not in SOP_CLASS_NAMES:
            report.errors.append(f"{rel}: unsupported SOP Class {sop_class}")
            continue
        if ts not in SUPPORTED_TS:
            report.errors.append(f"{rel}: unsupported transfer syntax {ts} (no transcoding is performed)")
            continue
        img_missing = [k for k in IMAGE_REQUIRED if k not in ds]
        if img_missing:
            report.errors.append(f"{rel}: image attribute(s) missing: {', '.join(img_missing)}")
            continue
        modality = str(ds.Modality)
        if profile and (modality, sop_class) not in PROFILES[profile]:
            report.errors.append(f"{rel}: Modality {modality} / {SOP_CLASS_NAMES[sop_class]} does not match profile {profile}; data is never relabelled")
            continue
        inst = Instance(path=path, sop_class_uid=sop_class, sop_instance_uid=str(ds.SOPInstanceUID), study_uid=str(ds.StudyInstanceUID),
                        series_uid=str(ds.SeriesInstanceUID), modality=modality, transfer_syntax=ts,
                        series_number=_int(ds.get("SeriesNumber")), instance_number=_int(ds.get("InstanceNumber")),
                        series_description=str(ds.get("SeriesDescription", "")), study_description=str(ds.get("StudyDescription", "")),
                        sha256=sha256_file(path))
        prev = seen.get(inst.sop_instance_uid)
        if prev:
            if prev.sha256 == inst.sha256:
                report.duplicates_identical.append(str(rel))
                report.warnings.append(f"{rel}: identical duplicate of {prev.path.name} (SOP Instance UID {inst.sop_instance_uid}); ignored")
            else:
                report.errors.append(f"{rel}: conflicting duplicate SOP Instance UID {inst.sop_instance_uid} (different content from {prev.path.name})")
            continue
        seen[inst.sop_instance_uid] = inst
        report.instances.append(inst)
    if not files:
        report.errors.append("no files found")
    elif not report.instances and not report.errors:
        report.errors.append("no valid DICOM instances found")
    # Note: report.studies() lets callers decide; a single-study job is enforced at preparation time.
    return report


def _int(v) -> int | None:
    try:
        return int(v) if v not in (None, "") else None
    except (TypeError, ValueError):
        return None
