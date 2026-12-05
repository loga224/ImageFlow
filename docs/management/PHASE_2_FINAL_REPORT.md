# Phase 2 Final Report — Architecture, Technical Design and UI/UX

| Field | Value |
|---|---|
| Dates | 2026-12-02 → 2026-12-03 |
| Scope | Design and prototype only. No production code, no installs, no containers, no datasets, no hospital systems. |
| Status | **Complete. Awaiting owner approval.** Independent PM approval is **not** claimed. PMF-00 (the missing PM review) is still open. |

## 1. Work completed
- **Owner decisions recorded:**
  - Release A-minimal
  - FHIR after the core MVP
  - modular monolith
  - strict identity matching
  - completeness verification
  - secure DICOMweb
  - small permitted datasets
  - CLI-first simulator
- **Design documents written:**
  - final architecture, with responsibilities
  - relational database design
  - versioned REST API design
  - DICOM integration design
  - security design
  - UI/UX design for 18 screens (consolidated into 13 build units)
  - design system
  - responsive plan
- **Refined design:** a two-step manifest and receipt-based completeness (D-029, D-030). Three SRS requirements were amended to match.
- **Prototype:** an interactive, responsive HTML/CSS/JS prototype with mock data, covering every screen.
- **Checks run on the prototype:** an automated responsive audit, screenshots and interaction checks (§9).

## 2. Files created or modified
**Created:**
- `docs/design/`: ARCHITECTURE.md, DATABASE_DESIGN.md, API_DESIGN.md, DICOM_INTEGRATION_DESIGN.md, SECURITY_DESIGN.md, UI_UX_DESIGN.md, DESIGN_SYSTEM.md, RESPONSIVE_DESIGN_PLAN.md
- `docs/management/PHASE_2_FINAL_REPORT.md`
- `docs/evidence/phase2/`: README.md, responsive-audit.json, interaction-checks.json, screenshots.json, 33 screenshots, scripts/cdp-check.mjs, scripts/cdp-flows.mjs
- `prototype/`: index.html, styles.css, app.js, mock-data.js, icons.js, README.md

**Modified:**
- `docs/planning/SRS.md`: FR-SIM-009, FR-PACS-006 and FR-PACS-009 amended
- `docs/requirements/STUDY_LIFECYCLE.md`: pointer to the refinement
- `docs/management/DECISION_REGISTER.md`: owner approvals plus D-029 … D-037
- `docs/management/OPEN_QUESTIONS.md`: Phase 2 resolutions
- `docs/management/PROJECT_STATUS.md`
- `README.md`
- `CHANGELOG.md`

## 3. Final architecture
- One Spring Boot modular monolith (Java 21), with modules for security, user, audit, patient, order, orthanc client, ingestion, matching (pure rule engine), reconciliation, imaging gateway, report, system and, later, FHIR.
- Off-the-shelf components: Orthanc with the DICOMweb plugin (SQLite index), PostgreSQL, and nginx (same-origin static UI and OHIF, plus a reverse proxy).
- The Python simulator CLI runs outside the containers.
- **Flow:**
  1. The simulator sends with C-STORE to Orthanc (DICOM port on 127.0.0.1 only).
  2. The backend polls `/changes` with an atomic checkpoint.
  3. The backend writes to PostgreSQL.
  4. The React app reads `/api/v1`.
  5. OHIF reads `/dicomweb`, which goes to the backend gateway (study-level authorization, allow-list, streaming, URL rewrite) and then to Orthanc.
- **Orthanc's HTTP API is never published.** See [ARCHITECTURE](../design/ARCHITECTURE.md).

## 4. Database design summary
18 tables:
- role, app_user, service_principal
- patient, patient_identifier, exam_type, imaging_order
- study, series, instance
- transmission, transmission_instance
- identity_decision, completeness_event
- report, audit_event
- integration_checkpoint and ingestion_error, the operational tables

Key integrity rules enforced in the database:
- `UNIQUE(issuer, value)` on patient identifiers
- unique accession numbers
- a partial unique index meaning one study per order
- a CHECK that a link exists only when the study is MATCHED
- a trigger that makes FINAL reports immutable
- insert-only grants on the audit and decision tables

No pixel data is stored. See [DATABASE_DESIGN](../design/DATABASE_DESIGN.md).

## 5. API design summary
- `/api/v1` resources: auth, users, patients, exam-types, orders (plus simulator job file), studies (worklists, viewer-launch, completeness confirmation), reconciliation, transmissions (simulator API key), reports, audit-events, system status and dashboard.
- Errors use RFC 9457 problem+json. Updates use ETag/If-Match. Object-level denials return 404.
- `/dicomweb` is a GET-only allow-list. See [API_DESIGN](../design/API_DESIGN.md).

## 6. UI/UX design summary
- **Look:** a light, quiet workspace with one teal accent, mono identifiers, and status pills that always pair colour with an icon and text. A dark environment is used only for imaging. No charts, no glassmorphism, no template look.
- **Home screens are role-aware.** Every metric has a named data source and links to its filtered list.
- **Key interaction designs:**
  - **Expected / Transmitted / Received counters** on study details, with plain-language explanations of each completeness state.
  - **A field-by-field identity comparison** (DICOM as received vs registered).
  - **A three-step reconciliation panel** that re-validates every rule and disables invalid orders, explaining why.
  - **A report editor** with autosave, validation and a finalize confirmation.
