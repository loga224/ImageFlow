# Technology Assessment

| Field | Value |
|---|---|
| Status | Draft — Phase 1 |
| Method | Assessment from the author's knowledge of each project's documentation. **No live documentation lookup, installation or compatibility test was performed in Phase 1.** Versions are pinned and verified in Phase 2 or 3 against the official release notes. |

## 1. Stack suitability

| Component | Proposed | Verdict | Rationale | Concerns / verification |
|---|---|---|---|---|
| Simulator language | Python 3 | ✅ Keep | Mature DICOM libraries; fast to test with pytest | — |
| DICOM processing | pydicom | ✅ Keep | De facto standard; read, write and modify datasets | pydicom 3.x changed APIs; must be paired with a compatible pynetdicom (V-01) |
| DICOM networking | pynetdicom | ✅ Keep | Full SCU support for C-ECHO and C-STORE, with presentation-context control and status handling | V-01 |
| Simulator UI | CLI first, PySide6 later | ✅ Keep (GUI = Release B) | A CLI is testable and automatable | PySide6 is LGPL; acceptable for a separate app (record in the license register) |
| PACS | Orthanc | ✅ Keep | Free, lightweight, REST API, change log, DICOMweb plugin, official Docker images | GPL/AGPL licensing (see the register); behaviours V-02 … V-06 |
| Web services | Orthanc DICOMweb plugin | ✅ Keep | QIDO and WADO-RS for OHIF | Metadata performance and BulkDataURI rewriting (V-07) |
| Viewer | OHIF v3 | ✅ Keep, using a **pinned prebuilt release and configuration only** (D-016) | Industry-recognized zero-footprint viewer | Bundle size and browser memory; CSP needs (WASM codecs); cookie authentication through same-origin (V-08) |
| Backend | Java 21 + Spring Boot 3.x | ✅ Keep | Matches the target employers' stacks; LTS Java | Memory footprint; mitigate with a heap cap |
| Architecture | Modular monolith | ✅ Keep | One deployable fits 8 GB; module boundaries are testable (ArchUnit or Spring Modulith; choose one in Phase 2) | — |
| Frontend | React + TypeScript (Vite build) | ✅ Keep | Standard | Do not run the dev server during demos (D-017) |
| Styling | Tailwind CSS | ⚠️ Optional | Fine, but not essential. Plain CSS modules would also work. Keep it only if it speeds up UI work. | Avoid adding a component library as well |
| Database | PostgreSQL | ✅ Keep | Robust; grants support append-only audit | Pin a supported major version |
| Migrations | Flyway (Community) | ✅ Keep | Simple versioned SQL | Check that the Community edition supports the chosen PostgreSQL major version (V-12) |
| Security | Spring Security | ✅ Keep | Sessions, CSRF, method security | — |
| FHIR | HAPI FHIR (structures-r4, plain server, validator) | ✅ Keep for Release B | Reference Java implementation | Compatibility of the HAPI version with Spring Boot 3 and Jakarta; validator memory (V-09) |
| API docs | OpenAPI via springdoc | ✅ Keep | Low cost | Disable Swagger UI in the demo profile, or restrict it to ADMIN |
| Unit tests | JUnit 5, pytest | ✅ Keep | — | — |
| Integration tests | Testcontainers (PostgreSQL, Orthanc) | ✅ Keep, "where feasible" | Real Orthanc in tests is essential for the DICOM claims | Docker-in-WSL access and memory (V-10) |
| E2E | Playwright | ✅ Keep, limited to 4 critical flows | — | Memory; one worker |
| Deployment | Docker Compose | ✅ Keep | Simplest reproducible option | Use Compose profiles and `mem_limit` |
| CI | GitHub Actions | ✅ Keep | Free for public repositories | DICOM-content and secret checks; no datasets in CI. CI uses generated synthetic data. |
| Reverse proxy | **nginx (added)** | ✅ Proposed addition (D-015) | Gives the UI, OHIF and API one origin, which allows cookie authentication without CORS. Very small footprint. | Justified by the security design, not by résumé value |
| DICOM validator | **dciodvfy (dicom3tools), dev tool only** | ✅ Proposed addition | Independent check of synthetic IOD validity | Availability in WSL (Phase 3) |

