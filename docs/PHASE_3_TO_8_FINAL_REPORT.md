# Phases 3–8 — Combined Development Report

| | |
|---|---|
| Date | 2026-12-04 |
| Scope | Phase 3 environment · 4 simulator · 5 Orthanc integration · 6 secure OHIF viewer · 7 backend · 8 frontend |
| Machine | Employer-owned Windows 11, i3-12100 (4C/8T), 7.7 GB RAM. User-level only; no Docker, WSL2, admin rights or system services. |
| Data | Synthetic phantoms and fictional identities only |
| Not done (by instruction) | FHIR, public deployment, any Git push |
| PM review | **Not approved.** PMF-00 (the full PM review document) is still missing, so no independent approval is claimed. |

> ⚠️ Non-clinical demonstration. Not a medical device. Nothing here is for diagnosis or patient care.

## A. Status per phase

| Phase | Status | Basis |
|---|---|---|
| 3 Environment | **COMPLETE — VERIFIED** | Orthanc 1.13.1, PostgreSQL 16.16, JDK 21, Maven, Node and the Python venv all run user-level. `check-env.ps1` exits 0. A single start command and a stop command are both verified. |
| 4 Simulator | **COMPLETE — VERIFIED** | 79/79 tests pass, including 6 against the real Orthanc. Real C-STORE of CT (64), MR (20) and DX (1) instances. |
| 5 Orthanc integration | **COMPLETE — VERIFIED** | Detection, identity matching and SOP-level completeness have been checked against real Orthanc, along with these edge cases: missing issuer, accession conflict, duplicate, replay, SOP collision, content conflict, restart persistence, and the storage limit. |
| 6 Secure OHIF viewer | **COMPLETE — VERIFIED** | OHIF renders CT, MR and DX through the authenticated gateway, with 0 direct Orthanc requests. Study, series and instance authorization is enforced. Scroll, window/level and zoom were exercised with real mouse input. See §H for limitations. |
| 7 Backend | **COMPLETE — VERIFIED** | Spring Boot, PostgreSQL and Flyway. 73/73 JUnit tests pass (15 API integration tests on embedded PostgreSQL with the production migrations). The API E2E passes for CT, MR and DX. |
| 8 Frontend | **COMPLETE — VERIFIED** | React + TypeScript + Tailwind with 17 screens and role-specific UI. A browser-driven UI E2E passes 15/15 steps. 400 responsive page checks across 20 viewports found 0 failures. |

"Verified" here means executed against the real running stack (Orthanc + PostgreSQL + backend + built frontend + headless Chrome), not only against mocks. The evidence is listed in §I.

## B. What was built

- **Simulator** (`simulator/`)
  - Generates synthetic CT/MR/DX studies and prepares fictional studies with consistent UID remapping.
  - Sends by real C-ECHO/C-STORE with bounded retries.
  - Uses a two-step manifest API: it announces the expected SOP UIDs before sending and reports the result after.
- **Orthanc** (`infrastructure/orthanc/`, `scripts/start-orthanc.ps1`)
  - Native Orthanc with the DICOMweb and OHIF plugins.
  - HTTP is bound to 127.0.0.1 with authentication on.
  - DICOM uses an AET/host allow-list.
  - `OverwriteInstances=false`, `MaximumStorageMode=Reject`, and small caches.
- **Backend** (`backend/`)
  - Built on Spring Boot 3.5.16, Spring Security, JdbcClient, Flyway, PostgreSQL 16.16 (port 5433, separate owner and app roles).
  - Authentication:
    - 4 roles
    - session cookie (SameSite=Strict) and CSRF protection
    - bcrypt password hashes
    - lockout after 5 failures for 15 min
    - deny-by-default; unauthorized objects return 404
  - Patients and orders: patient registry with a unique identifier + issuer; orders with generated order and accession numbers.
  - Change-log poller with an atomic checkpoint and a sweep.
  - Identity rules: exact identifier + issuer, and accession → order of the same patient and modality. Matching is never by name.
  - SOP-level completeness against the PACS.
  - Reconciliation actions: link and reject, both audited and validated server-side.
  - Reports:
    - DRAFT → FINAL
    - finalization is blocked unless the study is matched and verified
    - FINAL reports are immutable through both the API and a database trigger
    - optimistic versioning
  - Append-only audit log; the app role has no UPDATE or DELETE on it.
  - Dashboard and status APIs computed from the database (no hardcoded statistics).
