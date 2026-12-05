# ImageFlow — Architecture (Phase 2)

Status: **design, not implemented.** Requirement IDs refer to [SRS](../planning/SRS.md). Decisions D-0xx refer to the [Decision Register](../management/DECISION_REGISTER.md).

## 1. Shape of the system
There is one deployable backend (a modular monolith), one static web frontend, one off-the-shelf PACS, one off-the-shelf viewer, and a separate Python CLI. Nothing else.

```mermaid
flowchart LR
  subgraph host["Windows 11 · 8 GB · loopback only"]
    B["Browser<br/>React app + OHIF"]
    S["imageflow-sim<br/>(Python CLI)"]
    subgraph wsl["WSL2 · Docker Engine · compose network 'imageflow-internal'"]
      N["nginx :8080→127.0.0.1<br/>static UI, static OHIF, reverse proxy"]
      A["imageflow-backend<br/>Spring Boot (Java 21)"]
      O["Orthanc + DICOMweb plugin<br/>DICOM :4242→127.0.0.1<br/>HTTP :8042 internal only"]
      P[("PostgreSQL<br/>internal only")]
    end
  end
  B -->|"/ · /viewer/* · /api/v1/* · /dicomweb/*"| N
  N -->|"/api, /dicomweb"| A
  S -->|"C-ECHO / C-STORE"| O
  S -->|"/api/v1/transmissions (API key)"| N
  A -->|"REST: /changes /studies /instances (basic auth)<br/>DICOMweb (basic auth)"| O
  A -->|JDBC| P
```

**End-to-end flow:**
1. The simulator sends with C-STORE to Orthanc.
2. The backend polls Orthanc's `/changes`.
3. The backend stores references and state in PostgreSQL.
4. The React app reads them through `/api/v1`.
5. OHIF fetches pixels through `/dicomweb`, which goes to the backend gateway and then to Orthanc.

## 2. Responsibilities

| Operation | Responsible component | Never done by |
|---|---|---|
| Prepare DICOM (tags, UID remap), C-ECHO/C-STORE, record DIMSE statuses, report the manifest | Simulator | Backend |
| Store DICOM objects, index the hierarchy, serve DICOMweb, emit the change log | Orthanc | Backend (no DICOM writes to Orthanc in the MVP) |
| Detect studies, verify completeness, match identity, manage the reconciliation state | Backend `ingestion`, `matching`, `reconciliation` | Orthanc scripts/plugins |
| Authenticate users and services, authorize API and image access | Backend `security`, `imaging` gateway | nginx, OHIF, React (UI hiding is cosmetic) |
| Patients, orders, reports, users, audit | Backend + PostgreSQL | Orthanc |
| Render worklists, forms and status | React app | — |
| Render images | OHIF (configuration only, pinned release) | React app |
| TLS termination (optional), static files, path routing | nginx | — |

## 3. Backend modules (one Spring Boot app, package-by-module)
`com.imageflow.<module>`. Module boundaries are enforced with ArchUnit tests (NFR-MAIN-001).

| Module | Owns | May depend on |
|---|---|---|
| `shared` | Problem responses, IDs, clock, pagination, correlation ID | — |
| `security` | Login, sessions, CSRF, API-key auth for service principals, `Permission` enum, policy checks | shared, user, audit |
| `user` | Users, roles | shared |
| `audit` | `AuditService.record(...)` (same transaction), audit query | shared |
| `patient` | Patients, identifiers | shared, audit |
| `order` | Exam catalogue, orders, order state machine | shared, patient, audit |
| `orthanc` | Typed Orthanc REST client (changes, tags, studies) with timeouts and retries | shared |
| `ingestion` | Change poller, checkpoint, sweep, study/series/instance refs, completeness engine, transmissions (manifest API) | shared, orthanc, matching, audit |
| `matching` | Pure rule engine R0–R11 (no I/O inside rules), decision records | shared, patient, order |
| `reconciliation` | Queue, link and reject actions | shared, matching, ingestion, audit |
| `imaging` | DICOMweb gateway (authorize, allow-list, stream, rewrite) and the viewer-launch endpoint | shared, security, ingestion, audit |
| `report` | Reports, report state machine | shared, ingestion, order, audit |
| `system` | Health aggregation, dashboard summary | all read-only |
| `fhir` (Release B) | HAPI plain server providers | patient, ingestion, report |

The `matching` rules are a **pure function** over an immutable input snapshot. They have no I/O inside them, which makes the decision table (TC-MAT-12) a fast unit test and keeps the logic easy to review independently.

