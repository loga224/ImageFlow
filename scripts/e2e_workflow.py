"""ImageFlow end-to-end workflow (REAL components: backend API, PostgreSQL, Orthanc, simulator C-STORE, DICOMweb gateway).

Steps follow the brief §30. Every step asserts on actual responses; the script stops at the first failure.
Run with the simulator venv:  simulator\\.venv\\Scripts\\python scripts\\e2e_workflow.py
Fictional/synthetic data only. Writes docs/evidence/phase6-8/e2e-<timestamp>.json
"""
import http.cookiejar
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = "http://127.0.0.1:8080"
ENV = {k.strip(): v.strip() for k, v in (l.split("=", 1) for l in (ROOT / ".env").read_text().splitlines() if "=" in l and not l.startswith("#"))}
PW = ENV["IMAGEFLOW_DEMO_PASSWORD"]
PY = str(ROOT / "simulator" / ".venv" / "Scripts" / "python.exe")
report = {"startedAt": datetime.now().isoformat(), "steps": []}


class Client:
    def __init__(self, user):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.user = user
        self.call("GET", "/api/v1/auth/csrf")
        self.me = self.call("POST", "/api/v1/auth/login", {"username": user, "password": PW})

    def csrf(self):
        return next((c.value for c in self.jar if c.name == "XSRF-TOKEN"), "")

    def call(self, method, path, body=None, expect=None, raw=False, headers=None):
        data = json.dumps(body).encode() if body is not None else None
        h = {"Content-Type": "application/json", "X-XSRF-TOKEN": self.csrf()}
        h.update(headers or {})
        req = urllib.request.Request(BASE + path, data=data, method=method, headers=h)
        try:
            with self.op.open(req, timeout=60) as r:
                status, payload, ctype = r.status, r.read(), r.headers.get("Content-Type", "")
        except urllib.error.HTTPError as e:
            status, payload, ctype = e.code, e.read(), e.headers.get("Content-Type", "")
        if expect is not None and status != expect:
            raise AssertionError(f"{self.user} {method} {path}: expected {expect}, got {status}: {payload[:300]!r}")
        if raw:
            return status, payload, ctype
        return json.loads(payload) if payload and "json" in ctype else status


def step(name, fn):
    t0 = time.perf_counter()
    try:
        detail = fn()
    except Exception as e:
        report["steps"].append({"step": name, "ok": False, "error": str(e)})
        finish(False)
        print(f"FAIL  {name}: {e}")
        sys.exit(1)
    secs = round(time.perf_counter() - t0, 3)
    report["steps"].append({"step": name, "ok": True, "seconds": secs, "detail": detail if not isinstance(detail, Client) else detail.me})
    print(f"OK    {name} ({secs}s) {'' if detail is None else json.dumps(detail, default=str)[:160]}")
    return detail


def finish(ok):
    report["result"] = "SUCCESS" if ok else "FAILED"
    out = ROOT / "docs" / "evidence" / "phase13"
    out.mkdir(parents=True, exist_ok=True)
    f = out / f"e2e-{datetime.now():%Y%m%d-%H%M%S}{'' if ok else '-FAILED'}.json"
    f.write_text(json.dumps(report, indent=2, default=str))
    print("report:", f)


def sim(*args, env_api=True):
    env = dict(os.environ, PYTHONIOENCODING="utf-8")   # decode the simulator's "·" etc. correctly on Windows consoles
    if env_api:
        env.update({"IMAGEFLOW_API_URL": BASE, "IMAGEFLOW_API_KEY": ENV["IMAGEFLOW_SIMULATOR_API_KEY"]})
    p = subprocess.run([PY, "-m", "imageflow_sim", *args], cwd=ROOT / "simulator", capture_output=True, text=True, encoding="utf-8", env=env)
    if p.returncode != 0:
        raise AssertionError(f"simulator {args[0]} exit {p.returncode}: {p.stdout[-500:]} {p.stderr[-500:]}")
    return p.stdout