- **Imaging gateway** (`gateway/`)
  - Allow-listed DICOMweb proxy that checks study, series and instance membership.
  - Streams responses and rewrites JSON so internal URLs never leak.
  - Audits viewer launches.
  - Serves the OHIF static assets with ImageFlow's own `app-config.js` and a non-diagnostic notice.
  - On phone-width screens it collapses OHIF's study panel so the image gets the width.
- **Frontend** (`frontend/`), built from the Phase 2 prototype design system. The 17 screens are:
  1. Login
  2. Dashboard (4 role variants with live figures)
  3. Patients
  4. Register patient
  5. Patient profile
  6. Orders
  7. New order
  8. Worklist / Studies (views per role)
  9. Study detail (completeness counters, identity comparison, series, timeline)
  10. Reconciliation queue
  11. Resolve panel (link or reject)
  12. Integrated viewer
  13. Report editor (autosave, finalize dialog)
  14. Final report (read-only, with disclaimer)
  15. Users
  16. Audit log
  17. Settings / system status

  Below 768 px every table becomes cards, and navigation moves to a bottom tab bar and a drawer.
- **Scripts:**
  - `start-imageflow.ps1` is the single start command (PostgreSQL → Orthanc → backend, plus `-Rebuild`); `stop-imageflow.ps1` stops everything.
  - `demo.ps1` runs the API E2E; `run-tests.ps1` runs all suites; `check-env.ps1` checks the environment.
  - `scripts/cdp/*.mjs` are dependency-free headless-Chrome checks.

## C. Versions

| Component | Version |
|---|---|
| Orthanc | 1.13.1 (extracted from the official OrthancInstaller 26.11.1 with innoextract 1.9; GPG verified) |
| DICOMweb plugin | 1.24 |
| OHIF plugin | 1.8. It bundles OHIF v3; the exact OHIF release could not be read from the compressed plugin. |
| PostgreSQL | 16.16 (zonky binaries from Maven Central, SHA-1 verified) |
| Java / Spring Boot | Temurin 21.0.12 / 3.5.16 |
| Python / pydicom / pynetdicom | 3.14.10 / 3.0.2 / 3.0.4 |
| Node / React / Vite / TypeScript / Tailwind | 24.19.0 / 18.3.1 / 6.0.5 / 5.7.2 / 3.4.17 |

## D. Test results (final run 2026-12-04 13:31, `scripts\run-tests.ps1`)

| Suite | Result |
|---|---|
| Simulator (pytest; includes 6 real-Orthanc tests) | **79 passed**, 0 failed, 0 skipped |
| Backend (JUnit; 15 API integration tests on embedded PostgreSQL with the production Flyway migrations, plus poller, matcher, completeness and client tests) | **73 passed**, 0 failed |
| Frontend (vitest) and type-checked production build | **9 passed**; build OK |
| **Total** | **161 passed, 0 failed** |

## E. End-to-end results (real stack)

**API E2E** (`scripts\demo.ps1 -Modality CT,MR,DX`). Each run is 20 steps plus a security denial:
- **CT** passes (64/64/64). The extra mismatch step also passes: a CT study sent without an issuer lands in the reconciliation queue in about 2 s and is invisible (404) to the radiologist. It is matched by the exact Study Instance UID (`e2e-20261204-130648.json`).
- **MR** passes (20/20) and **DX** passes (1/1).
- Detection to verified-complete took 2–6 s.

**UI E2E** (`scripts/cdp/ui-e2e.mjs`). This drives the rendered React UI by filling forms and clicking buttons. **15/15 pass:**
1. Login through the form.
2. A wrong password shows an error message.
3. The technician signs in again.
4. Register a patient.
5. Create an order from the patient profile.
6. The simulator sends by real C-STORE.
7. The study is linked and verified (4.5 s).
8. Study detail shows 64/64/64.
9. The study appears on the radiologist worklist.
10. OHIF renders in the integrated viewer.
11. Draft report saved.
12. Report finalized (now read-only).
13. The referring doctor reads the final report.
14. The order shows Reported.
15. A different referring doctor gets "Not found", and no patient data appears.

## F. Viewer (Phase 6)

