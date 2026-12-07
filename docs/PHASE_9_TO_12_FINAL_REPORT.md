# Phases 9–12 — Final Development Report (ImageFlow v1.0.0-rc1)

| | |
|---|---|
| Period | 2026-12-04 → 2026-12-07 |
| Machine | Employer-owned Windows 11, i3-12100 (4C/8T), 7.7 GB RAM; user-level only (no Docker, WSL2 or admin rights) |
| Data | Fictional patients, synthetic DICOM phantoms |
| Repository | Local Git, branch `main`. Not pushed, not tagged, not deployed |
| Independent PM review | **Open** (PMF-00) and carried to Phase 13. No approval is claimed |

> ⚠️ ImageFlow is a non-clinical demonstration. It is not a medical device, not production-secure, and not compliant
> with any healthcare regulation.

## 1–4. Phase status

| Phase | Status | Basis |
|---|---|---|
| **9 FHIR interoperability** | **COMPLETE — VERIFIED** | `/fhir` serves Patient, ImagingStudy and DiagnosticReport from real ImageFlow data. Every resource type, Bundle, CapabilityStatement and OperationOutcome passes the official HAPI FHIR R4 validator with 0 errors; a negative control proves the validator rejects invalid content. The API and browser E2E retrieve all three resources for a real C-STORE'd study, and an unauthorized doctor gets 404 / empty searches. |
| **10 Security hardening** | **COMPLETE — VERIFIED**, with a documented residual risk | 10 issues found and fixed, each with regression tests (§6). Runtime security smoke 32/32. Dependency scans: npm 0 and pip 0 known vulnerabilities; Maven has 3 Spring 6.2 advisories that are not fixable without Spring Boot 4 and are not reachable (§6). |
| **11 Final testing and bug fixing** | **COMPLETE — VERIFIED** | All 6 known items addressed (item 6, the PM review, deliberately kept open). The full workflow passes for CT, MR and DX. Responsive, keyboard and zoom checks pass in Chrome; cross-engine checks pass in Firefox; the browser E2E passes in Edge. Touch is verified **by emulation only** (§9). |
| **12 Deployment and GitHub preparation** | **PARTIALLY COMPLETE** | All release files were prepared, the RC commit was made after a safety review, and the clean-clone build and tests pass. **Not verifiable here:** `setup-orthanc.ps1` from a clean machine (the installer is no longer on disk and the Orthanc site is unreachable from this network), and the GitHub Actions workflow (it has never run on GitHub). Docker Compose was not provided (Docker is not installed and was not installed; no unexecuted configuration was shipped). |

## 5. Implemented FHIR functionality

- **Implementation:**
  - HAPI FHIR 8.12.1 structures and the JSON parser inside the existing Spring Boot app (no separate FHIR server, no JPA);
  - `backend/.../fhir/` contains `FhirController`, `FhirService`, `FhirExceptionHandler`, `FhirException` and `FhirConfig`;
  - Flyway V3 stores the DICOM StudyDate/StudyTime plus per-instance modality, series and instance numbers.
- **Endpoints:**
  - `GET /fhir/metadata`
  - `/fhir/Patient[/{id}]`, `/fhir/ImagingStudy[/{id}]` and `/fhir/DiagnosticReport[/{id}]`
  - content type `application/fhir+json`
- **Search:**
  - Patient: `_id`, `identifier`, `family`, `name`
  - ImagingStudy: `_id`, `patient`, `subject`, `identifier` (DICOM UID or accession)
  - DiagnosticReport: `_id`, `patient`, `subject`, `status`
  - searchset Bundles with `total`, `fullUrl` and self/next/previous links, paged with `_count` (1–100) and `_offset`