Not recommended:
- the Orthanc PostgreSQL index plugin (D-013)
- the Orthanc authorization plugin, as the primary access control (D-014)
- the HAPI JPA server (D-018)
- Keycloak or another OAuth server: too heavy for 8 GB; SMART is Release C
- message brokers, Redis and Kubernetes: unnecessary

## 2. Alternatives considered for imaging access control (D-014)

| Option | Pros | Cons |
|---|---|---|
| **A. Spring Boot imaging gateway (chosen)** | One authorization point that reuses application sessions and the study relationships in PostgreSQL. Fully testable in Java. | Proxying pixel data through the JVM adds latency and memory; must stream rather than buffer. URL rewriting must be implemented. |
| B. nginx + `auth_request` to the backend, proxying to Orthanc | nginx streams efficiently | The study UID must be extracted from paths and queries in the auth subrequest; logic is split across nginx and Java |
| C. Orthanc authorization plugin + token service | Officially supported pattern | Requires the plugin, a token service and OHIF token configuration; more moving parts; authorization logic partly outside ImageFlow |

Option B is the documented fallback if Phase 8 measurements show gateway performance problems (R-17).

## 3. License notes (summary; the details are in [DATASET_AND_LICENSE_REGISTER](DATASET_AND_LICENSE_REGISTER.md))
Orthanc core is GPLv3, and the DICOMweb plugin is understood to be AGPLv3. They are used unmodified, as separate containers, and that is acceptable for a portfolio project. The obligations still need verification (V-13).

## 4. Verification items (must be resolved with evidence in later phases)

| ID | Item | Why it matters | Phase |
|---|---|---|---|
| V-01 | Compatible pinned versions of pydicom and pynetdicom with the chosen Python version | Simulator correctness | 4 |
| V-02 | Orthanc's C-STORE response status and change-log behaviour when a duplicate SOP instance is received with `OverwriteInstances=false` | Duplicate handling, FR-PACS-011, FR-SIM-008 | 4 |
| V-03 | Orthanc resource-ID derivation: does the same Study UID under different Patient IDs create two studies? | Collision detection, FR-PACS-012/013 | 4 |
| V-04 | `/changes` semantics: change types, `Last` and `Done` fields, retention or limits, behaviour after an index reset | Ingestion design | 4 |
| V-04b | Whether Orthanc offers any MPPS support (expected: no); storage-commitment SCP behaviour (for a Release C option) | Completeness design rationale | 4 |
| V-05 | `MaximumStorageSize` and `MaximumStorageMode` = Reject behaviour in the pinned version | FR-SEC-018 | 4 |
| V-06 | `DicomAlwaysAllowStore`, `DicomCheckCalledAet`, `DicomCheckModalityHost` behaviour behind Docker port publishing | FR-SEC-013 | 4 |
| V-07 | DICOMweb plugin metadata mode and performance; BulkDataURI root configuration vs gateway rewriting | FR-VIEW-006, NFR-PERF-002 | 8 |
| V-08 | Pinned OHIF version; same-origin cookie authentication for DICOMweb fetches; required CSP directives; configuring to a single study by URL | FR-VIEW-001 … 004, FR-SEC-010 | 8 |
| V-09 | HAPI FHIR version compatible with the pinned Spring Boot 3 and Java 21; validator memory footprint | Release B | 11 |
| V-10 | Testcontainers against Docker Engine in WSL2 (no Docker Desktop) | Integration tests | 3 |
| V-11 | WSL version features (`autoMemoryReclaim`), `.wslconfig` limits honoured | Hardware plan | 3 |
| V-12 | Flyway Community support for the chosen PostgreSQL major version | Migrations | 3 |
| V-13 | License obligations for Orthanc (GPL), the DICOMweb plugin (AGPL), OHIF (MIT) and the other dependencies | Third-party licensing | 2 |
| V-14 | Synthetic DICOM generated with pydicom renders correctly in OHIF (geometry, windowing) and passes dciodvfy without errors | Dataset strategy | 4 |
