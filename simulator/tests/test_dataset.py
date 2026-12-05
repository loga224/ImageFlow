"""Unit tests: dataset discovery and validation (no networking)."""
import shutil

import pydicom
import pytest

from imageflow_sim.dataset import validate_source
from imageflow_sim.synthetic import SYNTHETIC_COMMENT


def test_valid_ct_directory_loads(ct_source):
    rep = validate_source(ct_source, "CT")
    assert rep.ok and len(rep.instances) == 6 and len(rep.studies()) == 1


def test_recursive_discovery_and_single_file(tmp_path, ct_source):
    nested = tmp_path / "nested" / "a" / "b"
    nested.mkdir(parents=True)
    f = sorted(ct_source.iterdir())[0]
    shutil.copy(f, nested / f.name)
    assert validate_source(tmp_path / "nested", "CT").ok
    assert validate_source(f, "CT").ok


def test_synthetic_markers_present(ct_source, mr_source, dx_source):
    for src in (ct_source, mr_source, dx_source):
        ds = pydicom.dcmread(next(src.iterdir()))
        assert ds.PatientIdentityRemoved == "YES"
        assert ds.ImageComments == SYNTHETIC_COMMENT
        assert ds.BurnedInAnnotation == "NO"
        assert str(ds.StudyInstanceUID).startswith("2.25.")


def test_profiles_accept_matching_modalities(mr_source, dx_source):
    assert validate_source(mr_source, "MR").ok
    assert validate_source(dx_source, "DX").ok


@pytest.mark.parametrize("src,profile", [("mr_source", "CT"), ("ct_source", "DX"), ("dx_source", "MR")])
def test_modality_mismatch_rejected(request, src, profile):
    rep = validate_source(request.getfixturevalue(src), profile)
    assert not rep.ok and "does not match profile" in rep.errors[0]


def test_non_dicom_and_truncated_files_rejected(tmp_path, ct_source):
    (ct_source / "notes.txt").write_text("not dicom")
    f = sorted(ct_source.glob("*.dcm"))[0]
    (ct_source / "truncated.dcm").write_bytes(f.read_bytes()[:400])
    rep = validate_source(ct_source, "CT")
    assert not rep.ok
    text = "\n".join(rep.errors)
    assert "notes.txt: not a DICOM Part 10 file" in text
    assert "truncated.dcm" in text


def test_missing_required_attribute(ct_source):
    f = sorted(ct_source.glob("*.dcm"))[0]
    ds = pydicom.dcmread(f)
    del ds.SeriesInstanceUID
    ds.save_as(f)
    rep = validate_source(ct_source, "CT")
    assert any("missing required attribute(s): SeriesInstanceUID" in e for e in rep.errors)


def test_unsupported_transfer_syntax_detected(ct_source):
    f = sorted(ct_source.glob("*.dcm"))[0]
    raw = f.read_bytes()
    explicit, rle = b"1.2.840.10008.1.2.1\x00", b"1.2.840.10008.1.2.5\x00"  # same length: RLE Lossless (compressed)
    assert explicit in raw
    f.write_bytes(raw.replace(explicit, rle, 1))
    rep = validate_source(ct_source, "CT")
    assert any("unsupported transfer syntax 1.2.840.10008.1.2.5" in e for e in rep.errors)


def test_identical_duplicate_ignored_with_warning(ct_source):
    f = sorted(ct_source.glob("*.dcm"))[0]
    shutil.copy(f, ct_source / "copy-of-first.dcm")
    rep = validate_source(ct_source, "CT")
    assert rep.ok and len(rep.instances) == 6 and len(rep.duplicates_identical) == 1


def test_conflicting_duplicate_sop_uid_rejected(ct_source):
    a, b = sorted(ct_source.glob("*.dcm"))[:2]
    ds_b = pydicom.dcmread(b)
    ds_b.SOPInstanceUID = pydicom.dcmread(a).SOPInstanceUID
    ds_b.file_meta.MediaStorageSOPInstanceUID = ds_b.SOPInstanceUID
    ds_b.save_as(b)
    rep = validate_source(ct_source, "CT")
    assert any("conflicting duplicate SOP Instance UID" in e for e in rep.errors)


def test_empty_directory(tmp_path):
    (tmp_path / "empty").mkdir()
    assert validate_source(tmp_path / "empty").errors == ["no files found"]