**Rendering** (`ohif-render-final.json`, 1440×900, headless Chrome with software WebGL):

| | Render time | Gateway requests | Direct Orthanc requests | JS heap |
|---|---|---|---|---|
| CT | 3.4 s | 68 | 0 | 26 MB |
| MR | 2.2 s | 24 | 0 | 28 MB |
| DX | 3.3 s | 5 | 0 | 28 MB |

**Interaction** (`viewer-interaction-1440x900.json`), using real mouse input on the integrated page:
- the wheel scrolled from slice 1 to slice 6 of 64
- left-drag changed window/level from 400/40 to 640/200
- right-drag zoom changed the rendered pixels

**Integrated page** (`responsive-*.json`, `viewer`) renders real pixels at 1440×900, 390×844 portrait (after the automatic panel collapse) and 844×390 landscape.

**Security:**
- Unauthorized study, series or instance → 404.
- STOW, DELETE and other non-allow-listed routes are refused.
- Internal BulkDataURIs are rewritten.
- Unmatched or incomplete studies can never be viewed.
- Viewer launches are audited.

All of this is covered by `ApiIntegrationTest.gatewayAuthorizesStudySeriesAndInstance` and `viewerLaunchAuditedAndUnmatchedNeverViewable`, plus the E2E.

## G. Responsive and screenshots (Phase 8)

**Responsive check** (`scripts/cdp/ui-responsive-check.mjs`):
- Viewports:
  - portrait: 320, 360, 375, 390, 414, 768, 820, 1024, 1280, 1366, 1440, 1920 and 2560
  - landscape: 640×320, 667×375, 844×390, 896×414, 1024×768, 1180×820 and 1366×1024
- Each viewport was checked for every role and every core route: **400 page checks, 0 failures.**
- What counts as a failure: horizontal page overflow, an error state, a missing page title, or a JS exception.

**Screenshots** (41, in `docs/evidence/phase6-8/screenshots/`):
- desktop dashboards for all 4 roles, and the mobile dashboard
- patients (desktop and mobile), patient profile
- order creation (desktop and mobile)
- worklist (desktop, mobile and tablet)
- reconciliation queue and detail (desktop and mobile)
- report (desktop and mobile), users, audit, settings/status
- viewer: desktop, mobile portrait, mobile landscape, and the small-screen notice
- UI E2E steps (`ui-e2e-*.png`), OHIF CT/MR/DX renders, and the viewer interaction result

## H. Hardware (measured on this machine, stack running)

| Item | Measured |
|---|---|
| Backend JVM (`-Xmx256m`, SerialGC) | ≈256 MB private |
| Orthanc | ≈79 MB private |
| ImageFlow PostgreSQL (11 processes) | ≈50 MB private in total |
| OHIF in the browser | 26–28 MB JS heap per study |
| Free RAM with the stack running | 0.5–0.7 GB of 7.7 GB. About 0.65 GB is used by an unrelated VS Code Java extension. |
| Storage | `D:\ImageFlowData` ≈98 MB (Orthanc + PostgreSQL); frontend bundle 280 kB JS / 33 kB CSS |
| Backend test suite | 39–45 s, with `-Xmx320m` |

The stack runs on 8 GB, but with little headroom. Close other heavy applications (IDE language servers, browsers with many tabs) for demonstrations.

## I. Defects found and fixed during verification

1. OHIF `manifest.json` returned 401 because the asset was not on the security permit list. Fixed.
2. The sidebar's "Sign out" was clipped at a 900 px height because the banner pushed the sticky sidebar down. Fixed: the banner is now sticky and the sidebar and topbar are offset.
3. On phones, OHIF's study panel left the image viewport about 60 px wide. Fixed: the gateway's injected config collapses the panel automatically below 768 px.
4. The E2E mismatch assertion accepted *any* MISSING_ISSUER study, so it could pass on stale data. It now matches the exact Study Instance UID. The earlier run `e2e-20261204-130539.json` used the weak check; `130648` uses the strict one.
5. The new `/audit` route wasn't served by the backend's SPA route list. Found by the responsive check and fixed.
6. Earlier in the session:
   - an IngestionStore deadlock risk (now joins the Spring transaction)
   - a BOM in the PostgreSQL bootstrap SQL
   - pixel verification used the fragment list instead of `/frames/0/raw`
   - test identity pollution
   - simulator manifest mutation

