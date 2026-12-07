"""Restart-recovery and persistence check against the RUNNING local stack (real Orthanc, PostgreSQL, backend).

Usage:  simulator\\.venv\\Scripts\\python scripts\\restart_recovery.py

1. Records the current state (patients, orders, studies, a FINAL report, FHIR resources).
2. Stops the backend abruptly (Stop-Process = crash), then sends a CT study by real C-STORE while the backend is DOWN
   (no manifest API available, so the study is sent with --no-manifest).
3. Starts the backend again and checks that the Orthanc change log is resumed from the stored checkpoint: the study sent
   during the outage is detected exactly once (no duplicate instance references) and matched to its order; completeness
   is AWAITING_VERIFICATION because there is no manifest (the correct, conservative behaviour).
4. Checks that everything recorded in step 1 still exists unchanged (report still FINAL, FHIR still serves it).
5. Restarts the WHOLE stack (backend, Orthanc, PostgreSQL) and repeats the persistence check.
Writes docs/evidence/phase13/restart-recovery.json. Fictional data only.
"""
import json
import subprocess
import sys
import time
import urllib.request
from datetime import datetime

from e2e_workflow import ROOT, Client, sim

EVIDENCE = ROOT / "docs" / "evidence" / "phase13"
LOG = ROOT / "simulator" / "runs" / "restart-recovery-scripts.log"
report = {"startedAt": datetime.now().isoformat(), "steps": []}


def step(name, ok, detail=None):
    report["steps"].append({"step": name, "ok": bool(ok), "detail": detail})
    print(f"{'OK  ' if ok else 'FAIL'}  {name}  {json.dumps(detail, default=str)[:170] if detail is not None else ''}")
    if not ok:
        finish(False)


def finish(ok):
    report["result"] = "SUCCESS" if ok else "FAILED"
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    (EVIDENCE / "restart-recovery.json").write_text(json.dumps(report, indent=1, default=str))
    sys.exit(0 if ok else 1)


def ps(script, *args):
    # output goes to a file (not a pipe): the backend JVM started by the script must not inherit our pipes
    LOG.parent.mkdir(parents=True, exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as log:
        return subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(ROOT / "scripts" / script), *args],
                              stdout=log, stderr=subprocess.STDOUT, timeout=300).returncode


def healthy():
    try:
        with urllib.request.urlopen("http://127.0.0.1:8080/actuator/health", timeout=3) as r:
            return json.loads(r.read()).get("status") == "UP"
    except Exception:
        return False


def snapshot(c):
    studies = c.call("GET", "/api/v1/studies?view=all&size=100", expect=200)
    return {"patients": c.call("GET", "/api/v1/patients?size=1", expect=200)["totalItems"],
            "orders": c.call("GET", "/api/v1/orders?size=1", expect=200)["totalItems"],
            "studies": studies["totalItems"],
            "studyStates": sorted((s["id"], s["identityState"], s["completenessState"], s["receivedCount"], s["reportStatus"] or "") for s in studies["items"])}