- **Mapping rules:**
  - **Patient:** identifier system `urn:imageflow:patient-id:<issuer>` (issuer semantics kept; MR type; assigner); official name; gender; birthDate; active. Nothing invented.
  - **ImagingStudy:** status `available`, and only for studies that are matched and verified-complete. Identifiers are `urn:dicom:uid|urn:oid:<StudyUID>` and the ACSN accession. It carries the subject; DCM modality; the started date (DICOM date, date precision, because DICOM has no timezone); series and instance counts; every Series and SOP Instance UID with its SOP Class (`urn:oid`). There is no endpoint, URL or credential.
  - **DiagnosticReport:** final reports only. Category RAD, LOINC 18748-4, subject and ImagingStudy references (both resolvable), effective (study date) and issued (finalization time), the results interpreter as display, the impression as conclusion, the full text as `presentedForm`, and an HTML-escaped narrative. The order number is the filler identifier.
- **Errors and audit:**
  - Unknown or repeated parameters return 400; unsupported `_format` returns 406; non-GET returns 405; unknown types and resources return 404.
  - 401 and 403 from the security layer are also OperationOutcome.
  - Every read and search is audited (`FHIR_READ`, `FHIR_SEARCH`), and denials are audited as `DENIED`.
- **Security:**
  - the same session authentication and the same role and object rules as the app, applied in SQL so totals and paging leak nothing;
  - paging links are rebuilt from validated parameters, and following a link applies authorization again (tested with a copied link);
  - administrators and technicians cannot read reports, matching the application.
- **UI:** a FHIR JSON sheet with **Copy JSON** on the patient, study and final report screens, plus an
  **Interoperability** page with the capability summary and a query runner (responsive, keyboard accessible).
- **Examples:** [docs/API.md](API.md) and the [Postman collection](api/ImageFlow-FHIR.postman_collection.json). The
  collection itself was not run in Postman; the same calls are executed by `scripts/e2e_workflow.py` steps 21–24.

## 6. Security issues identified and fixed (Phase 10)

