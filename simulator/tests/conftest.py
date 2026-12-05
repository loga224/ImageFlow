"""Shared fixtures.

`test_scp` is an in-process pynetdicom Storage SCP on 127.0.0.1 (random port). Tests using it exercise
REAL DICOM networking (association negotiation, C-ECHO, C-STORE, rejection, aborts) — but the peer is a
test SCP, NOT Orthanc. Orthanc integration is covered separately (marker `orthanc`).
"""
from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from pathlib import Path

import pytest
from pynetdicom import AE, evt
from pynetdicom.sop_class import CTImageStorage, DigitalXRayImageStorageForPresentation, MRImageStorage, Verification
from pydicom.uid import ExplicitVRLittleEndian, ImplicitVRLittleEndian

from imageflow_sim.config import Destination
from imageflow_sim.prepare import Job, prepare
from imageflow_sim.synthetic import generate

JOB = {"patientId": "NH10025", "issuer": "IMAGEFLOW-DEMO", "familyName": "Kumar", "givenName": "Ravi", "birthDate": "1981-03-14",
       "sex": "M", "accessionNumber": "ACC-5001", "modality": "CT", "studyDescription": "CT Chest", "orderNumber": "ORD-5001"}


@pytest.fixture
def ct_source(tmp_path) -> Path:
    out = tmp_path / "src-ct"
    generate("CT", out, count=6, size=32)
    return out


@pytest.fixture
def mr_source(tmp_path) -> Path:
    out = tmp_path / "src-mr"
    generate("MR", out, count=3, size=32)
    return out


@pytest.fixture
def dx_source(tmp_path) -> Path:
    out = tmp_path / "src-dx"
    generate("DX", out, count=1, size=64)
    return out


@pytest.fixture
def job() -> Job:
    return Job.from_dict(dict(JOB))[0]


@pytest.fixture
def ct_run(tmp_path, ct_source, job) -> Path:
    return prepare(ct_source, job, tmp_path / "runs")


@dataclass
class ScpState:
    port: int = 0
    received: list = field(default_factory=list)        # SOP Instance UIDs, in arrival order
    status_for: dict = field(default_factory=dict)      # SOP UID -> status code to return
    default_status: int = 0x0000
    abort_after: int | None = None                      # SCP aborts the association after N stores
    lock: threading.Lock = field(default_factory=threading.Lock)


@pytest.fixture
def test_scp():
    """Real DICOM Storage SCP (pynetdicom) — NOT Orthanc. AE title IMAGEFLOW_PACS, requires correct called AE."""
    state = ScpState()

    def on_store(event):
        ds = event.dataset
        uid = str(ds.SOPInstanceUID)
        with state.lock:
            state.received.append(uid)
            n = len(state.received)
        if state.abort_after is not None and n > state.abort_after:
            event.assoc.abort()
            return 0xA700
        return state.status_for.get(uid, state.default_status)

    ae = AE(ae_title="IMAGEFLOW_PACS")
    ae.require_called_aet = True
    for sc in (CTImageStorage, MRImageStorage, DigitalXRayImageStorageForPresentation):
        ae.add_supported_context(sc, [ExplicitVRLittleEndian, ImplicitVRLittleEndian])
    ae.add_supported_context(Verification)
    server = ae.start_server(("127.0.0.1", 0), block=False, evt_handlers=[(evt.EVT_C_STORE, on_store)])
    state.port = server.server_address[1]
    yield state
    server.shutdown()


@pytest.fixture
def dest_for(test_scp):
    def make(**kw) -> Destination:
        base = dict(host="127.0.0.1", port=test_scp.port, called_aet="IMAGEFLOW_PACS", calling_aet="IFSIM_CT",
                    connection_timeout=2, acse_timeout=5, dimse_timeout=5, network_timeout=5, max_retries=0, retry_backoff=0)
        base.update(kw)
        return Destination(**base).validated()
    return make


def closed_port() -> int:
    import socket
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    return port


def load(p: Path) -> dict:
    return json.loads(p.read_text(encoding="utf-8"))