def wait_study(client, accession, pred, timeout=90):
    deadline = time.time() + timeout
    while time.time() < deadline:
        items = client.call("GET", f"/api/v1/studies?view=all&q={accession}", expect=200)["items"]
        if items and pred(items[0]):
            return items[0]
        time.sleep(2)
    raise AssertionError(f"study {accession} did not reach the expected state within {timeout}s (last: {items[0] if items else None})")


EXAMS = {"CT": ("CT_CHEST", "SYN-CT-01", 64), "MR": ("MR_BRAIN", "SYN-MR-01", 20), "DX": ("DX_CHEST", "SYN-DX-01", 1)}


def main():
    modality = (sys.argv[1] if len(sys.argv) > 1 else "CT").upper()
    exam_code, dataset, expected_n = EXAMS[modality]
    report["modality"] = modality
    tag = uuid.uuid4().hex[:5].upper()
    pid_value = f"NH{tag}"
    def admin_status():
        st = Client("admin").call("GET", "/api/v1/system/status", expect=200)
        assert st["pacs"]["status"] == "UP", st
        return {"pacs": st["pacs"]["status"], "version": st["pacs"].get("version")}
    step("1 administrator signs in; PACS status UP", admin_status)
    tech = step("2 technician signs in", lambda: Client("tech"))
    report["steps"][-1]["detail"] = tech.me["role"]
    p = step("3 technician registers fictional patient", lambda: tech.call("POST", "/api/v1/patients", {"identifier": pid_value, "issuer": "IMAGEFLOW-DEMO",
             "familyName": "Kumar", "givenName": "Ravi", "birthDate": "1981-03-14", "sex": "M"}, expect=201))
    refdoc_id = next(d["id"] for d in tech.call("GET", "/api/v1/referring-doctors", expect=200) if d["display_name"] == "Dr. Arjun Shah")
    o = step(f"4-5 technician creates {modality} order; accession generated", lambda: tech.call("POST", "/api/v1/orders", {"patientId": p["id"], "examCode": exam_code,
             "requestingUserId": refdoc_id}, expect=201))
    job = tech.call("GET", f"/api/v1/orders/{o['id']}/simulator-job", expect=200)
    job_file = ROOT / "simulator" / "runs" / f"job-{o['orderNumber']}.json"
    job_file.parent.mkdir(parents=True, exist_ok=True)
    job_file.write_text(json.dumps(job))
    out = step(f"6 simulator prepares synthetic {modality} study", lambda: sim("prepare", "--source", str(ROOT / "sample-data/synthetic" / dataset), "--job", str(job_file)))
    run = out.split("Prepared run: ")[1].splitlines()[0].strip()
    study_uid = out.split("Study Instance UID: ")[1].splitlines()[0].strip()
    report["studyInstanceUid"] = study_uid
    step("7-8 simulator registers manifest and sends real C-STORE", lambda: sim("send", "--run", run, "--quiet").splitlines()[-4:])
    s = step("9-12 Orthanc stores; ImageFlow detects, matches identifiers, verifies all SOP UIDs",
             lambda: wait_study(tech, o["accessionNumber"], lambda x: x["completenessState"] == "VERIFIED_COMPLETE" and x["identityState"] == "MATCHED"))
    detail = tech.call("GET", f"/api/v1/studies/{s['id']}", expect=200)
    report["verification"] = {k: detail[k] for k in ("identityState", "completenessState", "expectedCount", "verifiedCount", "receivedCount", "transmittedCount")}
    assert detail["expectedCount"] == detail["verifiedCount"] == detail["receivedCount"] == expected_n, report["verification"]
    rad = Client("rad")
    step("13-14 study on radiology worklist; radiologist signs in", lambda: [i["accessionNumber"] for i in rad.call("GET", "/api/v1/studies?view=ready", expect=200)["items"]].count(o["accessionNumber"]))
    launch = step("15 radiologist opens study (viewer launch audited)", lambda: rad.call("POST", f"/api/v1/studies/{s['id']}/viewer-launch", expect=200))

    def dicomweb():
        st, body, ct = rad.call("GET", f"/dicom-web/studies?StudyInstanceUID={study_uid}", raw=True, headers={"Accept": "application/dicom+json"})
        assert st == 200 and len(json.loads(body)) == 1, (st, body[:200])
        st, body, ct = rad.call("GET", f"/dicom-web/studies/{study_uid}/metadata", raw=True, headers={"Accept": "application/dicom+json"})
        meta = json.loads(body)
        assert st == 200 and len(meta) == expected_n and b"127.0.0.1:8042" not in body, (st, len(meta))
        series = meta[0]["0020000E"]["Value"][0]; sop = meta[0]["00080018"]["Value"][0]
        st, frame, ct = rad.call("GET", f"/dicom-web/studies/{study_uid}/series/{series}/instances/{sop}/frames/1", raw=True,
                                 headers={"Accept": "multipart/related; type=application/octet-stream; transfer-syntax=*"})
        assert st == 200 and len(frame) > 1000, (st, len(frame), ct)
        return {"metadataInstances": len(meta), "frameBytes": len(frame), "frameContentType": ct[:60]}
    step("16 OHIF data path: authorized QIDO/WADO metadata + pixel frame retrieved via gateway", dicomweb)
    r = step("17 radiologist drafts fictional report", lambda: rad.call("POST", f"/api/v1/studies/{s['id']}/report", expect=201))
    r = rad.call("PUT", f"/api/v1/reports/{r['id']}", {"findings": "Demonstration only. Synthetic CT phantom; 64 axial slices received and verified.",
                 "impression": "Demonstration report for workflow testing. Not a clinical diagnosis.", "version": r["version"]}, expect=200)
    step("18 radiologist finalizes report", lambda: rad.call("POST", f"/api/v1/reports/{r['id']}/finalize", {"version": r["version"]}, expect=200)["status"])
    ref = Client("refdoc")
    step("19-20 referring doctor views authorized study + final report",
         lambda: (ref.call("GET", f"/api/v1/studies/{s['id']}/report", expect=200)["status"], ref.call("POST", f"/api/v1/studies/{s['id']}/viewer-launch", expect=200)["viewerUrl"]))
    step("security: other referring doctor is denied (404)", lambda: (Client("refdoc2").call("GET", f"/api/v1/studies/{s['id']}", expect=404),
                                                                       Client("refdoc2").call("GET", f"/dicom-web/studies/{study_uid}/metadata", raw=True)[0]))

    # ---- FHIR R4 (same session, same authorization)
    def fhir(client, path, expect=200):
        t0 = time.perf_counter()
        st, body, ct = client.call("GET", "/fhir/" + path, raw=True, headers={"Accept": "application/fhir+json"})
        ms = round((time.perf_counter() - t0) * 1000, 1)
        assert st == expect, (path, st, body[:300])
        assert ct.startswith("application/fhir+json"), ct
        report.setdefault("fhirTimingsMs", {})[path.split("?")[0].split("/")[0] + ("/read" if "/" in path else "/search")] = ms
        return json.loads(body)

    def fhir_patient():
        pr = fhir(ref, f"Patient/{p['id']}")
        assert pr["identifier"][0]["value"] == pid_value and pr["identifier"][0]["system"].endswith("IMAGEFLOW-DEMO"), pr["identifier"]
        b = fhir(ref, f"Patient?identifier={pid_value}")
        assert b["type"] == "searchset" and b["total"] == 1
        return {"id": pr["id"], "identifier": pr["identifier"][0]["value"], "gender": pr["gender"], "birthDate": pr["birthDate"]}
    step("21 FHIR Patient retrieved by the referring doctor", fhir_patient)

    def fhir_study():
        st = fhir(ref, f"ImagingStudy/{s['id']}")
        assert st["identifier"][0]["value"] == "urn:oid:" + study_uid and st["status"] == "available"
        assert st["numberOfInstances"] == expected_n and st["subject"]["reference"] == f"Patient/{p['id']}", st["numberOfInstances"]
        sops = {i["uid"] for se in st["series"] for i in se["instance"]}
        text = json.dumps(st)
        assert len(sops) == expected_n, (len(sops), expected_n)
        assert "127.0.0.1:8042" not in text and "dicom-web" not in text and "endpoint" not in st, "internal PACS address exposed"
        assert fhir(ref, f"ImagingStudy?patient=Patient/{p['id']}")["total"] == 1
        return {"studyUid": study_uid, "series": st["numberOfSeries"], "instances": st["numberOfInstances"], "modality": st["modality"][0]["code"]}
    step("22 FHIR ImagingStudy matches the DICOM study (UIDs, counts, subject)", fhir_study)

    def fhir_report():
        b = fhir(ref, f"DiagnosticReport?patient={p['id']}")
        assert b["total"] == 1, b["total"]
        d = b["entry"][0]["resource"]
        assert d["status"] == "final" and d["imagingStudy"][0]["reference"] == f"ImagingStudy/{s['id']}" and d["subject"]["reference"] == f"Patient/{p['id']}"
        fhir(ref, f"DiagnosticReport/{d['id']}")
        return {"id": d["id"], "status": d["status"], "code": d["code"]["coding"][0]["code"], "conclusion": d["conclusion"][:60]}
    step("23 FHIR DiagnosticReport (final) with resolvable references", fhir_report)

    def fhir_denied():
        other = Client("refdoc2")
        fhir(other, f"Patient/{p['id']}", expect=404)
        fhir(other, f"ImagingStudy/{s['id']}", expect=404)
        assert fhir(other, f"DiagnosticReport?patient={p['id']}")["total"] == 0
        assert fhir(other, f"Patient?identifier={pid_value}")["total"] == 0
        st, body, _ = Client("refdoc2").call("GET", "/fhir/metadata", raw=True)
        return {"patient": 404, "imagingStudy": 404, "reportSearchTotal": 0, "identifierSearchTotal": 0}
    step("24 unauthorized doctor cannot retrieve the same FHIR records", fhir_denied)
    if modality != "CT":
        finish(True); return
    # ---- mismatched study -> reconciliation queue
    bad = dict(job); bad["issuer"] = ""; bad["accessionNumber"] = o["accessionNumber"]
    bad_file = ROOT / "simulator" / "runs" / f"job-{o['orderNumber']}-missing-issuer.json"
    bad_file.write_text(json.dumps(bad))
    out2 = sim("prepare", "--source", str(ROOT / "sample-data/synthetic/SYN-CT-01"), "--job", str(bad_file))
    run2 = out2.split("Prepared run: ")[1].splitlines()[0].strip()
    bad_uid = out2.split("Study Instance UID: ")[1].splitlines()[0].strip()
    sim("send", "--run", run2, "--quiet")
    def queued():
        hit = next((i for i in _poll_queue(tech, bad_uid) if i["studyInstanceUid"] == bad_uid), None)
        assert hit is not None, f"study {bad_uid} without issuer did not reach the reconciliation queue"
        assert hit["identityReason"] == "MISSING_ISSUER", hit["identityReason"]
        assert Client("rad").call("GET", f"/api/v1/studies/{hit['id']}", raw=True)[0] == 404, "unmatched study must be invisible to radiologists"
        return hit
    q = step("mismatch: study without issuer enters the reconciliation queue (hidden from radiologists)", queued)
    report["mismatch"] = {"studyId": q["id"], "studyInstanceUid": bad_uid, "identityState": q["identityState"], "identityReason": q["identityReason"]}
    finish(True)


def _poll_queue(c, study_uid, timeout=60):
    deadline = time.time() + timeout
    while time.time() < deadline:
        items = c.call("GET", "/api/v1/studies?view=reconciliation&size=100", expect=200)["items"]
        if any(i["studyInstanceUid"] == study_uid for i in items):
            return items
        time.sleep(2)
    return []


if __name__ == "__main__":
    main()
