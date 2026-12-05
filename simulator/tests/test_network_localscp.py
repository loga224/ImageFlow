"""REAL DICOM networking tests over loopback against an in-process pynetdicom Storage SCP.

The peer is a pynetdicom test SCP, NOT Orthanc. These tests prove the simulator's DICOM behaviour
(negotiation, C-ECHO, C-STORE, statuses, rejection, aborts, retry); Orthanc-specific behaviour is tested
in test_orthanc_integration.py when Orthanc is available.
"""
import pytest

from imageflow_sim.cli import main
from imageflow_sim.manifest import Run
from imageflow_sim.network import JsonLog, echo, send_run
from tests.conftest import closed_port, load

pytestmark = pytest.mark.localscp


def test_echo_success(dest_for):
    res = echo(dest_for())
    assert res.ok and res.status == 0 and "succeeded" in res.message


def test_echo_connection_refused(dest_for):
    res = echo(dest_for(port=closed_port()))
    assert not res.ok and "could not connect" in res.message and res.attempts == 1


def test_echo_wrong_called_aet_rejected(dest_for):
    res = echo(dest_for(called_aet="WRONG_AET", max_retries=3))
    assert not res.ok and "rejected" in res.message and res.attempts == 1  # permanent: not retried


def test_connection_failure_retry_bounded(dest_for, tmp_path):
    log = tmp_path / "log.jsonl"
    res = echo(dest_for(port=closed_port(), max_retries=2, retry_backoff=0.05), JsonLog(log, None))
    assert not res.ok and res.attempts == 3
    assert sum('"association_requested"' in line for line in log.read_text().splitlines()) == 3


def test_send_all_success_and_recorded(ct_run, dest_for, test_scp):
    run = Run(ct_run)
    rep = send_run(run, dest_for(), progress=None)
    assert rep.association_end == "RELEASED" and (rep.attempted, rep.success, rep.failure, rep.not_sent) == (6, 6, 0, 0)
    expected = [i["sopInstanceUid"] for i in run.expected_instances()]
    assert sorted(test_scp.received) == sorted(expected)          # SCP really received them
    res = load(ct_run / "result.json")
    assert res["schema"] == "imageflow.transmission-result/v1" and res["completenessVerified"] is False
    assert all(r["outcome"] == "SUCCESS" and r["dimseStatus"] == 0 for r in res["instances"].values())
    assert res["sessions"][0]["association"] == "RELEASED" and res["summary"]["transmitted"] == 6


def test_received_objects_carry_prepared_identity(ct_run, dest_for, test_scp):
    # The SCP stores SOP UIDs; verify identity on the prepared files that were sent are the ones announced
    send_run(Run(ct_run), dest_for(), progress=None)
    assert set(test_scp.received) == {i["sopInstanceUid"] for i in Run(ct_run).expected_instances()}


def test_warning_and_failure_statuses_recorded(ct_run, dest_for, test_scp):
    run = Run(ct_run)
    sops = [i["sopInstanceUid"] for i in run.expected_instances()]
    test_scp.status_for = {sops[0]: 0xB007, sops[1]: 0xA700, sops[2]: 0xC000}
    rep = send_run(run, dest_for(), progress=None)
    assert (rep.success, rep.warning, rep.failure) == (3, 1, 2)
    inst = Run(ct_run).result["instances"]
    assert inst[sops[0]]["outcome"] == "WARNING" and inst[sops[1]]["outcome"] == "FAILURE" and inst[sops[1]]["dimseStatus"] == 0xA700
    assert sorted(Run(ct_run).pending_for_retry()) == sorted([sops[1], sops[2]])


def test_interrupted_transmission_then_retry_completes_same_uids(ct_run, dest_for, test_scp):
    run = Run(ct_run)
    rep = send_run(run, dest_for(), abort_after=2, progress=None)
    assert rep.association_end == "ABORTED_LOCAL" and rep.success == 2 and rep.not_sent == 4
    pending = Run(ct_run).pending_for_retry()
    assert len(pending) == 4
    rep2 = send_run(Run(ct_run), dest_for(), sop_uids=pending, progress=None)
    assert rep2.success == 4 and Run(ct_run).summary()["transmitted"] == 6
    assert sorted(test_scp.received) == sorted(i["sopInstanceUid"] for i in run.expected_instances())  # no new UIDs