| # | Finding | Severity (own rating) | Fix and regression test |
|---|---|---|---|
| 1 | **DICOMweb gateway parameter smuggling.** It authorized the *first* `StudyInstanceUID` but forwarded *all* of them. Against the real Orthanc, `?StudyInstanceUID=<own>&StudyInstanceUID=<other>` returned the **other** study's QIDO attributes (patient name, ID and so on) | High | Repeated parameters are rejected (400) and only the authorized UID is forwarded. `SecurityRegressionTest.gatewayRejectsParameterSmugglingAndProxyAbuse`; the runtime smoke test confirms the old Orthanc behaviour (INFO line) |
| 2 | A referring doctor could order for any patient UUID and so gain access to that patient (horizontal escalation) | Medium | Orders require that the patient is already visible; `objectLevelAccessAcrossDoctorsAndPatients` |
| 3 | A disabled account or a changed role kept its session (up to 30 min) | Medium | `SessionRevalidationFilter` checks `enabled` and `role` on every request; `disabledOrRoleChangedUserLosesSessionImmediately` |
| 4 | Unbounded JSON bodies, including on the unauthenticated login (memory exhaustion on a 256 MB heap) | Medium | `RequestLimitsFilter`: 2 MB limit (413) and Content-Length required (411); `oversizedAndChunkedBodiesAreRejectedBeforeParsing` |
| 5 | A locked account answered 423, which revealed which usernames exist | Low | One generic 401 message; `lockedAndUnknownAccountsGiveTheSameAnswer…` |
| 6 | No limit on failed logins per client (password spraying) | Low | `LoginRateLimiter`: 20 failures per 10 min per address → 429; same test |
| 7 | LIKE wildcards in search (`%` matched everything) | Low | `Sql.likePrefix` escaping in all searches; `injectionAttemptsAreInert…` |
| 8 | No Permissions-Policy or COOP; Secure cookie flag not configurable | Low | Headers added; `IMAGEFLOW_COOKIE_SECURE`; `securityHeadersAndNoCors` |
| 9 | The report immutability trigger returned NEW on DELETE, so draft deletes were silently skipped | Low (integrity) | Flyway V3 trigger fix; `FhirApiTest` asserts that drafts can be deleted and finals cannot |
| 10 | Stale PID files after a reboot: `start-orthanc` trusted a reused PID (it belonged to Firefox's `crashhelper.exe`, so Orthanc was not started), and `stop-imageflow` would stop any `java` process holding the recorded PID | Medium (operational safety) | `Get-OwnedProcess` verifies the executable path or jar before trusting or stopping a process; stale files are cleared. Tested against the real stale PID and a fake PID file |

**Verified, no issue found:**
- bcrypt hashing; 30 min session timeout; logout invalidation; session ID changes at login;
- cookies `HttpOnly; SameSite=Strict; Path=/`; CSRF on all state changes; no hardcoded credentials (secret scan of all staged files);
- parameterized SQL everywhere (injection tests);
- XSS: React escaping, no `dangerouslySetInnerHTML`, validated names, escaped FHIR narrative;
- no CORS; CSP and frame/referrer headers; errors without internals;
- gateway path traversal, encoded and proxy-abuse paths (11 variants) refused; no SSRF surface (fixed upstream, allow-listed paths);
- PACS URLs and credentials never reach the browser;
- 8080, 8042 and 5433 bind to loopback only; Orthanc REST requires authentication;
- no secrets or patient names in logs.

**Dependencies:**
- **npm:** 10 advisories → **0**. Upgraded React Router 7.18.7, Vite 6.4.6, Vitest 5.1.2 and PostCSS 8.5.34.
- **pip-audit:** **0** for the simulator.
- **OSV.dev (98 → 88 Maven runtime dependencies):** HAPI 8.12.1, plus patched Tomcat 10.1.62, Jackson 2.21.9, PostgreSQL JDBC 42.7.15, Log4j 2.25.6, OpenTelemetry 1.68.0, commons-lang3 3.22.0 and Guava 33.8.0.
- **Residual:** three Spring Framework 6.2.19 advisories (GHSA-549f-4rpc-3rw9, GHSA-j9f9-w8pj-32f8, GHSA-pc63-qcmh-9cmg) have open-source fixes only in 7.0.9 or later. The affected features (`EscapedErrors`/server views, SSE fragments, `XsltView`) occur **0 times** in the code. Remedy: Spring Boot 4.
- **Note:** I first wrongly dismissed these as 7.x-only and corrected that after reading the full OSV ranges ([dependency-scan-maven.json](evidence/phase9-12/dependency-scan-maven.json)).
- **Not done:** no DAST scanner (such as ZAP) was run. The testing was scripted and manual against the local stack only.

## 7. Automated test results (final run 2026-12-05, `scripts\run-tests.ps1`, exit 0)

| Suite | Result |
|---|---|
| Simulator (pytest; includes 6 real-Orthanc tests) | **79 passed** |
| Backend (JUnit, embedded PostgreSQL + production migrations): ApiIntegration 15, **FhirApi 8**, **SecurityRegression 9**, ChangePoller 16, CompletenessEvaluator 9, IdentityMatcher 24, OrthancClient 9 | **90 passed** |
| Frontend (Vitest: UI 10, including the focus regression test; FHIR helpers 3) and type-checked production build | **13 passed**, build OK |
| **Total** | **182 passed, 0 failed, 0 skipped** (with Orthanc running) |

**Clean clone** (fresh `git clone` of the commit into a temporary folder):
- frontend `npm ci` + 13 tests + build: OK
- backend 90/90: OK
- simulator in a new venv: 73 passed, 6 skipped (no `.env` in a fresh clone; the same behaviour as CI)
- `setup-postgres.ps1`: OK (SHA-1 verified)
- `init-demo.ps1`: generated a complete `.env`, then stopped correctly at the prerequisite check (no Orthanc in the clone; the ports were held by the running stack)

## 8. End-to-end workflow results (real stack: Orthanc + PostgreSQL + backend + built UI)

`scripts\run-live-checks.ps1` (final run 2026-12-05 15:34): **all 8 groups passed**
([live-checks-20261205-153419.json](evidence/phase9-12/live-checks-20261205-153419.json)).

- **API E2E** (`e2e_workflow.py`): **CT 19/19, MR 18/18, DX 18/18.** The 20 brief steps are mapped onto these:
  1. sign in;
  2. register the patient;
  3. create the order;
  4. prepare the study;
  5. register the manifest;
  6. real C-STORE;
  7. detect the study;
  8. match identifiers and verify every expected SOP UID (64/20/1);
  9. study on the worklist;
  10. viewer launch;
  11. gateway QIDO and WADO including the pixel frame;
  12. report draft and final;
  13. referring doctor reads the study and report;
  14. FHIR Patient, ImagingStudy and DiagnosticReport;
  15. the unauthorized doctor gets 404 / empty FHIR results.

  For CT, a study sent without an issuer is also confirmed to land in the reconciliation queue and to be invisible to
  radiologists.
- **Browser E2E** (`ui-e2e.mjs`, the real UI driven by forms and clicks): **22/22** in Chrome (final run) and
  **22/22 in Microsoft Edge** (final build, 2026-12-07). The steps cover:
  - login, including the wrong-password case;
  - register and order;
  - real send, then verified 64/64/64;
  - radiologist worklist and **OHIF renders**;
  - draft, save and finalize;
  - referring doctor reads the report and opens the **FHIR sheet + Copy JSON**;
  - FHIR retrieval and the denial for another doctor;
  - **a mismatched study linked through the Resolve panel**, a second one **rejected through the dialog**, and the
    linked study reaching the radiology worklist.
- **Viewer:** OHIF CT, MR and DX all render in 3.7, 3.3 and 3.5 s, with 0 direct Orthanc requests and a 26–27 MB JS heap.
  Mouse scroll, window/level and zoom change the image. The **onboarding tour no longer appears** on fresh profiles.
- **Demo reset** (`reset-demo.ps1 -Yes`):
  - deleted only the marked data folder's `orthanc` and `postgres` subfolders and `simulator\runs`;
  - re-initialized the database and seeded 5 fictional patients through the real simulator ([log](evidence/phase9-12/reset-demo-20261205.txt));
  - refuses to run without `-Yes` or without the marker file.

## 9. Responsive verification

- **Chrome:**
  - **528 page checks, 0 failures** across 22 viewports: 13 portrait widths (320–2560), 7 landscape sizes, and 2 views equivalent to 200% browser zoom (1280×800 and 1440×900);
  - every role and every route, including Interoperability and the FHIR sheets;
  - failure criteria: horizontal overflow, error state, missing title, or a JS exception.
- **Keyboard:** login tab order, Enter submits, focus moves into dialogs and sheets, and Escape closes them. All passed
  after fixing the focus bug.
- **Firefox 162 (Gecko, via WebDriver BiDi, headless, throw-away profile):** 75 checks (5 widths × 15 routes), 0 failures,
  and OHIF renders. Firefox found a real mobile-card overflow on the Audit page, which is now fixed.
- **Edge (Chromium):** browser E2E 22/22. Edge uses the same engine as Chrome, so this is not an extra engine.
- **Touch:** **EMULATED only.** In Chrome DevTools touch emulation at 390×844 and 844×390, one-finger drag changes
  window/level and pinch zooms.
- **Not tested:** physical iPhone, Android or tablet; **Safari/WebKit**.
- **Phone viewer changes:** CSS for widths under 768 px only. The logo and secondary header items are hidden, the toolbar
  scrolls horizontally, the study panel collapses, and the notice moves so that the window/level and slice overlays stay
  readable. Desktop is unchanged.

## 10. Hardware measurements

**Idle**, after reset and seed ([hardware-idle.json](evidence/phase9-12/hardware-idle.json)):

| Component | Private memory |
|---|---|
| Backend JVM (`-Xmx256m`, SerialGC) | 284 MB |
| Orthanc | 93 MB |
| PostgreSQL (12 processes) | 49 MB |
| Free RAM | 747 MB of 7,877 MB |

The free RAM figure reflects the owner's IDEs, browsers and Java language servers using about 6 GB. The backend jar is
78 MB and the data folder 90 MB.

**Under load:** sampled every 2 s for 7 min during the full live-check run
([hardware-under-load.json](evidence/phase9-12/hardware-under-load.json)):

| Process | Private memory, min–max (avg) |
|---|---|
| Backend | 290–295 MB (293) |
| Orthanc | 123–166 MB (145) |
| PostgreSQL | 31–73 MB (64) |
| Headless test browsers | up to 835 MB |
| System free RAM | 309–1,558 MB (avg 799) |

**Timings**, from the final API E2E run:

| Metric | CT | MR | DX |
|---|---|---|---|
| DICOM transmission (manifest + C-STORE) | 64 instances in 1.57 s | 20 in 0.53 s | 1 in 0.36 s |
| Study detection to verified + matched (5 s poll interval) | 6.0 s | 4.1 s | 2.0 s |
| Viewer load to first rendered image | 3.7 s | 3.3 s | 3.5 s |

**FHIR response time:** 3.7–27.8 ms per request (reads and searches, with audit).

## 11. Remaining defects and limitations

1. **PMF-00:** the independent PM review is open (Phase 13).
2. **Spring Framework 6.2:** three advisories remain, not reachable (§6). Remedy: Spring Boot 4.
3. **Touch:** emulation only. No physical-device testing and no Safari/WebKit testing.
4. **`setup-orthanc.ps1`:** not executed from a clean machine. The documented manual procedure it automates was used on
   2026-12-04.
5. **CI:** the GitHub Actions workflow has not run on GitHub.
6. **Postman collection:** not executed in Postman (the equivalent calls are tested).
7. **OHIF prior studies:** unavailable by design (single-study gateway). At phone widths OHIF's secondary header items
   are hidden.
8. **FHIR validation:** in-memory terminology only, so LOINC and DICOM codes are not validated against terminology
   servers (warnings, not errors). `resultsInterpreter` is display-only because no Practitioner resource is exposed.
9. **Scope:** localhost only; no TLS, backup tooling, high availability or Docker deployment.
10. **LICENSE holder:** the copyright line reads "The ImageFlow author". The owner may want to put their name before
    publishing.
11. **Evidence folder:** `docs/evidence/` contains historical evidence, including earlier `-FAILED` runs that were kept on
    purpose.

## 12. Repository safety verification

- `.gitignore` reviewed and extended:
  - added `.github/modernize/` (IDE extension tooling), `.claude/`, `data/`, `*.pid`, `*.tsbuildinfo`;
  - `.gitattributes` added for line endings.
- **Staged-set review before committing** (410 files, 13.3 MB):
  - **0** files matching `.env`, `tools/`, DICOM, `sample-data`, runs, `node_modules`, `dist`, `target`, `.venv`, `.exe`, `.jar`, archives, logs or databases;
  - **0** occurrences of any secret value from `.env`;
  - **0** personal identifiers or user-profile paths;
  - the only `.env` values that appear in code are the non-secret default account name `imageflow-backend` and the documented data path.
- **Not committed:**
  - Orthanc, its plugins, PostgreSQL binaries, Maven and innoextract;
  - DICOM data (synthetic phantoms are generated locally).
- **Licences:** MIT `LICENSE` for ImageFlow code only; `THIRD_PARTY_NOTICES.md` lists third-party licences (GPL/AGPL
  Orthanc stack not redistributed) and HL7/DICOM trademarks.

## 13. Git commit status

| Commit | Content |
|---|---|
| `96654f0014884647d85d414a4c3b7bc1e32b98d5` | `main`, "ImageFlow v1.0.0-rc1: imaging workflow, DICOMweb gateway, FHIR R4 read API" (author: the configured local Git identity) |
| Follow-up commit | Final verification evidence, this report, the PID-safety and `check-env` script fixes, and the status update. Its hash is shown by `git log` |

No remote is configured. Nothing has been pushed, tagged or published.

## 14. Release candidate status

**v1.0.0-rc1 is ready for the Phase 13 independent final acceptance review.**
- Versions: backend `1.0.0-rc1`, frontend `1.0.0-rc1`, simulator `1.0.0rc1`.
- Release notes: [RELEASE_NOTES_v1.0.0-rc1.md](RELEASE_NOTES_v1.0.0-rc1.md).
- No public tag or release exists. Publishing to GitHub waits for the owner's approval.

## 15. Startup and demonstration commands

```powershell
# one-time (see README "Installation" for the external binaries)
scripts\setup-postgres.ps1
scripts\setup-orthanc.ps1 -Installer C:\path\OrthancInstaller-Win64.exe
python -m venv simulator\.venv ; simulator\.venv\Scripts\python -m pip install -e "simulator[test]"
scripts\init-demo.ps1                  # .env with random secrets, checks, build, start, fictional demo data

# daily
scripts\start-imageflow.ps1            # http://127.0.0.1:8080  (admin / tech / rad / refdoc / refdoc2; password in .env)
scripts\health.ps1
scripts\send-study.ps1 ORD-5004        # live C-STORE of the scheduled CT order   (-MissingIssuer → reconciliation demo)
scripts\demo.ps1 -Modality CT,MR,DX    # scripted E2E incl. FHIR + mismatch
scripts\stop-imageflow.ps1
scripts\reset-demo.ps1 -Yes            # explicit, ImageFlow data only

# verification
scripts\run-tests.ps1                  # 182 automated tests
scripts\run-live-checks.ps1            # live E2E, browsers, viewer, security (stack running)
scripts\measure-under-load.ps1         # the same, with memory sampling
```

## 16. Instructions for the independent final reviewer (Phase 13)

1. **Read** README.md, this report, [API.md](API.md), [RELEASE_NOTES](RELEASE_NOTES_v1.0.0-rc1.md) and
   THIRD_PARTY_NOTICES.md. Then inspect `git log` and `git show --stat HEAD~1..HEAD`.
2. **Reproduce:**
   - run `scripts\check-env.ps1`, `scripts\run-tests.ps1` and `scripts\start-imageflow.ps1`;
   - the stack is left running with clean demo data, so you can start there;
   - finally run `scripts\run-live-checks.ps1`, about 15 minutes; it adds fictional records, and `reset-demo.ps1 -Yes`
     restores a clean state.
3. **Walk through manually** (suggested order):
   1. As `tech`, send `ORD-5004` (`send-study.ps1`) and watch Orders and Studies.
   2. Link the `ACC-5005` study in **Reconciliation**.
   3. As `rad`, open the worklist and the viewer (CT, MR, DX), and report the MR (`ACC-5002`).
   4. As `refdoc`, read the reports and use **FHIR** and **Interoperability**.
   5. As `refdoc2`, confirm that the same records are "Not found".
   6. Try a phone width in the browser's device mode.
4. **Challenge the security claims:**
   - `scripts\security_smoke.py`;
   - `backend/src/test/.../SecurityRegressionTest.java`;
   - the gateway (`DicomWebGateway.java`), `AccessPolicy.java` and `FhirService.java` (visibility rules in SQL).
5. **Check the limitations in §11 against your acceptance criteria.** In particular: emulated touch only, the
   Spring 6.2 residual advisories, the unexecuted `setup-orthanc.ps1` and CI, and the open PMF-00.
6. **Record findings** in `docs/management/PM_REVIEW_FINDINGS.md`. Publishing to GitHub requires the owner's explicit
   approval.

## Evidence index (`docs/evidence/phase9-12/`)

| File | Content |
|---|---|
| `e2e-20261205-1526*.json` | Final API E2E for CT, MR, DX (`-FAILED` files from earlier attempts are kept) |
| `ui-e2e-*.json`, `edge/ui-e2e-*.json` | Browser E2E in Chrome and Edge |
| `responsive-2026-12-05T10-02-19-075Z.json` | Final responsive, keyboard and zoom matrix |
| `firefox-check.json` | Gecko cross-engine check |
| `ohif-render.json` | OHIF render, requests and memory |
| `viewer-interaction-1440x900.json`, `viewer-touch-emulated-*.json` | Viewer mouse and (emulated) touch checks |
| `security-smoke.json` | Runtime security checks (32) |
| `dependency-scan-maven.json` | Final OSV dependency scan with the residual-risk note |
| `hardware-idle.json`, `hardware-under-load.json` | Memory measurements |
| `live-checks-*.json` | Per-group results |
| `reset-demo-20261205.txt` | Reset and seed log |
| `screenshots/` | Run screenshots; curated README screenshots are in `docs/screenshots/` |
