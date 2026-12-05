# ImageFlow

**A working imaging-workflow and interoperability platform: simulated modality → DICOM PACS → deterministic patient
matching → OHIF viewing → radiology report → HL7 FHIR R4.** Built to run on an ordinary 8 GB Windows laptop.

> ⚠️ **Non-clinical demonstration.** ImageFlow is a portfolio project, not a medical device. It is not for diagnosis or
> patient care and makes no claim of regulatory compliance. All patients, orders, images and reports are fictional or
> synthetic. Never load real patient data.

![Desktop dashboard](docs/screenshots/01-dashboard-desktop.png)

## The problem it addresses

In a hospital, an image only becomes useful when it is attached to the **right patient and the right order**, is
**complete**, and reaches the **right people**. Mismatched identifiers, partly received studies and over-broad image
access are everyday integration problems. ImageFlow demonstrates a deliberately strict approach to each:

- **Identity is never guessed.** Studies are matched to patients by exact identifier + issuer, and to orders by
  accession number. Names are never used for matching. Anything that does not match exactly goes to a reconciliation
  queue and stays hidden from clinical users until a technician resolves it (an audited action).
- **Completeness is proven, not assumed.** The modality simulator registers the expected SOP Instance UIDs before
  sending. A study counts as complete only when every expected instance is verified in the PACS.
- **Images are only reachable through an authorizing gateway.** The browser never talks to the PACS directly. Every
  DICOMweb request is checked at study, series and instance level.

## Main features

| | |
|---|---|
| **Modality simulator** (Python) | Generates synthetic CT, MR and DX phantoms; sends them by real DICOM C-STORE with retries; registers a transmission manifest |
| **PACS** | Orthanc 1.13.1 with DICOMweb. Runs locally, bound to loopback, with authentication on |
| **Ingestion** | Change-log poller with a transactional checkpoint; idempotent; detects duplicates, UID collisions and conflicts; survives restarts |
| **Patients & orders** | Fictional patient registry (identifier + issuer); orders with generated order and accession numbers |
| **Reconciliation** | Exact-ID candidates, server-validated link or reject with a mandatory reason, full audit trail |
| **Viewer** | OHIF v3 (via Orthanc's OHIF plugin) embedded in the app; all traffic goes through ImageFlow's DICOMweb gateway; works on phones (layout adapted) |
| **Reporting** | Draft → final; finalization blocked unless the study is matched and verified; final reports are immutable (API and database trigger) |
| **FHIR R4** | Read-only `Patient`, `ImagingStudy` and `DiagnosticReport` at `/fhir`, with searchset Bundles, paging, OperationOutcome errors and a CapabilityStatement. Every resource is validated with the official HAPI FHIR validator in tests |
| **Roles** | Administrator, technician, radiologist, referring doctor. Authorization is enforced server-side, including object-level checks |
| **UI** | React + TypeScript, responsive from 320 px to 2560 px, keyboard accessible, with a role-specific dashboard and an Interoperability page |

| Radiology worklist | OHIF CT via the gateway | Reconciliation |
|---|---|---|
| ![Worklist](docs/screenshots/05-worklist.png) | ![CT](docs/screenshots/06-viewer-ct.png) | ![Reconciliation](docs/screenshots/09-reconciliation.png) |
| **MR viewer** | **X-ray (DX) viewer** | **Final report** |
| ![MR](docs/screenshots/07-viewer-mr.png) | ![DX](docs/screenshots/08-viewer-dx.png) | ![Report](docs/screenshots/10-report-final.png) |
| **FHIR ImagingStudy** | **Patients** | **Mobile dashboard** |
| ![FHIR](docs/screenshots/11-fhir-imagingstudy.png) | ![Patients](docs/screenshots/03-patients.png) | ![Mobile](docs/screenshots/02-dashboard-mobile.png) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app] --- V[OHIF viewer iframe]
  end
  SIM[Modality simulator<br/>Python · pynetdicom] -- "DICOM C-STORE :4242" --> ORT[(Orthanc PACS<br/>DICOMweb · 127.0.0.1:8042)]
  SIM -- "manifest API (API key)" --> BE
  UI -- "session cookie + CSRF" --> BE[ImageFlow backend<br/>Spring Boot · 127.0.0.1:8080]
  V -- "/dicom-web (authorized)" --> BE
  BE -- "REST + DICOMweb (server credentials)" --> ORT
  BE --- DB[(PostgreSQL 16<br/>127.0.0.1:5433)]
  EXT[FHIR client] -- "/fhir (session)" --> BE