def main():
    if not healthy():
        print("ImageFlow is not running (scripts\\start-imageflow.ps1)"); return 1
    tech, rad = Client("tech"), Client("rad")
    before = snapshot(tech)
    finals = [s for s in tech.call("GET", "/api/v1/studies?view=all&size=100", expect=200)["items"] if s["reportStatus"] == "FINAL"]
    step("baseline recorded", before["studies"] > 0 and finals, {k: before[k] for k in ("patients", "orders", "studies")})
    final_study = finals[0]["id"]
    final_report = rad.call("GET", f"/api/v1/studies/{final_study}/report", expect=200)
    fhir_before = rad.call("GET", f"/fhir/DiagnosticReport/{final_report['id']}", raw=True)

    # new order for the outage test
    p = tech.call("POST", "/api/v1/patients", {"identifier": f"RR{int(time.time()) % 100000}", "issuer": "IMAGEFLOW-DEMO", "familyName": "Recovery",
                                               "givenName": "Test", "birthDate": "1970-01-01", "sex": "F"}, expect=201)
    doc = next(d["id"] for d in tech.call("GET", "/api/v1/referring-doctors", expect=200))
    o = tech.call("POST", "/api/v1/orders", {"patientId": p["id"], "examCode": "CT_CHEST", "requestingUserId": doc}, expect=201)
    job = tech.call("GET", f"/api/v1/orders/{o['id']}/simulator-job", expect=200)
    job_file = ROOT / "simulator" / "runs" / f"job-{o['orderNumber']}-restart.json"
    job_file.parent.mkdir(parents=True, exist_ok=True)
    job_file.write_text(json.dumps(job))
    out = sim("prepare", "--source", str(ROOT / "sample-data" / "synthetic" / "SYN-CT-01"), "--job", str(job_file), env_api=False)
    run = out.split("Prepared run: ")[1].splitlines()[0].strip()
    uid = out.split("Study Instance UID: ")[1].splitlines()[0].strip()

    step("backend stopped abruptly (crash)", ps("stop-imageflow.ps1", "-BackendOnly") == 0 and not healthy(), {"healthyAfterStop": healthy()})
    t0 = time.time()
    sent = sim("send", "--run", run, "--quiet", "--no-manifest", env_api=False)
    step("64 CT instances sent by C-STORE while the backend is DOWN", "success 64" in sent.replace("·", " ") or "success 64" in sent,
         sent.strip().splitlines()[-2:])
    step("backend restarted", ps("start-imageflow.ps1") == 0 and healthy(), {"secondsDown": round(time.time() - t0, 1)})

    tech = Client("tech")
    deadline, s = time.time() + 120, None
    while time.time() < deadline:
        items = tech.call("GET", f"/api/v1/studies?view=all&q={uid}", expect=200)["items"]
        if items and items[0]["identityState"] != "PENDING" and items[0]["receivedCount"] == 64:
            s = items[0]; break
        time.sleep(2)
    step("study sent during the outage detected after restart (checkpoint resumed)", s is not None,
         s and {k: s[k] for k in ("identityState", "completenessState", "completenessReason", "receivedCount")})
    step("matched to its order by exact identifiers", s["identityState"] == "MATCHED" and s["accessionNumber"] == o["accessionNumber"], s["accessionNumber"])
    step("no manifest -> never claimed complete (RECEIVING, then AWAITING_VERIFICATION after stability)",
         s["completenessState"] in ("RECEIVING", "AWAITING_VERIFICATION"), {"state": s["completenessState"], "reason": s["completenessReason"]})
    detail = tech.call("GET", f"/api/v1/studies/{s['id']}", expect=200)
    step("each instance referenced exactly once (no duplicates after replay)", sum(x["received"] for x in detail["series"]) == 64, detail["series"])

    def persisted(label):
        now = snapshot(Client("tech"))
        old = {x[0]: x for x in before["studyStates"]}
        changed = [x for x in now["studyStates"] if x[0] in old and x != old[x[0]]]
        r2 = Client("rad").call("GET", f"/api/v1/studies/{final_study}/report", expect=200)
        f2 = Client("rad").call("GET", f"/fhir/DiagnosticReport/{final_report['id']}", raw=True)
        ok = (now["patients"] >= before["patients"] and now["orders"] >= before["orders"] and not changed and r2["status"] == "FINAL"
              and r2["findings"] == final_report["findings"] and r2["version"] == final_report["version"] and f2[0] == 200 and fhir_before[0] == 200)
        step(label, ok, {"patients": now["patients"], "orders": now["orders"], "studies": now["studies"], "changedExistingStudies": changed,
                         "finalReportUnchanged": r2["status"] == "FINAL" and r2["version"] == final_report["version"], "fhirReport": f2[0]})

    persisted("existing patients, orders, studies and the FINAL report persisted unchanged (backend restart)")
    step("full stack stopped (backend, Orthanc, PostgreSQL)", ps("stop-imageflow.ps1") == 0 and not healthy())
    step("full stack started", ps("start-imageflow.ps1") == 0 and healthy())
    time.sleep(6)
    persisted("everything persisted after a full stack restart")
    finish(True)


if __name__ == "__main__":
    main()
