"""Unit tests: preparation of fictional studies (identity, UID consistency, preservation, manifest)."""
import hashlib
import json

import pydicom
import pytest

from imageflow_sim.dataset import sha256_file
from imageflow_sim.manifest import Run
from imageflow_sim.prepare import Job, PreparationError, prepare
from tests.conftest import JOB, load


def _prepared(run):
    return [pydicom.dcmread(p) for p in sorted((run / "prepared").glob("*.dcm"))]


def test_identity_applied(ct_run):
    for ds in _prepared(ct_run):
        assert str(ds.PatientName) == "KUMAR^RAVI"
        assert ds.PatientID == "NH10025" and ds.IssuerOfPatientID == "IMAGEFLOW-DEMO"
        assert ds.AccessionNumber == "ACC-5001" and ds.StudyDescription == "CT Chest"
        assert ds.PatientBirthDate == "19810314" and ds.PatientSex == "M"
        assert ds.Modality == "CT"  # never relabelled


def test_uid_relationships_consistent(ct_source, ct_run):
    src = [pydicom.dcmread(p) for p in sorted(ct_source.glob("*.dcm"))]
    out = _prepared(ct_run)
    uid_map = load(ct_run / "uid-map.json")["uidMap"]
    assert len({str(d.StudyInstanceUID) for d in out}) == 1
    assert len({str(d.SeriesInstanceUID) for d in out}) == len({str(d.SeriesInstanceUID) for d in src}) == 1
    assert len({str(d.SOPInstanceUID) for d in out}) == len(out) == 6
    assert len({str(d.FrameOfReferenceUID) for d in out}) == 1
    src_uids = {str(d.SOPInstanceUID) for d in src} | {str(src[0].StudyInstanceUID), str(src[0].SeriesInstanceUID)}
    for d in out:
        assert str(d.SOPInstanceUID) not in src_uids and str(d.SOPInstanceUID).startswith("2.25.")
        assert d.file_meta.MediaStorageSOPInstanceUID == d.SOPInstanceUID
    assert str(out[0].StudyInstanceUID) == uid_map[str(src[0].StudyInstanceUID)]


def test_internal_references_remapped(ct_run):
    out = _prepared(ct_run)
    sop_uids = {str(d.SOPInstanceUID) for d in out}
    refs = [str(d.ReferencedImageSequence[0].ReferencedSOPInstanceUID) for d in out if "ReferencedImageSequence" in d]
    assert refs and all(r in sop_uids for r in refs)


def test_pixel_geometry_and_transfer_syntax_preserved(ct_source, ct_run):
    src = {int(d.InstanceNumber): d for d in (pydicom.dcmread(p) for p in ct_source.glob("*.dcm"))}
    for d in _prepared(ct_run):
        s = src[int(d.InstanceNumber)]
        assert hashlib.sha256(d.PixelData).digest() == hashlib.sha256(s.PixelData).digest()
        for k in ("ImagePositionPatient", "ImageOrientationPatient", "PixelSpacing", "SliceThickness", "Rows", "Columns", "RescaleIntercept"):
            assert str(d.get(k)) == str(s.get(k)), k
        assert d.file_meta.TransferSyntaxUID == s.file_meta.TransferSyntaxUID
        assert d.SOPClassUID == s.SOPClassUID


def test_source_files_not_modified(tmp_path, ct_source, job):
    before = {p.name: sha256_file(p) for p in ct_source.glob("*.dcm")}
    prepare(ct_source, job, tmp_path / "runs2")
    assert before == {p.name: sha256_file(p) for p in ct_source.glob("*.dcm")}


def test_private_tags_removed(tmp_path, ct_source, job):
    f = sorted(ct_source.glob("*.dcm"))[0]
    ds = pydicom.dcmread(f)
    block = ds.private_block(0x0011, "TEST PRIVATE", create=True)
    block.add_new(0x01, "LO", "secret")
    ds.save_as(f)
    run = prepare(ct_source, job, tmp_path / "runs3")
    assert not any(e.tag.is_private for d in _prepared(run) for e in d)


def test_announcement_manifest(ct_run):
    m = load(ct_run / "manifest.json")
    assert m["schema"] == "imageflow.transmission/v1" and m["manifestId"] == ct_run.name
    assert m["patientId"] == "NH10025" and m["issuerOfPatientId"] == "IMAGEFLOW-DEMO" and m["accessionNumber"] == "ACC-5001"
    assert m["expected"]["count"] == 6 and len(m["expected"]["series"]) == 1
    sops = [i["sopInstanceUid"] for i in m["expected"]["series"][0]["instances"]]
    assert len(set(sops)) == 6
    for i in m["expected"]["series"][0]["instances"]:
        assert i["sha256"] == sha256_file(ct_run / i["file"])
    assert "never declares the study complete" in m["note"] and m["createdAt"]
    assert not (ct_run / "result.json").exists()  # nothing sent yet


def test_logs_and_manifest_contain_no_patient_name(ct_run):
    text = (ct_run / "manifest.json").read_text()
    # birth date checked in its DICOM and ISO forms: a bare "1981" can occur by chance inside random 2.25 UIDs
    for forbidden in ("KUMAR", "RAVI", "19810314", "1981-03-14"):
        assert forbidden not in text, forbidden


def test_fresh_result_has_no_completeness_claim(ct_run):
    run = Run(ct_run)
    assert run.result["completenessVerified"] is False
    assert run.summary() == {"expected": 6, "success": 0, "warning": 0, "failure": 0, "notSent": 6, "transmitted": 0}


@pytest.mark.parametrize("field,value,msg", [
    ("patientId", "NH 10025", "patientId"), ("patientId", "", "patientId"), ("accessionNumber", "ACC-50010000000001", "accessionNumber"),
    ("familyName", "Kumar^X", "familyName"), ("birthDate", "2999-01-01", "birthDate"), ("birthDate", "14/03/1981", "birthDate"),
    ("sex", "X", "sex"), ("modality", "US", "modality"), ("issuer", "BAD ISSUER", "issuer")])
def test_invalid_job_rejected(field, value, msg):
    with pytest.raises(PreparationError, match=msg):
        Job.from_dict({**JOB, field: value})


def test_missing_issuer_is_allowed_but_warned_and_omitted(tmp_path, ct_source):
    job, warnings = Job.from_dict({**JOB, "issuer": ""})
    assert any("issuer is empty" in w for w in warnings)
    run = prepare(ct_source, job, tmp_path / "r")
    assert all("IssuerOfPatientID" not in d for d in _prepared(run))
    assert load(run / "manifest.json")["issuerOfPatientId"] is None


def test_modality_mismatch_between_job_and_data(tmp_path, mr_source, job):
    with pytest.raises(PreparationError, match="does not match profile CT"):
        prepare(mr_source, job, tmp_path / "r")


def test_multiple_studies_rejected(tmp_path, ct_source, job):
    from imageflow_sim.synthetic import generate
    generate("CT", tmp_path / "second", count=2, size=16)
    for p in (tmp_path / "second").glob("*.dcm"):
        p.rename(ct_source / ("s2_" + p.name))
    with pytest.raises(PreparationError, match="exactly one study"):
        prepare(ct_source, job, tmp_path / "r")


def test_dx_and_mr_prepare(tmp_path, mr_source, dx_source):
    for src, mod in ((mr_source, "MR"), (dx_source, "DX")):
        j, _ = Job.from_dict({**JOB, "modality": mod})
        run = prepare(src, j, tmp_path / ("r" + mod))
        assert all(d.Modality == mod for d in _prepared(run))
