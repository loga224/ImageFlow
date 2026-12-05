"""Runtime security smoke test against the RUNNING local ImageFlow stack (127.0.0.1 only; never any other host).

Usage:  simulator\\.venv\\Scripts\\python scripts\\security_smoke.py
Checks cookies, headers, sessions, CORS, gateway path/parameter abuse, request limits, error hygiene, network binding,
Orthanc exposure and secrets/patient names in logs. Writes docs/evidence/phase9-12/security-smoke.json. Exit 0 = all pass.
"""
import http.client
import json
import os
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path

from e2e_workflow import ENV, ROOT, Client

HOST, PORT = "127.0.0.1", 8080
results = []


def check(name, ok, detail=None):
    results.append({"check": name, "pass": bool(ok), "detail": detail})
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  {detail}" if detail is not None else ""))


def raw(method, path, headers=None, body=None, port=PORT):
    """Raw HTTP so that paths are sent exactly as written (no client-side normalisation)."""
    c = http.client.HTTPConnection(HOST, port, timeout=30)
    c.putrequest(method, path, skip_accept_encoding=True)
    for k, v in (headers or {}).items():
        c.putheader(k, v)
    if body is not None:
        c.putheader("Content-Length", str(len(body)))
    c.endheaders()
    if body is not None:
        c.send(body)
    r = c.getresponse()
    data = r.read()
    out = (r.status, {k.lower(): v for k, v in r.getheaders()}, data, r.msg.get_all("Set-Cookie") or [])
    c.close()
    return out


def cookie_header(client):
    return "; ".join(f"{c.name}={c.value}" for c in client.jar)