- See [UI_UX_DESIGN](../design/UI_UX_DESIGN.md) and [DESIGN_SYSTEM](../design/DESIGN_SYSTEM.md).

## 7. Responsive design coverage
- **Breakpoints:** xs, sm, md, lg, xl and 2xl, with distinct behaviours rather than a scaled-down desktop:
  - **Mobile:** a bottom tab bar plus a drawer, card lists, tabbed study details, sticky action bars, and full-screen sheets.
  - **Tablet:** a navigation rail and priority columns.
  - **Desktop:** a collapsible sidebar and an inspector panel.
  - **Ultrawide:** content capped at 1680 px.
- **Viewer:** desktop and tablet first. On phones a warning appears first, and the limitations are stated.
- **Tested so far:** the prototype only, by automated checks at the 13 required widths plus 3 landscape sizes (§9).
- **Not yet done:** production responsive testing (Phase 9–10), real devices, Safari and Firefox.

## 8. Prototype preview
- Open `D:\Image Flow\prototype\index.html` in Chrome or Edge. No server is needed.
- Instructions and the suggested review path are in [prototype/README.md](../../prototype/README.md).
- Screenshots are in `docs/evidence/phase2/screenshots/`, for example `1440-reconciliation-detail.png`, `375-home-radiologist.png` and `820-study-receiving.png`.
- Everything in the prototype is labelled as mock data. It shows no fake transmissions and no fake system connection, and the viewer is an explicitly labelled synthetic canvas placeholder.

## 9. Actual checks performed
| Check | Result |
|---|---|
| `node --check` on the prototype scripts | Passed |
| Responsive self-check with headless Chrome 158 through CDP: exact viewports at 13 widths plus 3 landscape sizes, 25 routes each | **0 issues in 400 checks** (page overflow, off-viewport elements, clipped controls) |
| Visual review of 33 screenshots | It found 3 defects that the automated check missed: mobile lists shown on desktop, `[hidden]` overridden, identifiers wrapping at hyphens. All 3 were fixed and the checks re-run. |
| Interaction checks (13 flows: reconciliation, report finalize, registration validation, role restrictions, mobile drawer) | **13/13 passed**, with 0 JS errors |
| First responsive attempt with `--window-size` | **Discarded.** Headless Chrome clamps the window to 500 px, so phone widths were not actually tested. |

**Not performed:**
- real devices, Safari or Firefox
- an accessibility audit (axe, screen reader, keyboard-only)
- a 200% zoom pass
- any backend, DICOM, Orthanc or OHIF testing, since none exists
- any performance measurement

## 10. Outstanding technical risks
1. **OHIF integration (V-08):** whether same-origin cookie authentication works for all OHIF requests, the CSP needs (WASM and workers), and the study-list disablement. **This is the highest design uncertainty.** A short spike early in Phase 8 is planned; it could move into Phase 4.
2. **Gateway streaming performance and memory on 8 GB (R-17, V-07).** Fallback: nginx `auth_request`.
3. **Orthanc behaviours (V-02 … V-06):** duplicate C-STORE status, resource-ID hashing, change-log retention, storage Reject mode, and AET checks behind Docker NAT. These are verified in Phase 4 before ingestion is built.
4. **Hardware budget:** still estimates only (Phase 3).
5. **Schedule:** Release A-minimal is about 220–320 h, roughly 22–32 weeks at 10 h/week (estimate).
6. **PMF-00:** findings from the unseen full PM review may change priorities.

## 11. Decisions requiring owner approval
| ID | Decision | Recommendation |
|---|---|---|
| D-029 / D-030 | Receipt-based completeness and the two-step manifest | Approve |
| D-002 | Roadmap order: gateway before OHIF; Release A gate before FHIR | Approve |
| D-008 | Study detection by `/changes` polling + sweep | Approve |
| D-015 | Same-origin nginx with cookie sessions | Approve (subject to V-08) |
| D-021 / Q-05 | Technician image access for QA before COMPLETE | Approve |
| D-036 | Screen build plan under A-minimal (audit UI and full system page in Release B) | Approve |
| Q-09 | Repository licence and visibility (proposed: MIT, public once the CI data guard exists) | Decide before the first push |
| Q-10 | Provide the full PM review | Needed to close PMF-00 |

The other Phase 2 decisions (D-031 … D-035, D-037) are minor engineering defaults, documented in the register.

## 12. Recommended next phase
**Phase 3 — Environment and hardware validation** (estimated 10–15 h). It needs your explicit approval, because it involves installs.
1. Install WSL2 Ubuntu and Docker Engine (no Docker Desktop). Configure `.wslconfig`.
2. Create the repository skeleton: `.gitignore` per DATASET_SAFETY_POLICY §7, `.env.example`, licence, and `git init`.
3. Run stock PostgreSQL and Orthanc containers with memory limits. Record measured baselines (TC-RES-01).
4. Check Testcontainers, Flyway and the PostgreSQL versions (V-10 … V-12).
5. Optionally, pull the V-08 OHIF desk check forward.

The deliverable is `HARDWARE_MEASUREMENTS.md` with real numbers, or a documented trigger of the fallback plan.

Phase 3 will not start without your approval.
