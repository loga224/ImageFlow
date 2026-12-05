"""REAL integration tests against a running local Orthanc (marker `orthanc`).

Skipped automatically when Orthanc is not reachable with the credentials from ../.env.
Start it with scripts/start-orthanc.ps1 first.
"""
import base64
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from imageflow_sim.config import Destination
from imageflow_sim.manifest import Run
from imageflow_sim.network import echo, send_run

pytestmark = pytest.mark.orthanc
ROOT = Path(__file__).resolve().parents[2]


def _env():
    vals = {}
    f = ROOT / ".env"
    if f.is_file():
        for line in f.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                vals[k.strip()] = v.strip()
    return vals


ENV = _env()
URL = "http://127.0.0.1:8042"
AUTH = "Basic " + base64.b64encode(f"{ENV.get('ORTHANC_USER', 'imageflow-backend')}:{ENV.get('ORTHANC_PASSWORD', '')}".encode()).decode()


def _get(path, auth=True):
    req = urllib.request.Request(URL + path, headers={"Authorization": AUTH} if auth else {})
    with urllib.request.urlopen(req, timeout=5) as r:
        return r.status, json.loads(r.read() or b"null")


def _post(path, body: bytes):
    req = urllib.request.Request(URL + path, data=body, headers={"Authorization": AUTH}, method="POST")
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.loads(r.read())


def _orthanc_up():
    try:
        return _get("/system")[0] == 200
    except Exception:
        return False


pytestmark = [pytest.mark.orthanc, pytest.mark.skipif(not _orthanc_up(), reason="local Orthanc not running/authenticated (scripts/start-orthanc.ps1)")]


def _delete(path):
    req = urllib.request.Request(URL + path, headers={"Authorization": AUTH}, method="DELETE")
    with urllib.request.urlopen(req, timeout=10) as r:
        return r.status


@pytest.fixture
def ct_run(tmp_path, ct_source):
    """Orthanc tests use a UNIQUE fictional test identity (never the demo patients/orders) and delete their study afterwards."""
    import uuid
    from imageflow_sim.prepare import Job, prepare
    from tests.conftest import JOB
    tag = uuid.uuid4().hex[:8].upper()
    job, _ = Job.from_dict({**JOB, "patientId": f"TST-{tag}", "accessionNumber": f"TACC-{tag}", "familyName": "Testcase", "givenName": "Orthanc"})
    run = prepare(ct_source, job, tmp_path / "runs")
    yield run
    try:
        found = _post("/tools/lookup", Run(run).study_uid.encode())
        for item in found:
            if item.get("Type") == "Study":
                _delete(f"/studies/{item['ID']}")
    except Exception:
        pass


def dest(**kw):
    base = dict(host="127.0.0.1", port=4242, called_aet="IMAGEFLOW_PACS", calling_aet="IFSIM_CT", max_retries=0)
    base.update(kw)
    return Destination(**base).validated()


def test_unauthenticated_http_refused():
    with pytest.raises(urllib.error.HTTPError) as e:
        _get("/system", auth=False)
    assert e.value.code == 401


def test_echo_against_orthanc():
    assert echo(dest()).ok


def test_unknown_calling_aet_rejected_by_orthanc():
    assert not echo(dest(calling_aet="NOT_ALLOWED")).ok


def test_wrong_called_aet_rejected_by_orthanc():
    assert not echo(dest(called_aet="WRONG")).ok


def test_store_and_index(ct_run):
    run = Run(ct_run)
    rep = send_run(run, dest(), progress=None)
    assert rep.success == len(run.expected_instances())
    for inst in run.expected_instances():
        found = _post("/tools/lookup", inst["sopInstanceUid"].encode())
        assert found and found[0]["Type"] == "Instance"


def test_duplicate_retransmission_observed(ct_run):
    """Records Orthanc's actual behaviour for a duplicate C-STORE (V-02); instance count must not change."""
    run = Run(ct_run)
    send_run(run, dest(), progress=None)
    study = _post("/tools/lookup", run.study_uid.encode())[0]["ID"]
    before = len(_get(f"/studies/{study}/instances")[1])
    rep = send_run(Run(ct_run), dest(), progress=None)
    after = len(_get(f"/studies/{study}/instances")[1])
    print("duplicate C-STORE statuses:", sorted({hex(s) if s is not None else None for s in rep.statuses.values()}))
    assert after == before