```

The backend is a modular monolith. Its modules are auth and roles, patients, orders, ingestion (Orthanc change
poller), identity matching, completeness, reconciliation, reports, audit, the DICOMweb/OHIF gateway and the FHIR API.
Orthanc stays authoritative for DICOM objects; ImageFlow stores references, workflow state and reports.

### DICOM workflow

```mermaid
sequenceDiagram
  participant T as Technician
  participant S as Simulator
  participant O as Orthanc
  participant B as ImageFlow
  participant R as Radiologist
  T->>B: register patient, create order (order + accession generated)
  T->>S: job file for the order
  S->>B: announce expected SOP Instance UIDs (manifest)
  S->>O: C-STORE every instance
  B->>O: poll /changes, read instance tags
  B->>B: match ID + issuer + accession; verify every expected UID is in the PACS
  B-->>R: study appears on the worklist only when matched AND verified complete
  R->>B: open OHIF (gateway checks every request), write and finalize report
  B-->>B: FHIR Patient / ImagingStudy / DiagnosticReport available to authorized users
```

## FHIR integration

Base URL: `http://127.0.0.1:8080/fhir`. It uses the same session and access rules as the app, and returns JSON only.

| Resource | Interactions | Search parameters | Notes |
|---|---|---|---|
| `Patient` | read, search | `_id`, `identifier` (`urn:imageflow:patient-id:<issuer>\|<value>`), `family`, `name` | Identifier system encodes the issuer; nothing is invented (no address or telecom) |
| `ImagingStudy` | read, search | `_id`, `patient`, `subject`, `identifier` (`urn:dicom:uid\|urn:oid:<UID>` or accession) | Only matched, verified-complete studies; series and instances with SOP Class; no PACS URLs |
| `DiagnosticReport` | read, search | `_id`, `patient`, `subject`, `status` | Final reports only; LOINC 18748-4; references a resolvable Patient and ImagingStudy |

Paging uses `_count` (1–100) and `_offset`. Unknown or repeated parameters return a 400 OperationOutcome. Resources a
user may not see return 404, the same as a missing resource. See [docs/API.md](docs/API.md) and the
[Postman collection](docs/api/ImageFlow-FHIR.postman_collection.json).

```http
GET /fhir/ImagingStudy?patient=Patient/{id}
GET /fhir/DiagnosticReport?patient={id}&status=final
GET /fhir/Patient?identifier=urn:imageflow:patient-id:IMAGEFLOW-DEMO|NH10001
```

## Technology

Java 21 · Spring Boot 3.5 · Spring Security · PostgreSQL 16 · Flyway · HAPI FHIR 8.12 (R4) · Orthanc 1.13 + DICOMweb ·
OHIF v3 · Python 3.11+ · pydicom 3 · pynetdicom 3 · React 18 · TypeScript 5 · React Router 7 · Tailwind CSS · Vite · Vitest.
No Docker is required; everything runs as user-level processes.

## Installation (Windows 10/11, no admin rights)

**Prerequisites:**
- Git
- JDK 21
- Node.js 20+
- Python 3.11+
- Apache Maven 3.9, unzipped into `tools\apache-maven-3.9.x\`

**External binaries.** These are not part of this repository because of their licences; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

```powershell
scripts\setup-postgres.ps1                                   # PostgreSQL 16 binaries from Maven Central (SHA-1 verified)
scripts\setup-orthanc.ps1 -Installer C:\path\OrthancInstaller-Win64.exe   # official installer, extracted with innoextract
```

The Orthanc installer and innoextract are downloaded manually; the script header has the links. As an alternative to
`setup-orthanc.ps1`, install Orthanc normally and point `ORTHANC_EXE` and `ORTHANC_PLUGINS` in `.env` at it.

**Simulator environment:**

```powershell
python -m venv simulator\.venv
simulator\.venv\Scripts\python -m pip install -e "simulator[test]"
```

## Configuration

`scripts\init-demo.ps1` creates `.env` from [.env.example](.env.example) with fresh random secrets. You can also copy the
file and fill it in yourself. `.env` is git-ignored.

| Key | Purpose |
|---|---|
| `ORTHANC_USER`, `ORTHANC_PASSWORD` | Credentials the backend uses for Orthanc (loopback only) |
| `POSTGRES_OWNER_PASSWORD`, `IMAGEFLOW_DB_PASSWORD` | ImageFlow's own PostgreSQL: owner role (migrations) and app role (runtime, no UPDATE/DELETE on the audit tables) |
| `IMAGEFLOW_SIMULATOR_API_KEY` | API key for the simulator's manifest API |
| `IMAGEFLOW_DEMO_PASSWORD` | Password of the demo accounts `admin`, `tech`, `rad`, `refdoc`, `refdoc2` |
| `IMAGEFLOW_DATA` (optional) | Data folder for the Orthanc storage and the PostgreSQL cluster (default `%LOCALAPPDATA%\ImageFlow\data`) |

## Startup and demonstration

```powershell
scripts\init-demo.ps1            # first run: .env, checks, build, start, fictional demo data
scripts\start-imageflow.ps1      # later runs (add -Rebuild after code changes) → http://127.0.0.1:8080
scripts\health.ps1               # PostgreSQL, Orthanc, backend, memory
scripts\send-study.ps1 ORD-5004  # send the scheduled CT order live (real C-STORE); add -MissingIssuer for a mismatch
scripts\demo.ps1 -Modality CT,MR,DX   # scripted end-to-end run incl. FHIR and a mismatched study
scripts\stop-imageflow.ps1
scripts\reset-demo.ps1 -Yes      # explicit reset: deletes ONLY ImageFlow's marked data folder, then re-seeds
```

**Suggested walkthrough:**
1. Sign in as `tech`. Open **Orders**, send `ORD-5004` with `send-study.ps1`, and watch the study appear and become
   verified.
2. Open **Reconciliation** and link the study that arrived without an issuer.
3. Sign in as `rad`. Open the worklist and the viewer, then write and finalize a report.
4. Sign in as `refdoc`. Read the report and open its **FHIR** view.
5. Sign in as `refdoc2`. The same records return "Not found".

## Tests

```powershell
scripts\run-tests.ps1          # simulator (pytest), backend (JUnit + embedded PostgreSQL), frontend (Vitest + build)
scripts\run-live-checks.ps1    # needs the running stack: API + browser end-to-end, responsive matrix, Firefox,
                               # OHIF render, mouse and emulated-touch viewer checks, runtime security smoke test
