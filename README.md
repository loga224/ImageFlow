<div align="center">

# ImageFlow

**Healthcare imaging and interoperability platform: a virtual modality, a DICOM PACS, deterministic patient
matching, a secured OHIF viewer, radiology reporting and an HL7 FHIR R4 API, running on an ordinary 8 GB laptop.**

![Version](https://img.shields.io/badge/version-1.0.0-0f766e)
![Licence](https://img.shields.io/badge/licence-MIT-blue)
![Java](https://img.shields.io/badge/Java-21-orange)
![Spring Boot](https://img.shields.io/badge/Spring%20Boot-3.5-6db33f)
![React](https://img.shields.io/badge/React-18%20%2B%20TypeScript-61dafb)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776ab)
![DICOM](https://img.shields.io/badge/DICOM-C--STORE%20%7C%20DICOMweb-555)
![FHIR](https://img.shields.io/badge/HL7%20FHIR-R4%20read--only-e44d26)
[![CI](https://github.com/loga224/ImageFlow/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/loga224/ImageFlow/actions/workflows/ci.yml)

</div>

> [!WARNING]
> **ImageFlow is a non-clinical healthcare interoperability portfolio project using synthetic data. It is not intended
> for clinical diagnosis, patient treatment or production healthcare deployment.** It is not a medical device and claims
> no regulatory compliance or certification. Every patient, order, image and report in it is fictional or synthetic.

![ImageFlow dashboard](docs/screenshots/01-dashboard-desktop.png)

## Contents

[Objectives](#objectives) · [Features](#key-features) · [Architecture](#architecture) · [Security](#security-architecture) ·
[Screenshots](#screenshots) · [Installation](#installation) · [Demo](#demonstration-workflow) · [FHIR API](#fhir-r4-api) ·
[Testing](#testing-and-verified-results) · [Performance](#performance-8-gb-laptop) · [Limitations](#known-limitations) ·
[Licence](#licence) · [Author](#author)

## Objectives

In a hospital, an image is only useful when it is attached to the **right patient and the right order**, is
**complete**, and reaches **only the right people**. ImageFlow implements that chain end to end with real standards and
real software (Orthanc, OHIF, DICOM, FHIR), and makes each safeguard visible and testable:

- **Identity is never guessed.** Studies match patients by exact identifier plus issuer, and orders by accession number;
  names are never used. Anything that is not an exact match goes to a reconciliation queue and stays hidden from
  clinical users until a technician resolves it. That resolution is audited.
- **Completeness is proven, not assumed.** The modality registers the expected SOP Instance UIDs before sending. A study
  counts as complete only when every expected instance is verified in the PACS.
- **Images are reachable only through an authorizing gateway.** The browser never talks to the PACS. Every DICOMweb
  request is checked at study, series and instance level.
- **Interoperability without leaks.** The FHIR API exposes only verified studies and final reports, under the same access
  rules as the application.

## Key features

| Area | What it does |
|---|---|
| **Virtual modality** (Python, pydicom, pynetdicom) | Generates synthetic CT (64 slices), MR (20) and DX (1) phantoms; C-ECHO; real C-STORE with retries; prepares fictional studies from an order's job file; announces a transmission manifest |
| **PACS** | Orthanc 1.13.1 with the DICOMweb plugin, bound to loopback, authentication on, storage limit with Reject mode |
| **Ingestion** | Polls Orthanc's change log from a transactional checkpoint. Idempotent (replays and duplicates are harmless), detects SOP/Study UID collisions and intra-study inconsistencies, recovers after crashes |
| **Patients and orders** | Fictional registry (identifier + issuer); orders with generated order and accession numbers; cancellation |
| **Reconciliation** | Queue of unmatched or conflicting studies; exact-ID candidates; server-validated **link** or **reject** with a mandatory reason; full audit trail |
| **Secure viewer** | OHIF v3 (Orthanc's OHIF plugin) inside the app; all pixel and metadata traffic passes through ImageFlow's authorizing DICOMweb gateway; phone layout adapted |
| **Reporting** | Draft → final with optimistic locking; finalization only for matched, verified studies; final reports immutable in both the API and the database |
| **HL7 FHIR R4** | Read-only `Patient`, `ImagingStudy` and `DiagnosticReport`; search; paging; OperationOutcome errors; CapabilityStatement; validated with the official HAPI FHIR R4 validator |
| **Access control** | Administrator, technician, radiologist and referring doctor; server-side, object-level checks; hidden objects return 404 |
| **Audit** | Append-only audit log (sign-ins, access decisions, viewer launches, FHIR reads, reconciliation, reports) |
| **Web app** | React + TypeScript, responsive from 320 to 2560 px, keyboard accessible, role-specific dashboards, FHIR JSON viewer with copy |

**Technology stack:**
- **Backend:** Java 21, Spring Boot 3.5, Spring Security, PostgreSQL 16, Flyway, HAPI FHIR 8.12 (R4)
- **Imaging:** Orthanc 1.13 + DICOMweb, OHIF v3
- **Simulator:** Python 3.11+, pydicom 3, pynetdicom 3
- **Frontend:** React 18, TypeScript 5, React Router 7, Tailwind CSS, Vite, Vitest

No Docker is required; everything runs as user-level processes on Windows.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app] --- V[OHIF viewer]
  end
  SIM[Virtual modality<br/>Python · pynetdicom] -- "DICOM C-STORE :4242" --> ORT[(Orthanc PACS<br/>DICOMweb · 127.0.0.1:8042)]
  SIM -- "transmission manifest (API key)" --> BE
  UI -- "session cookie + CSRF" --> BE[ImageFlow backend<br/>Spring Boot · 127.0.0.1:8080]
  V -- "/dicom-web (authorized)" --> BE
  EXT[FHIR client] -- "/fhir (session)" --> BE
  BE -- "change log, metadata, DICOMweb<br/>(server-side credentials)" --> ORT
  BE --- DB[(PostgreSQL 16<br/>127.0.0.1:5433)]
```

The backend is a modular monolith with these modules:
- authentication and roles
- patients and orders
- ingestion (change poller and completeness)
- identity matching and reconciliation
- reports
- audit
- DICOMweb/OHIF gateway
- FHIR

Orthanc stays authoritative for DICOM objects; ImageFlow holds references, workflow state and reports.

### DICOM workflow

```mermaid
sequenceDiagram
  participant T as Technician
  participant S as Virtual modality
  participant O as Orthanc
  participant B as ImageFlow
  participant R as Radiologist
  T->>B: register patient, create order (order + accession generated)
  T->>S: job file for the order
  S->>B: announce expected SOP Instance UIDs (manifest)
  S->>O: C-STORE every instance
  B->>O: read change log + instance tags (checkpointed)
  B->>B: match ID + issuer + accession · verify every expected UID is in the PACS
  B-->>R: study appears on the worklist only when matched AND verified complete
  R->>B: view in OHIF (gateway checks each request) · write and finalize the report
```

### PACS integration and secure viewer

```mermaid
flowchart LR
  B[Browser · OHIF] -- "GET /dicom-web/studies/{uid}/series/{uid}/instances/{uid}/frames/1" --> G{ImageFlow gateway}
  G -- "1 session valid?" --> G
  G -- "2 study visible to this user?<br/>3 series and instance belong to it?<br/>4 allow-listed read-only path, single-valued params?" --> G
  G -- "allowed: forward with server credentials, stream response,<br/>rewrite internal URLs" --> O[(Orthanc DICOMweb)]
  G -- "denied: 404 + audit" --> B
```

### Patient reconciliation

```mermaid
flowchart TD
  A[Study received] --> M{Exact match?<br/>ID + issuer + accession → order of same patient & modality}
  M -- yes --> C{All expected instances verified?}
  C -- yes --> W[Available: worklist, viewer, FHIR]
  C -- no --> RCV[Receiving / incomplete, hidden from clinicians]
  M -- "no: missing issuer, unknown patient,<br/>accession conflict, UID collision" --> Q[Reconciliation queue, hidden]
  Q --> L[Technician links: server re-checks rules, reason required, audited]
  Q --> RJ[Technician rejects: reason required, audited]
  L --> C
```

## Security architecture

- **Network:** backend, Orthanc HTTP and PostgreSQL bind to 127.0.0.1. The DICOM port allows only listed modality AE
  titles and hosts.
- **Sessions:**
  - same-origin session cookie (`HttpOnly`, `SameSite=Strict`) with CSRF tokens;
  - session ID changes at login;
  - logout invalidates the session server-side;
  - disabling an account or changing its role ends its session immediately.
- **Accounts:**
  - bcrypt password hashes;
  - lockout after 5 failures;
  - per-client rate limiting;
  - one generic failure message, so account existence and lock state are not revealed.
- **Authorization:**
  - deny-by-default;
  - one object-level policy shared by the REST API, the DICOMweb gateway and FHIR;
  - visibility applied in SQL, so totals and paging leak nothing;
  - hidden objects return 404.
- **Gateway:**
  - allow-listed read-only paths only, never a generic proxy;
  - study, series and instance membership checked on every request;
  - repeated parameters rejected;
  - PACS URLs and credentials never reach the browser.
- **Hardening:**
  - CSP, frame and referrer policies, Permissions-Policy; no CORS;
  - 2 MB request limit;
  - parameterized SQL;
  - escaped FHIR narratives;
  - errors carry no internals.
- **Integrity:**
  - append-only audit log enforced by database grants;
  - final reports immutable (trigger);
  - one matched study per order (unique index).

Security regression tests cover each of these. A dependency review (npm audit, pip-audit, OSV.dev) is documented in
[docs/PHASE_13_FINAL_REPORT.md](docs/PHASE_13_FINAL_REPORT.md), including three non-reachable Spring Framework advisories
with automated guard tests. This is a demonstration, not a production-hardened system.

## Screenshots

All screenshots are from the running application with synthetic data.

| Radiology worklist | CT in OHIF (via the gateway) | Reconciliation |
|---|---|---|
| ![Worklist](docs/screenshots/05-worklist.png) | ![CT](docs/screenshots/06-viewer-ct.png) | ![Reconciliation](docs/screenshots/09-reconciliation.png) |
| **MRI viewer** | **X-ray (DX) viewer** | **Final radiology report** |
| ![MR](docs/screenshots/07-viewer-mr.png) | ![DX](docs/screenshots/08-viewer-dx.png) | ![Report](docs/screenshots/10-report-final.png) |
| **FHIR Interoperability page** | **FHIR ImagingStudy JSON** | **Patient directory** |
| ![Interoperability](docs/screenshots/13-fhir-interoperability.png) | ![FHIR](docs/screenshots/11-fhir-imagingstudy.png) | ![Patients](docs/screenshots/03-patients.png) |
| **Imaging orders** | **Tablet (820 px)** | **Mobile dashboard (390 px)** |
| ![Orders](docs/screenshots/04-orders.png) | ![Tablet](docs/screenshots/12-worklist-tablet.png) | ![Mobile](docs/screenshots/02-dashboard-mobile.png) |

## Installation

**Requirements** (Windows 10/11; no administrator rights needed):

| Component | Version | Notes |
|---|---|---|
| JDK | 21 | e.g. Eclipse Temurin |
| Apache Maven | 3.9.x | unzip into `tools\apache-maven-3.9.x\` |
| Node.js | 20+ (tested 24) | frontend build and tests |
| Python | 3.11+ (tested 3.14) | simulator |
| PostgreSQL | 16 | portable binaries installed by `scripts\setup-postgres.ps1` |
| Orthanc | 1.13.1 + DICOMweb 1.24 + OHIF plugin 1.8 | from the official Windows installer; see below |
| Git, Chrome or Edge | any recent | Chrome is used by the browser checks |

```powershell
git clone https://github.com/loga224/ImageFlow.git
cd ImageFlow
scripts\setup-postgres.ps1        # PostgreSQL 16 binaries from Maven Central (SHA-1 verified) → tools\postgres
scripts\setup-orthanc.ps1 -Installer C:\Downloads\OrthancInstaller-Win64-<version>.exe
python -m venv simulator\.venv
simulator\.venv\Scripts\python -m pip install -e "simulator[test]"
```

**Orthanc:**
1. Download the official Windows 64-bit installer from
   [orthanc.uclouvain.be](https://orthanc.uclouvain.be/downloads/windows-64/installers/index.html), plus
   [innoextract](https://constexpr.org/innoextract/) into `tools\innoextract\`.
2. `setup-orthanc.ps1` extracts Orthanc and its DICOMweb and OHIF plugins into `tools\orthanc` without running the
   installer or creating a Windows service.
3. Alternatively, install Orthanc normally and set `ORTHANC_EXE` / `ORTHANC_PLUGINS` in `.env`.

Orthanc and PostgreSQL are not redistributed in this repository; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

### Environment configuration

`scripts\init-demo.ps1` creates `.env` from [.env.example](.env.example) with fresh random secrets. `.env` is
git-ignored.

| Key | Purpose |
|---|---|
| `ORTHANC_USER`, `ORTHANC_PASSWORD` | Credentials the backend uses for Orthanc (loopback only) |
| `POSTGRES_OWNER_PASSWORD`, `IMAGEFLOW_DB_PASSWORD` | ImageFlow's own PostgreSQL: owner role for migrations; app role at runtime, with no UPDATE/DELETE on audit tables |
| `IMAGEFLOW_SIMULATOR_API_KEY` | API key for the simulator's manifest API |
| `IMAGEFLOW_DEMO_PASSWORD` | Password of the demo accounts `admin`, `tech`, `rad`, `refdoc`, `refdoc2` |
| `IMAGEFLOW_DATA` (optional) | Data folder for Orthanc storage and the PostgreSQL cluster (default `%LOCALAPPDATA%\ImageFlow\data`) |
| `IMAGEFLOW_COOKIE_SECURE` (optional) | Set to `true` when served over HTTPS |

### Start, use, stop

```powershell
scripts\init-demo.ps1             # first run: .env, prerequisite check, build, start, fictional demo data
scripts\start-imageflow.ps1       # later runs (add -Rebuild after code changes) → http://127.0.0.1:8080
scripts\health.ps1                # PostgreSQL, Orthanc, backend, memory
scripts\send-study.ps1 ORD-5004   # send a synthetic study for an order by real C-STORE (-MissingIssuer → mismatch)
scripts\stop-imageflow.ps1        # stops only ImageFlow's own processes (verified by executable, never by PID alone)
scripts\reset-demo.ps1 -Yes       # explicit reset: deletes only ImageFlow's marked data folder, then re-seeds
```

## Demonstration workflow

Sign in at `http://127.0.0.1:8080`. The password for all demo accounts is `IMAGEFLOW_DEMO_PASSWORD` in your `.env`.

1. **`tech`** (technician): open *Orders* and run `scripts\send-study.ps1 ORD-5004`. The CT study appears, is matched
   and becomes *Verified complete* (64/64).
2. **`tech`**: in *Reconciliation*, open `ACC-5005`, which arrived without an issuer. Pick the order, give a reason and
   **link** it.
3. **`rad`** (radiologist): open the worklist, view the CT, MR and DX studies in OHIF, then write and **finalize** a
   report.
4. **`refdoc`** (referring doctor): read the final report and press **FHIR** to see the `DiagnosticReport`, or use
   *Interoperability*.
5. **`refdoc2`** (another doctor): the same study, report and FHIR records answer "Not found".

For a scripted run, `scripts\demo.ps1 -Modality CT,MR,DX` runs the whole workflow, including FHIR and a mismatched study.

## FHIR R4 API

Base URL: `http://127.0.0.1:8080/fhir`. It uses the same session and access rules as the app, returns JSON only and is
read-only.

| Resource | Search parameters | Content |
|---|---|---|
| `Patient` | `_id`, `identifier` (`urn:imageflow:patient-id:<issuer>\|<value>`), `family`, `name` | Identifier with issuer semantics, name, gender, birth date. Nothing invented |
| `ImagingStudy` | `_id`, `patient`, `subject` (`Patient/<id>`), `identifier` (`urn:dicom:uid\|urn:oid:<uid>` or accession) | Verified, matched studies only; Study/Series/SOP Instance UIDs, SOP classes, modality, counts; no PACS URLs |
| `DiagnosticReport` | `_id`, `patient`, `subject`, `status` | Final reports only; LOINC 18748-4; resolvable Patient and ImagingStudy references |

```http
GET /fhir/metadata
GET /fhir/Patient?identifier=urn:imageflow:patient-id:IMAGEFLOW-DEMO|NH10001
GET /fhir/ImagingStudy?patient=Patient/{id}&_count=10
GET /fhir/DiagnosticReport?patient={id}&status=final
```

**Behaviour:**
- searchset Bundles with `total` and self/next/previous links;
- `_count` (1–100) and `_offset` paging;
- unknown or repeated parameters return a 400 OperationOutcome;
- resources the caller may not see return 404.

See [docs/API.md](docs/API.md) and the [Postman collection](docs/api/ImageFlow-FHIR.postman_collection.json). This is not
a complete FHIR server and makes no conformance or certification claim.

## Testing and verified results

```powershell
scripts\run-tests.ps1        # simulator (pytest), backend (JUnit + embedded PostgreSQL), frontend (Vitest + type-checked build)
scripts\run-live-checks.ps1  # needs the running stack: real-Orthanc E2E, browsers, viewer, security, restart recovery
```

Results of the final verification on 2026-12-07 (Windows 11, i3-12100, 7.7 GB RAM):

| Check | Result |
|---|---|
| Automated tests | **188 passed, 0 failed**: simulator 79 (incl. 6 against real Orthanc), backend 94 (API, FHIR validation, security regression, advisory guards, ingestion, matching), frontend 15 |
| Real-stack end-to-end (API) | **CT 19/19, MR 18/18, DX 18/18 steps**: register → order → manifest → real C-STORE → detection → identity and SOP-level verification → worklist → gateway QIDO/WADO incl. pixel frame → report → referring doctor → FHIR Patient/ImagingStudy/DiagnosticReport → unauthorized doctor denied; plus a mismatched study entering reconciliation |
| Browser end-to-end (real UI) | **22/22 steps** in Chrome on the release build; also 22/22 in Edge (Chromium) on the preceding build the same day: forms, OHIF rendering, report finalization, FHIR view and copy, reconciliation **link and reject through the UI** |
| Responsive, keyboard, zoom | **528 page checks, 0 failures** across 22 viewports (320–2560 px portrait, 7 landscape sizes, 200 % zoom) for all roles; keyboard checks pass |
| Firefox (Gecko 162) | **75 checks, 0 failures**; OHIF renders |
| OHIF viewer | CT, MR and DX render through the gateway with **0 direct PACS requests**; scroll, window/level and zoom verified with mouse and **emulated** touch |
| Security (runtime) | **32/32 checks**: cookies, CSRF, headers, CORS, 11 gateway traversal/proxy-abuse paths, parameter smuggling, loopback binding, request limits, no secrets or patient names in logs |
| Restart recovery | Backend crash → a CT study sent **while the backend was down** is ingested exactly once after restart; all data persists across a full stack restart |
| FHIR R4 validation | Every resource type, Bundle, CapabilityStatement and OperationOutcome passes the **HAPI FHIR R4 validator** (0 errors); a negative control proves the validator rejects invalid content |

[GitHub Actions](.github/workflows/ci.yml) runs the suites that need no PACS (simulator unit and local-SCP tests,
backend including embedded PostgreSQL, frontend). Real-Orthanc and browser checks run locally with
`run-live-checks.ps1`.

## Performance (8 GB laptop)

Measured during the final verification run (memory sampled every 2 s for 8 minutes; private memory):

| Metric | Measured |
|---|---|
| Backend JVM (`-Xmx256m`, SerialGC) | ≈ 285 MB average, 293 MB peak |
| Orthanc | ≈ 94 MB average, 123 MB peak |
| PostgreSQL (all processes) | ≈ 59 MB average, 74 MB peak |
| OHIF in the browser | 26–31 MB JS heap per study |
| Free system RAM during the run | 324 MB minimum, 783 MB average of 7.7 GB. IDEs and browsers use the rest; the stack itself needs under 0.5 GB |
| DICOM transmission (manifest + C-STORE) | CT 64 instances 1.0 s · MR 20 in 0.5 s · DX 1 in 0.4 s |
| Study detection → matched and verified | 4–6 s (5 s poll interval) |
| OHIF load → first rendered image | CT 2.1 s · MR 2.1 s · DX 2.2 s |
| FHIR response time | 7–30 ms per read or search (including audit) |

8 GB is enough for the stack. Running the full browser test suite alongside IDEs leaves little headroom, so close
unused applications during demonstrations.

## Known limitations

- **Non-clinical scope.** Localhost only; no TLS, backup tooling or high availability; not production-hardened.
- **Device testing:** touch was verified with **Chrome touch emulation only**. No physical phones or tablets were
  tested, and Safari/WebKit was not tested.
- **OHIF prior studies:** unavailable by design, because the gateway allows single-study queries only.
- **Spring Framework 6.2:** three advisories have open-source fixes only in 7.x. ImageFlow uses none of the affected
  features, and guard tests enforce this. Remedy: Spring Boot 4 (see the Phase 13 report).
- **Orthanc setup script:** `setup-orthanc.ps1` has not been verified on a clean machine, because the installer is not
  available in the development environment.
- **Independent review:** no independent external review of the project has taken place yet (PMF-00).

## Licence

ImageFlow's original source code is released under the [MIT licence](LICENSE), © 2026 Loganathan R.
Third-party software keeps its own licence: Orthanc (GPL-3.0) and its plugins (AGPL-3.0), OHIF (MIT), HAPI FHIR,
Spring (Apache-2.0), PostgreSQL and the Python and npm dependencies. None of the external binaries are redistributed here;
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). HL7® and FHIR® are registered trademarks of Health Level Seven
International; DICOM® is a registered trademark of NEMA.

## Author

**Loganathan R.** · GitHub [@loga224](https://github.com/loga224)

Project documentation:
- [Changelog](CHANGELOG.md) and [release notes](docs/RELEASE_NOTES_v1.0.0.md)
- [API reference](docs/API.md)
- Phase reports: [3–8](docs/PHASE_3_TO_8_FINAL_REPORT.md) · [9–12](docs/PHASE_9_TO_12_FINAL_REPORT.md) ·
  [13 (final verification and release)](docs/PHASE_13_FINAL_REPORT.md)
- Design documents in [docs/design](docs/design)