## 4. Repository layout (created in Phase 3+; only `docs/` and `prototype/` exist now)
```
/backend     Maven project (Maven chosen over Gradle: no long-lived daemon on 8 GB)
/frontend    React + TypeScript + Vite + Tailwind CSS
/simulator   Python package `imageflow_sim` (pyproject, pytest)
/deploy      compose.yaml, nginx/, orthanc/ (config json), postgres/ (init roles)
/prototype   Phase 2 design prototype (throwaway; never imported by /frontend)
/docs
```

## 5. Frontend architecture (React app)
- **Libraries.** Each one is justified; nothing is added for résumé value:
  - React Router: routing
  - TanStack Query: server state, caching, polling of status
  - Radix UI primitives: accessible dialog, dropdown, tooltip, tabs and popover, which are hard to get right by hand
  - lucide-react: icons (ISC licence)
  - zod: response and form validation
  - react-hook-form: forms
  - **No chart library.** There are no charts in the MVP.
- **Structure:** feature folders (`features/patients`, `features/worklist`, …), `ui/` (design-system components), `api/` (typed client generated by hand from API_DESIGN).
- **Rendering:**
  - route-level code splitting (lazy routes)
  - server-side pagination (default size 25)
  - status polling only on screens that need it (study details: 5 s while RECEIVING; dashboard: 30 s)
  - no global polling
- **Viewer launch:** the React app calls `POST /api/v1/studies/{id}/viewer-launch`, then opens `/viewer/viewer?StudyInstanceUIDs=<uid>` in the same tab, or a new tab on desktop. OHIF is a separate static app; there is no iframe embedding, which avoids frame-ancestors conflicts.

## 6. Deployment (Docker Compose, profiles)
| Service | Image (pin in Phase 3) | Profiles | `mem_limit` (est.) | Published |
|---|---|---|---|---|
| postgres | postgres:16-alpine (version TBC, V-12) | core, viewer, demo | 256m | none |
| orthanc | orthancteam/orthanc (includes the DICOMweb plugin) | core, viewer, demo | 384m | `127.0.0.1:4242` (DICOM) only |
| backend | built locally (eclipse-temurin 21 JRE) | core, viewer, demo | 640m (`-Xmx384m`) | none |
| nginx | nginx:alpine | viewer, demo | 64m | `127.0.0.1:8080` |

- `core` is used for ingestion work: no nginx; the backend is reachable from the simulator through a temporary `127.0.0.1:8081` mapping in the `core` profile only.
- Startup order uses `depends_on: condition: service_healthy`.

## 7. Request flows

### 7.1 Image viewing (security-critical)
```mermaid
sequenceDiagram
  participant UI as React app
  participant OH as OHIF (/viewer)
  participant G as Backend imaging gateway
  participant DB as PostgreSQL
  participant OR as Orthanc
  UI->>G: POST /api/v1/studies/{id}/viewer-launch (session + CSRF)
  G->>DB: authorize(user, study) · audit STUDY_VIEWED
  G-->>UI: { launchUrl: "/viewer/viewer?StudyInstanceUIDs=2.25..." }
  UI->>OH: navigate
  OH->>G: GET /dicomweb/studies?StudyInstanceUID=... (cookie)
  G->>DB: authorize(user, studyUID) (cached ≤ 60 s per session+study)
  G->>OR: GET /dicom-web/studies?StudyInstanceUID=... (basic auth)
  OR-->>G: JSON
  G-->>OH: JSON (URLs rewritten)
  OH->>G: GET /dicomweb/studies/{uid}/series/{s}/instances/{i}/frames/1
  G->>OR: stream (no buffering)
  OR-->>OH: multipart pixel data (streamed through)
```

### 7.2 Ingestion
See [DICOM_INTEGRATION_DESIGN](DICOM_INTEGRATION_DESIGN.md).

## 8. What Phase 3 must measure (no numbers are claimed here)
- Idle and peak RSS per container under `mem_limit`; the WSL2 `vmmem` total.
- Backend startup time and heap use with `-Xmx384m`.
- Gateway streaming throughput and memory while OHIF loads the 64- and 128-slice CT (V-07).
- Browser memory with OHIF and the CT loaded.
- The Testcontainers run on Docker-in-WSL (V-10).

Details are in [HARDWARE_RESOURCE_PLAN §6](../feasibility/HARDWARE_RESOURCE_PLAN.md).