```

The backend suites cover identity rules, ingestion edge cases (duplicates, collisions, restart), the API, every FHIR
resource (validated with the HAPI FHIR R4 validator) and security regressions (role matrix, object-level access, session
fixation and revocation, gateway parameter smuggling, injection, request limits, headers). Results are in
[docs/PHASE_9_TO_12_FINAL_REPORT.md](docs/PHASE_9_TO_12_FINAL_REPORT.md). CI (`.github/workflows/ci.yml`) runs the
suites that need no PACS.

## Security architecture (summary)

- **Network:** everything binds to 127.0.0.1. The exception is the DICOM port, which uses an AET and host allow-list.
- **Sessions:** same-origin session cookie (HttpOnly, SameSite=Strict) with CSRF protection.
- **Accounts:** bcrypt password hashes, per-account lockout and per-client rate limiting. Disabling a user or changing
  their role ends their session immediately.
- **Authorization:** deny-by-default. Object-level checks are shared by the UI API, the DICOMweb gateway and FHIR; hidden
  objects return 404.
- **Gateway:** allow-listed read-only DICOMweb paths, single-valued parameters, and no generic proxying. PACS URLs and
  credentials never reach the browser.
- **Response headers:** CSP, frame and referrer policies, Permissions-Policy, no CORS.
- **Request limits:** 2 MB body limit.
- **Audit:** append-only audit log enforced by database grants.

This is a demonstration, not a production-hardened or certified system. The known limitations are listed below.

## Hardware

Measured on an i3-12100 with 7.7 GB of RAM, idle after seeding (private memory):

| Component | Memory |
|---|---|
| Backend JVM (`-Xmx256m`) | ≈ 285 MB |
| Orthanc | ≈ 95 MB |
| PostgreSQL | ≈ 50 MB |
| OHIF viewer in the browser | ≈ 30 MB JS heap per study |

Demo data uses under 100 MB of disk.

## Known limitations

- **Not for clinical use.** There is no TLS (localhost only), no backup tooling and no high availability.
- **Prior studies:** the OHIF prior-studies list is intentionally unavailable, because the gateway allows
  single-study queries only.
- **Touch input** was verified with Chrome's touch emulation only, not on physical phones or tablets. Safari/WebKit was
  not tested.
- **Spring Framework 6.2** has three advisories that are fixed only in 7.x: XSS via `EscapedErrors`, SSE fragment
  rendering, and `XsltView`. ImageFlow uses none of those features. Upgrading to Spring Boot 4 is the remedy.
- **Orthanc setup:** `setup-orthanc.ps1` follows the verified manual procedure but has not been re-executed from a clean
  machine.

## Licence

ImageFlow's original code is under the [MIT licence](LICENSE). Orthanc (GPL-3.0), its plugins (AGPL-3.0), OHIF (MIT),
PostgreSQL and all libraries keep their own licences; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
HL7® and FHIR® are registered trademarks of Health Level Seven International. DICOM® is a registered trademark of NEMA.

---

Project history and phase reports: [Phase 1](docs/management/PHASE_1_FINAL_REPORT.md) ·
[Phase 2](docs/management/PHASE_2_FINAL_REPORT.md) · [Phases 3–8](docs/PHASE_3_TO_8_FINAL_REPORT.md) ·
[Phases 9–12](docs/PHASE_9_TO_12_FINAL_REPORT.md) · [Changelog](CHANGELOG.md) · [Release notes](docs/RELEASE_NOTES_v1.0.0-rc1.md)