## J. Known limitations and open items

- **PMF-00:** the full PM review is still missing. Nothing in this report constitutes independent approval.
- **OHIF:**
  - The "prior studies" query by Patient ID is blocked (403) by design, because the gateway allows only study-scoped queries. OHIF shows no prior-study list.
  - OHIF's own onboarding tour appears on a fresh browser profile; "Skip all" dismisses it.
  - At 390 px OHIF's toolbar is crowded (the logo overlaps the tools). This is an OHIF layout limit; landscape is recommended, and the UI says so.
  - Touch gestures were not tested; the interaction checks used mouse input.
  - Rendering uses software WebGL in headless Chrome; no real GPU was measured.
- **Phase 5 edge-case evidence:**
  - `docs/evidence/phase5/verify-phase5-*.json` was produced with the temporary harness, which has since been retired.
  - The same behaviours are now covered by `ChangePollerTest` (16) and `ApiIntegrationTest` (15) on PostgreSQL, and by the real-stack E2E.
- **Reconciliation link through the browser:**
  - Covered by the API integration test and visible in the UI.
  - It is not part of the UI E2E script.
  - The 3 queued items in the demo database are leftovers from mismatch runs.
- **Demo database contents:** the demo DB holds data from the E2E runs (orders ORD-5001…5009). To reset it, stop the stack and delete `D:\ImageFlowData`; it is recreated on the next start.
- **Scope:** single-machine, localhost-only; no TLS, because nothing is exposed beyond 127.0.0.1. No FHIR (Release B). No backup tooling yet.
- **Git:** the folder is not a Git repository and nothing was pushed. `.gitignore` excludes `.env`, DICOM, `tools/`, `runs/`, build output and data.

## K. How to run

```powershell
# one-time: copy .env.example to .env and set every CHANGE_ME value (never commit .env)
scripts\check-env.ps1                 # environment check (exit 0 = OK)
scripts\start-imageflow.ps1 -Rebuild  # PostgreSQL :5433 → Orthanc :4242/:8042 → build → backend + UI on http://127.0.0.1:8080
scripts\demo.ps1 -Modality CT,MR,DX   # real end-to-end workflow; evidence in docs\evidence\phase6-8
scripts\run-tests.ps1                 # all test suites
scripts\stop-imageflow.ps1            # stops ImageFlow's own services only
```

**Demo logins:** `admin`, `tech`, `rad`, `refdoc`, `refdoc2`. The password is `IMAGEFLOW_DEMO_PASSWORD` in your `.env`.

**Sending a study by hand:**
1. Open **Orders** and download the job file for a scheduled order.
2. Run `simulator\.venv\Scripts\python -m imageflow_sim prepare --source sample-data\synthetic\SYN-CT-01 --job <file>`.
3. Run `send --run <run dir>`, with `IMAGEFLOW_API_URL` and `IMAGEFLOW_API_KEY` set.

**Browser checks** (Chrome path; the password is read from `.env`):
`node scripts\cdp\ui-e2e.mjs <chrome.exe> <profileDir> docs\evidence\phase6-8`. Use the same arguments for `ui-responsive-check.mjs`. `viewer-interaction.mjs` also needs a study id.

## L. Evidence index

| Path | Content |
|---|---|
| `docs/evidence/phase5/` | Demo runs and edge-case verification (CT, MR, DX), storage-limit test |
| `docs/evidence/phase6-8/e2e-*.json` | API E2E (CT, MR, DX); `-FAILED` files are kept from the first attempts |
| `docs/evidence/phase6-8/ui-e2e-*.json` | Browser-driven UI E2E (15 steps) |
| `docs/evidence/phase6-8/responsive-*.json` | Responsive matrices. The latest has 400 checks and 0 failures; earlier files show the defects before they were fixed. |
| `docs/evidence/phase6-8/ohif-render-final.json` | OHIF render, request and heap figures |
| `docs/evidence/phase6-8/viewer-interaction-1440x900.json` | Scroll, W/L and zoom |
| `docs/evidence/phase6-8/screenshots/` | 41 screenshots |

## M. Next steps (not started)

1. The owner reviews this report and the running demo.
2. Supply the full PM review (PMF-00) and remap its findings.
3. Decide on Release B (FHIR R4 read-only) only after Release A is accepted.

Work stops here, as instructed.
