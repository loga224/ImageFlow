"""Unit tests (mocked, no networking): destination validation, status classification, retry bounds."""
import pytest
from pydicom.dataset import Dataset

from imageflow_sim.config import ConfigError, Destination, load_destination
from imageflow_sim.network import JsonLog, associate, classify_status


@pytest.mark.parametrize("kw,msg", [
    ({"called_aet": "THIS_AE_TITLE_IS_TOO_LONG"}, "called_aet"), ({"calling_aet": "   "}, "calling_aet"),
    ({"called_aet": "BAD\\AET"}, "called_aet"), ({"port": 0}, "port"), ({"port": 70000}, "port"), ({"host": ""}, "host"),
    ({"connection_timeout": 0}, "connection_timeout"), ({"max_retries": 99}, "max_retries")])
def test_invalid_destination(kw, msg):
    with pytest.raises(ConfigError, match=msg):
        Destination(**kw).validated()


def test_destination_file_errors(tmp_path):
    with pytest.raises(ConfigError, match="not found"):
        load_destination(tmp_path / "missing.json")
    bad = tmp_path / "bad.json"; bad.write_text("{not json")
    with pytest.raises(ConfigError, match="not valid JSON"):
        load_destination(bad)
    unk = tmp_path / "unk.json"; unk.write_text('{"hostname": "x"}')
    with pytest.raises(ConfigError, match="unknown destination config keys"):
        load_destination(unk)


def _status(code):
    ds = Dataset(); ds.Status = code; return ds


@pytest.mark.parametrize("code,outcome", [
    (0x0000, "SUCCESS"), (0x0001, "WARNING"), (0xB000, "WARNING"), (0xB007, "WARNING"), (0xB006, "WARNING"),
    (0xA700, "FAILURE"), (0xA900, "FAILURE"), (0xC000, "FAILURE"), (0x0122, "FAILURE"), (0x0211, "FAILURE")])
def test_classify_status(code, outcome):
    assert classify_status(_status(code)) == (outcome, code)


def test_classify_missing_response():
    assert classify_status(None) == ("FAILURE", None)
    assert classify_status(Dataset()) == ("FAILURE", None)


class _FakeAssoc:
    def __init__(self, kind):
        self.is_established = kind == "ok"; self.is_rejected = kind.startswith("rj"); self.is_aborted = kind == "abort"
        class P: pass
        self.acceptor = P(); self.acceptor.primitive = P()
        self.acceptor.primitive.result = 0x02 if kind == "rj-transient" else 0x01
        self.acceptor.primitive.result_source = 0x01; self.acceptor.primitive.diagnostic = 0x07


class _FakeAE:
    """MOCK AE: returns scripted association outcomes."""
    def __init__(self, script): self.script = script; self.calls = 0
    def associate(self, *a, **k):
        kind = self.script[min(self.calls, len(self.script) - 1)]; self.calls += 1
        return _FakeAssoc(kind)


def _run(script, max_retries):
    ae = _FakeAE(script); sleeps = []
    dest = Destination(max_retries=max_retries, retry_backoff=1).validated()
    res = associate(dest, [], JsonLog(None, None), ae_factory=lambda d, c: ae, sleep=sleeps.append)
    return res, ae.calls, sleeps


def test_transient_connection_failures_retried_with_bound():
    res, calls, sleeps = _run(["fail"], max_retries=2)
    assert not res.established and calls == 3 and sleeps == [1, 2] and "gave up after 3 attempt(s)" in res.error


def test_recovers_after_transient_failure():
    res, calls, _ = _run(["fail", "ok"], max_retries=2)
    assert res.established and calls == 2


def test_permanent_rejection_never_retried():
    res, calls, sleeps = _run(["rj-permanent"], max_retries=5)
    assert not res.established and res.permanent and calls == 1 and sleeps == []
    assert "called-AE-title-not-recognized" in res.error


def test_transient_rejection_retried():
    res, calls, _ = _run(["rj-transient", "rj-transient", "ok"], max_retries=2)
    assert res.established and calls == 3


def test_zero_retries():
    res, calls, _ = _run(["fail"], max_retries=0)
    assert calls == 1 and not res.established
