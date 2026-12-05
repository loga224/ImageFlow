"""Send a synthetic study for an existing ImageFlow order (real DICOM C-STORE to Orthanc via the simulator).

Usage:  simulator\\.venv\\Scripts\\python scripts\\send_study.py ORD-5004 [--missing-issuer] [--no-wait]

Signs in as the demo technician, downloads the order's simulator job, prepares the synthetic dataset for the order's
modality (fictional identity from the order), registers the transmission manifest and sends. --missing-issuer sends the
study without IssuerOfPatientID so it lands in the reconciliation queue. Secrets are read from .env. Fictional data only.
"""
import argparse
import json
import sys

from e2e_workflow import EXAMS, ROOT, Client, sim

DATASETS = {modality: dataset for modality, (_, dataset, _) in EXAMS.items()}


def send(tech: Client, order_number: str, missing_issuer: bool = False, wait: bool = True) -> dict:
    items = tech.call("GET", f"/api/v1/orders?q={order_number}", expect=200)["items"]
    order = next((o for o in items if o["orderNumber"] == order_number), None)
    if order is None:
        raise SystemExit(f"order {order_number} not found")
    job = tech.call("GET", f"/api/v1/orders/{order['id']}/simulator-job", expect=200)
    if missing_issuer:
        job["issuer"] = ""
    job_file = ROOT / "simulator" / "runs" / f"job-{order_number}{'-missing-issuer' if missing_issuer else ''}.json"
    job_file.parent.mkdir(parents=True, exist_ok=True)
    job_file.write_text(json.dumps(job))
    out = sim("prepare", "--source", str(ROOT / "sample-data" / "synthetic" / DATASETS[order["modality"]]), "--job", str(job_file))
    run = out.split("Prepared run: ")[1].splitlines()[0].strip()
    uid = out.split("Study Instance UID: ")[1].splitlines()[0].strip()
    sent = sim("send", "--run", run, "--quiet").strip().splitlines()
    result = {"order": order_number, "modality": order["modality"], "studyInstanceUid": uid, "simulator": sent[-2:] if len(sent) > 1 else sent}
    if wait:
        result["study"] = wait_for_study(tech, uid)
    return result


def wait_for_study(tech: Client, uid: str, timeout: int = 120) -> dict:
    import time
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        items = tech.call("GET", f"/api/v1/studies?view=all&q={uid}", expect=200)["items"]
        if items:
            last = items[0]
            done = last["completenessState"] in ("VERIFIED_COMPLETE", "INCOMPLETE", "CONFLICT") and last["identityState"] != "PENDING"
            if done:
                break
        time.sleep(2)
    if last is None:
        raise SystemExit(f"study {uid} was not detected within {timeout}s")
    return {k: last[k] for k in ("id", "identityState", "identityReason", "completenessState", "receivedCount", "expectedCount")}


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("order")
    ap.add_argument("--missing-issuer", action="store_true", help="omit the issuer (study goes to reconciliation)")
    ap.add_argument("--no-wait", action="store_true")
    a = ap.parse_args()
    print(json.dumps(send(Client("tech"), a.order, a.missing_issuer, not a.no_wait), indent=2))


if __name__ == "__main__":
    sys.exit(main())