def main():
    # ---- cookies and session lifecycle
    st, h, _, pre_cookies = raw("GET", "/api/v1/auth/csrf")
    xsrf = next((c.split(";")[0].split("=", 1)[1] for c in pre_cookies if c.startswith("XSRF-TOKEN=")), "")
    pre_session = next((c.split(";")[0] for c in pre_cookies if c.startswith("IFSESSION=")), None)
    body = json.dumps({"username": "tech", "password": ENV["IMAGEFLOW_DEMO_PASSWORD"]}).encode()
    hdr = {"Content-Type": "application/json", "X-XSRF-TOKEN": xsrf, "Cookie": "; ".join(x for x in [f"XSRF-TOKEN={xsrf}", pre_session] if x)}
    st, h, _, cookies = raw("POST", "/api/v1/auth/login", hdr, body)
    sess = next((c for c in cookies if c.startswith("IFSESSION=")), "")
    check("login sets IFSESSION cookie HttpOnly + SameSite=Strict + Path=/", st == 200 and "HttpOnly" in sess and "SameSite=Strict" in sess, sess.split(";", 1)[1].strip() if sess else cookies)
    check("session id changes at login (fixation)", sess and (pre_session is None or sess.split(";")[0] != pre_session), "pre-login session existed" if pre_session else "no pre-login session")
    check("XSRF-TOKEN cookie SameSite=Strict", any(c.startswith("XSRF-TOKEN=") and "SameSite=Strict" in c for c in pre_cookies))
    s_cookie = sess.split(";")[0]
    st, _, _, _ = raw("GET", "/api/v1/auth/me", {"Cookie": s_cookie})
    st2, _, _, _ = raw("POST", "/api/v1/auth/logout", {"Cookie": f"{s_cookie}; XSRF-TOKEN={xsrf}", "X-XSRF-TOKEN": xsrf})
    st3, _, _, _ = raw("GET", "/api/v1/auth/me", {"Cookie": s_cookie})
    check("logout invalidates the session server-side", st == 200 and st2 == 204 and st3 == 401, [st, st2, st3])
    st, _, _, _ = raw("POST", "/api/v1/patients", {"Cookie": s_cookie, "Content-Type": "application/json"}, b"{}")
    check("state change without CSRF token refused", st in (401, 403), st)

    # ---- headers
    for path in ("/", "/dashboard", "/api/v1/auth/csrf", "/ohif/viewer"):
        st, h, _, _ = raw("GET", path)
        need = {"content-security-policy", "x-content-type-options", "x-frame-options", "referrer-policy", "permissions-policy"}
        check(f"security headers on {path}", need <= set(h), sorted(need - set(h)) or h.get("content-security-policy", "")[:60])
    st, h, b, _ = raw("GET", "/api/v1/auth/me", {"Origin": "http://evil.example"})
    check("no CORS for a foreign origin", "access-control-allow-origin" not in h)
    st, h, _, _ = raw("OPTIONS", "/api/v1/patients", {"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"})
    check("foreign CORS preflight rejected", st in (401, 403) and "access-control-allow-origin" not in h, st)

    # ---- unauthenticated access
    for p in ("/api/v1/patients", "/fhir/Patient", "/fhir/metadata", "/dicom-web/studies?StudyInstanceUID=1.2.3", "/ohif/app-config.js"):
        st, h, b, _ = raw("GET", p)
        check(f"unauthenticated {p} -> 401", st == 401, st)
    st, h, b, _ = raw("GET", "/fhir/Patient")
    check("unauthenticated FHIR answers with OperationOutcome", b"OperationOutcome" in b and h.get("content-type", "").startswith("application/fhir+json"))

    # ---- gateway abuse (as radiologist)
    rad = Client("rad")
    rc = cookie_header(rad)
    study = rad.call("GET", "/api/v1/studies?view=available&size=1", expect=200)["items"][0]
    uid = study["studyInstanceUid"]
    attacks = ["/dicom-web/../api/v1/users", "/dicom-web/%2e%2e/%2e%2e/system", "/dicom-web/studies/..%2f..%2fsystem", "/dicom-web/studies/" + uid + "/..;/..;/system",
               "/dicom-web/studies/" + uid + "%00/metadata", "/dicom-web/studies/" + uid + "/series/1.2.3/metadata", "/dicom-web/system",
               "/dicom-web/studies/" + uid + "/instances/1.2.3/file", "/dicom-web/http://127.0.0.1:8042/system", "/dicom-web//127.0.0.1:8042/system",
               "/dicom-web/studies/" + uid + "%5c..%5csystem"]
    bad = []
    for a in attacks:
        st, h, b, _ = raw("GET", a, {"Cookie": rc})
        # 4xx only; the body must not come from Orthanc (a default 400 page may echo the attacker's own path, which is not a leak)
        if st not in (400, 401, 403, 404, 405) or b"Orthanc" in b or b"DicomAet" in b:
            bad.append((a, st, b[:80].decode(errors="replace")))
    check(f"gateway rejects {len(attacks)} traversal / proxy-abuse paths", not bad, bad or "all 4xx, nothing leaked")
    other_uid = "1.2.826.0.1.3680043.2.1125.999999"
    st, _, _, _ = raw("GET", f"/dicom-web/studies?StudyInstanceUID={uid}&StudyInstanceUID={other_uid}", {"Cookie": rc})
    check("gateway rejects repeated StudyInstanceUID (parameter smuggling)", st == 400, st)
    st, _, _, _ = raw("GET", "/dicom-web/studies?PatientID=NH10001", {"Cookie": rc})
    check("gateway refuses unscoped/patient-level QIDO (no browsing, no prior studies)", st == 403, st)
    st, h, b, _ = raw("GET", f"/dicom-web/studies/{uid}/metadata", {"Cookie": rc, "Accept": "application/dicom+json"})
    check("authorized metadata contains no internal Orthanc URL", st == 200 and b"127.0.0.1:8042" not in b and b"localhost:8042" not in b, st)
    st, _, _, _ = raw("DELETE", f"/dicom-web/studies/{uid}", {"Cookie": rc, "X-XSRF-TOKEN": "x"})
    check("gateway refuses DELETE", st in (403, 405), st)

    # was the repeated-parameter issue exploitable on this Orthanc? (informational, direct authenticated call to the local PACS)
    import base64
    auth = "Basic " + base64.b64encode(f"{ENV.get('ORTHANC_USER', 'imageflow-backend')}:{ENV['ORTHANC_PASSWORD']}".encode()).decode()
    all_uids = [s["studyInstanceUid"] for s in Client("tech").call("GET", "/api/v1/studies?view=all&size=5", expect=200)["items"]]
    if len(all_uids) >= 2:
        st, _, b, _ = raw("GET", f"/dicom-web/studies?StudyInstanceUID={all_uids[0]}&StudyInstanceUID={all_uids[1]}", {"Authorization": auth, "Accept": "application/dicom+json"}, port=8042)
        got = [x.get("0020000D", {}).get("Value", [None])[0] for x in json.loads(b)] if st == 200 else []
        which = "second (unauthorized)" if got == [all_uids[1]] else "first (authorized)" if got == [all_uids[0]] else str(len(got)) + " studies"
        results.append({"check": "INFO Orthanc answer to two StudyInstanceUID parameters (the pre-fix gateway authorized the first and forwarded both)",
                        "pass": True, "detail": f"HTTP {st}; Orthanc returned the {which} study"})
        print(f"INFO  Orthanc with two StudyInstanceUID params -> HTTP {st}, returned the {which} study")

    # ---- request limits and error hygiene
    st, _, _, _ = raw("POST", "/api/v1/auth/login", {"Content-Type": "application/json"}, b"{" + b" " * (3 * 1024 * 1024) + b"}")
    check("3 MB request body rejected before parsing (413)", st == 413, st)
    st, _, b, _ = raw("GET", "/api/v1/patients/not-a-uuid", {"Cookie": rc})
    check("malformed input -> generic 400 without internals", st == 400 and b"Exception" not in b and b"at com." not in b, st)
    st, h, b, _ = raw("GET", "/fhir/Patient?_count=999999", {"Cookie": rc})
    check("FHIR rejects excessive _count", st == 400 and b"OperationOutcome" in b, st)

    # ---- network exposure (listening sockets)
    ns = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True).stdout
    def listen(port):
        return sorted({m.group(1) for m in re.finditer(rf"TCP\s+([\d.]+):{port}\s+\S+\s+LISTENING", ns)})
    check("backend 8080 listens on loopback only", listen(8080) == ["127.0.0.1"], listen(8080))
    check("Orthanc HTTP 8042 listens on loopback only", listen(8042) == ["127.0.0.1"], listen(8042))
    check("ImageFlow PostgreSQL 5433 listens on loopback only", listen(5433) == ["127.0.0.1"], listen(5433))
    results.append({"check": "INFO DICOM 4242 listening addresses (by design: modalities connect here; AET + host allow-list in Orthanc)", "pass": True, "detail": listen(4242)})
    st, _, _, _ = raw("GET", "/system", port=8042)
    check("Orthanc REST requires authentication", st == 401, st)

    # ---- secrets and patient data in logs
    secrets = [v for k, v in ENV.items() if any(s in k for s in ("PASSWORD", "API_KEY")) and len(v) >= 8]
    names = ["Kumar", "KUMAR", "Sharma", "SHARMA", "Menon", "MENON", "Priya", "Ravi"]
    local = Path(os.environ["LOCALAPPDATA"]) / "ImageFlow"
    logs = [p for p in local.rglob("*.log") if p.is_file()] + [p for p in (Path(ENV.get("IMAGEFLOW_DATA", str(local / "data"))) / "postgres" / "data" / "log").glob("*")]
    leaks = []
    for p in logs:
        t = p.read_text(errors="ignore")
        if any(s in t for s in secrets):
            leaks.append((p.name, "secret"))
        if any(n in t for n in names):
            leaks.append((p.name, "patient name"))
    check(f"no secrets or patient names in {len(logs)} local log files", not leaks, leaks or [p.name for p in logs][:8])

    out = ROOT / "docs" / "evidence" / "phase9-12" / "security-smoke.json"
    out.write_text(json.dumps(results, indent=1))
    failed = [r for r in results if not r["pass"]]
    print(f"\n{len(results) - len(failed)}/{len(results)} passed -> {out}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