def test_peer_abort_mid_transmission(ct_run, dest_for, test_scp):
    test_scp.abort_after = 3
    rep = send_run(Run(ct_run), dest_for(), progress=None)
    assert rep.association_end == "ABORTED_BY_PEER"
    assert rep.success == 3 and rep.success + rep.failure + rep.not_sent == 6 and rep.not_sent >= 2
    assert Run(ct_run).summary()["transmitted"] == 3


def test_duplicate_retransmission_keeps_identifiers(ct_run, dest_for, test_scp):
    send_run(Run(ct_run), dest_for(), progress=None)
    send_run(Run(ct_run), dest_for(), progress=None)
    assert len(test_scp.received) == 12 and len(set(test_scp.received)) == 6
    assert len(Run(ct_run).result["sessions"]) == 2


def test_association_not_established_marks_not_sent(ct_run, dest_for):
    rep = send_run(Run(ct_run), dest_for(port=closed_port()), progress=None)
    assert not rep.association_ok and rep.not_sent == 6 and rep.attempted == 0
    assert all(r["outcome"] == "NOT_SENT" for r in Run(ct_run).result["instances"].values())


def test_sop_class_not_accepted_fails_without_transcoding(tmp_path, mr_source, dest_for, test_scp):
    # An SCP that supports only CT: MR instances must FAIL with NO_ACCEPTED_CONTEXT, nothing is converted
    from pynetdicom import AE
    from pynetdicom.sop_class import CTImageStorage
    from imageflow_sim.prepare import Job, prepare
    from tests.conftest import JOB
    ae = AE(ae_title="IMAGEFLOW_PACS"); ae.add_supported_context(CTImageStorage)
    srv = ae.start_server(("127.0.0.1", 0), block=False)
    try:
        j, _ = Job.from_dict({**JOB, "modality": "MR"})
        run = prepare(mr_source, j, tmp_path / "r")
        rep = send_run(Run(run), dest_for(port=srv.server_address[1], calling_aet="IFSIM_MR"), progress=None)
    finally:
        srv.shutdown()
    # pynetdicom/SCP may reject the association outright when no context is acceptable
    if rep.association_ok:
        assert rep.failure == 3 and all("NO_ACCEPTED_CONTEXT" in (r["detail"] or "") for r in Run(run).result["instances"].values())
    else:
        assert rep.not_sent == 3


def test_cli_end_to_end(tmp_path, ct_source, test_scp):
    import json
    job = tmp_path / "job.json"; job.write_text(json.dumps({"patientId": "NH10025", "issuer": "IMAGEFLOW-DEMO", "familyName": "Kumar",
        "givenName": "Ravi", "sex": "M", "accessionNumber": "ACC-5001", "modality": "CT", "studyDescription": "CT Chest"}))
    runs = tmp_path / "runs"
    assert main(["prepare", "--source", str(ct_source), "--job", str(job), "--runs", str(runs)]) == 0
    run_dir = next(runs.iterdir())
    common = ["--host", "127.0.0.1", "--port", str(test_scp.port), "--called-aet", "IMAGEFLOW_PACS"]
    assert main(["echo", *common]) == 0
    assert main(["send", "--run", str(run_dir), "--abort-after", "1", "--quiet", *common]) == 1
    assert main(["retry", "--run", str(run_dir), "--quiet", *common]) == 0
    assert main(["retry", "--run", str(run_dir), *common]) == 0          # nothing left to retry
    assert main(["status", "--run", str(run_dir)]) == 0
    assert main(["echo", "--host", "127.0.0.1", "--port", str(closed_port()), "--max-retries", "0"]) == 2
    assert main(["send", "--run", str(run_dir), "--port", "0"]) == 4      # invalid configuration
