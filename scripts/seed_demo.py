"""Populate a fresh ImageFlow demo environment through the real API, simulator and Orthanc.

Usage:  simulator\\.venv\\Scripts\\python scripts\\seed_demo.py      (normally called by scripts\\init-demo.ps1 / reset-demo.ps1)

Creates (all fictional):
  NH10001 KUMAR, Ravi    CT chest  -> received, verified, FINAL report      (requested by Dr. Arjun Shah)
  NH10002 SHARMA, Priya  MR brain  -> received, verified, ready to report   (Dr. Arjun Shah)
  NH10003 MENON, Asha    DX chest  -> received, verified, FINAL report      (Dr. Kavya Nair)
  NH10004 IYER, Arjun    CT chest  -> SCHEDULED: send it live with scripts\\send-study.ps1 or the Orders page job file
  NH10005 DAS, Neha      CT chest  -> sent WITHOUT issuer: waits in the reconciliation queue (link it in the UI)
Refuses to run if patients already exist (use scripts\\reset-demo.ps1 -Yes for a clean environment).
"""
import json
import sys

from e2e_workflow import Client
from send_study import send

PATIENTS = [
    ("NH10001", "Kumar", "Ravi", "1981-03-14", "M", "CT_CHEST", "Dr. Arjun Shah", "final"),
    ("NH10002", "Sharma", "Priya", "1990-07-22", "F", "MR_BRAIN", "Dr. Arjun Shah", "ready"),
    ("NH10003", "Menon", "Asha", "1975-11-05", "F", "DX_CHEST", "Dr. Kavya Nair", "final"),
    ("NH10004", "Iyer", "Arjun", "1968-02-10", "M", "CT_CHEST", "Dr. Arjun Shah", "scheduled"),
    ("NH10005", "Das", "Neha", "1995-09-30", "F", "CT_CHEST", "Dr. Arjun Shah", "reconcile"),
]
FINDINGS = {
    "CT_CHEST": ("Synthetic CT phantom: elliptical body contour with two symmetric low-attenuation regions and two small dense foci. "
                 "All 64 axial slices received and verified.", "Demonstration report. No abnormality is described because the images are synthetic."),
    "DX_CHEST": ("Synthetic radiograph phantom, single frontal projection. Image complete and readable.",
                 "Demonstration report. Not a clinical diagnosis."),
}


def main():
    tech, rad = Client("tech"), Client("rad")
    if tech.call("GET", "/api/v1/patients?size=1", expect=200)["totalItems"] > 0:
        raise SystemExit("patients already exist - run scripts\\reset-demo.ps1 -Yes first for a clean demo environment")
    doctors = {d["display_name"]: d["id"] for d in tech.call("GET", "/api/v1/referring-doctors", expect=200)}
    summary = []
    for pid, fam, giv, dob, sex, exam, doctor, target in PATIENTS:
        p = tech.call("POST", "/api/v1/patients", {"identifier": pid, "issuer": "IMAGEFLOW-DEMO", "familyName": fam, "givenName": giv,
                                                   "birthDate": dob, "sex": sex}, expect=201)
        o = tech.call("POST", "/api/v1/orders", {"patientId": p["id"], "examCode": exam, "requestingUserId": doctors[doctor],
                                                 "clinicalNote": "Fictional demonstration order."}, expect=201)
        row = {"patient": pid, "order": o["orderNumber"], "accession": o["accessionNumber"], "exam": exam, "target": target}
        if target in ("final", "ready"):
            r = send(tech, o["orderNumber"])
            assert r["study"]["completenessState"] == "VERIFIED_COMPLETE" and r["study"]["identityState"] == "MATCHED", r
            row["study"] = r["study"]["id"]
            if target == "final":
                rep = rad.call("POST", f"/api/v1/studies/{r['study']['id']}/report", expect=201)
                f, i = FINDINGS[exam]
                rep = rad.call("PUT", f"/api/v1/reports/{rep['id']}", {"findings": f, "impression": i, "version": rep["version"]}, expect=200)
                rad.call("POST", f"/api/v1/reports/{rep['id']}/finalize", {"version": rep["version"]}, expect=200)
                row["report"] = "FINAL"
        elif target == "reconcile":
            r = send(tech, o["orderNumber"], missing_issuer=True)
            assert r["study"]["identityReason"] == "MISSING_ISSUER", r
            row["study"] = r["study"]["id"]
        summary.append(row)
        print(f"  {pid} {fam.upper()}, {giv}: {o['orderNumber']} {exam} -> {target}")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    sys.exit(main())
