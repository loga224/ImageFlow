# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow Semantic Versioning once code exists.

## [1.0.0] — 2026-12-07

Phase 13: final verification, review, security audit and publication. Details: `docs/PHASE_13_FINAL_REPORT.md`,
`docs/RELEASE_NOTES_v1.0.0.md`.

### Fixed
- **UI text corruption:** `frontend/src/ui.tsx` contained double-encoded characters, so the pager showed `Â·` and
  "Matching…", "Loading…" and "Couldn’t load this" were garbled. The cause was a tooling re-encode during RC preparation.
  Fixed, with a regression test (rendered text plus a mojibake scan of all frontend sources).

### Added
- `SpringAdvisoryGuardTest` (4 tests) proves the preconditions of CVE-2026-47884, CVE-2026-47890 and CVE-2026-59281
  are absent:
  - no XSLT views;
  - no SSE or fragment handlers;
  - only fixed view names;
  - no references to the affected APIs in ImageFlow bytecode;
  - validation errors never echo input.
- `scripts/restart_recovery.py`, which `run-live-checks.ps1` now runs last:
  - a backend crash while a study is sent, then checkpoint recovery;
  - a full stack restart with a persistence check.
- `stop-imageflow.ps1 -BackendOnly`.
- README screenshots for tablet and the Interoperability page. Evidence is in `docs/evidence/phase13/`.

### Changed
- **Version:** 1.0.0 (backend, frontend, simulator, FHIR CapabilityStatement, UI badge).
- **LICENSE:** © 2026 Loganathan R.
- **Repository-local git identity:** Loganathan R. with the GitHub noreply address.
- **README:** rewritten for publication, with architecture, PACS/viewer, reconciliation and security sections and
  verified results.
- **Removed dead code:**
  - the unused per-session "authorized studies" cache in the DICOMweb gateway (authorization is evaluated on every
    request);
  - `FixtureRegistry` moved from production to test sources;
  - the unused `integrations/fixtures/registry.demo.json`.
- **Test harness:** decodes simulator output as UTF-8.

## [1.0.0-rc1] — 2026-12-05 (release candidate; not tagged, not published)

Phases 9–12. Details: `docs/PHASE_9_TO_12_FINAL_REPORT.md`, `docs/RELEASE_NOTES_v1.0.0.md`.

### Added
- FHIR R4 read-only API at `/fhir` (`fhir/` package): `Patient`, `ImagingStudy` and `DiagnosticReport`; search,
  `_count`/`_offset` paging, OperationOutcome errors, CapabilityStatement, audit of reads and searches.
- Flyway V3: DICOM study date/time and per-instance modality, series and instance numbers. The report trigger now
  allows draft deletion.
- FHIR UI: JSON sheet with a copy action on the patient, study and report screens; Interoperability page.
- Backend tests:
  - `FhirApiTest` (HAPI R4 validator, including a negative control);
  - `SecurityRegressionTest` (role matrix, object-level access, sessions, abuse limits, injection, headers, CORS);
  - `ApiTestBase` shared fixture.
- Frontend tests: FHIR helpers, and a focus-management regression test.
- Scripts:
  - `init-demo`, `reset-demo -Yes`, `seed_demo.py`
  - `send-study` / `send_study.py`, `health`
  - `setup-postgres`, `setup-orthanc`
  - `run-live-checks`, `security_smoke.py`
  - browser checks: `ui-e2e` (22 steps incl. reconciliation link/reject and FHIR), Firefox `firefox-bidi-check`,
    `viewer-touch` (emulated), `readme-screenshots`
- Repository files: `LICENSE` (MIT), `THIRD_PARTY_NOTICES.md`, `.github/workflows/ci.yml`, `docs/API.md`, a Postman
  collection, curated `docs/screenshots/`.

### Changed
- **Security:**
  - the gateway rejects repeated query parameters and forwards only the authorized StudyInstanceUID;
  - referring doctors may order only for patients they can already see;
  - sessions are revalidated on every request;
  - login has one generic failure message and a per-client rate limit;
  - request bodies are limited to 2 MB;
  - extra security headers; configurable Secure cookie flag;
  - LIKE wildcards are escaped.
- **OHIF:** the onboarding tour is disabled; phone-width header, panel and notice layout adjusted.
- **Dependencies:**
  - HAPI FHIR 8.12.1; patched Tomcat, Jackson, PostgreSQL JDBC, Log4j, OpenTelemetry, commons-lang3 and Guava;
  - React Router 7.18.7, Vite 6.4.6, Vitest 5.1.2, PostCSS 8.5.34.
- **Data folder:** the default is `%LOCALAPPDATA%\ImageFlow\data`, overridable with `IMAGEFLOW_DATA`, and protected by
  a marker file.
- **Versions:** backend, frontend and simulator are all 1.0.0-rc1.

### Fixed
- Focus was stolen from open dialogs and sheets on re-render.
- After an explicit sign-out, the next user landed on the previous user's page.
- Mobile cards overflowed on long values.
- Silent no-op deletes of draft reports.

## [Unreleased]

### Added — Phases 3–8 completion (2026-12-04). Report: `docs/PHASE_3_TO_8_FINAL_REPORT.md`
- Native Orthanc 1.13.1 with the DICOMweb 1.24 and OHIF 1.8 plugins, user-level. Portable PostgreSQL 16.16 on 127.0.0.1:5433 with separate owner and app roles.
- Backend:
  - Spring Boot 3.5.16 with Spring Security, Flyway (V1 schema, V2 grants) and JdbcClient.
  - Authentication: 4 roles, CSRF, lockout.
  - Patients, orders, studies and ingestion on PostgreSQL; reconciliation link/reject.
  - Reports: FINAL immutable through the API and a database trigger.
  - Append-only audit log; dashboard, status and activity APIs.
- Imaging gateway: allow-listed and authorized DICOMweb proxy with streaming and URL rewriting. It proxies the OHIF assets with ImageFlow's own config and a non-diagnostic notice, and collapses the OHIF panel on phones.
- Simulator: `api.py` registers the manifest and reports the result; `--no-manifest`; `send_variant.py` test tool.
- Frontend (`frontend/`): React 18, TypeScript and Tailwind on the Phase 2 design system. 17 screens and role-specific navigation; tables become cards on mobile.
- Scripts and checks:
  - `start-imageflow.ps1`, `stop-imageflow.ps1`, `start-postgres.ps1`, `stop-postgres.ps1`, `verify-storage-limit.ps1`, `e2e_workflow.py`.
  - Headless-Chrome checks: `scripts/cdp/` (UI E2E, responsive matrix, OHIF render, viewer interaction).
- `.gitignore`. `.env.example` now lists all required keys.
- Evidence: `docs/evidence/phase5/`, `docs/evidence/phase6-8/` (E2E JSON, responsive matrices, 41 screenshots).

### Changed
- `demo.ps1` now runs the real API E2E per modality. `run-tests.ps1` adds the frontend tests and build. `check-env.ps1` checks the .env keys, PostgreSQL and ports 5433/8080.
- Ingestion store moved from temporary H2 to PostgreSQL and joins the active Spring transaction.

### Removed
- Temporary `IntegrationHarness`, `scripts/harness.ps1`, `scripts/verify-phase5.ps1`, and `ManifestRepository`.

### Fixed (found during verification)
- OHIF `manifest.json` returned 401.
- Sidebar footer clipped at a 900 px height.
- Unusable OHIF viewport on phones.
- The E2E mismatch assertion could pass on stale data.
- The `/audit` SPA route was not served.
- PostgreSQL bootstrap SQL had a BOM.
- Pixel verification used the fragment list instead of the frame.

### Added — Phases 3–5 (2026-12-03)
- `simulator/`: Python modality simulator. Synthetic CT/MR/DX generator, validation, fictional-study preparation with consistent UID remapping, two-step local manifest, real C-ECHO/C-STORE with bounded retries, CLI, and 79 tests (73 passing, 6 Orthanc tests skipped).
- `backend/`: Java 21 Orthanc integration component. Authenticated client, change-log poller with an atomic checkpoint (temporary H2 store), completeness verifier, identity rule engine, study verifier, DICOMweb checks, temporary CLI harness, and 58 tests against a mock Orthanc and pure logic.
- `infrastructure/orthanc/orthanc.template.json`, `scripts/*.ps1`, `.env.example`, `integrations/fixtures/registry.demo.json`, `sample-data/synthetic/`.
- Portable Maven 3.9.16 in `tools/`. Project venv with pydicom 3.0.2 and pynetdicom 3.0.4.
- Evidence: `docs/evidence/phase3-5/`, `docs/evidence/phase5/`. Report: `docs/PHASE_3_4_5_FINAL_REPORT.md`.

### Not done
- Real Orthanc verification. The Orthanc binaries could not be downloaded on this network; Phase 5 is blocked.

### Added — Phase 2 (design and prototype, 2026-12-02/03)
- Design documents in `docs/design/` (architecture, database, API, DICOM integration, security, UI/UX, design system, responsive plan).
- Interactive design prototype in `prototype/`. It uses mock data only and has no backend.
- Prototype check evidence in `docs/evidence/phase2/`: responsive audit, 33 screenshots, interaction checks and scripts.
- Decisions D-029 … D-037. Owner approvals recorded in DECISION_REGISTER.

### Changed — Phase 2
- SRS FR-SIM-009, FR-PACS-006, FR-PACS-009: two-step transmission manifest and completeness based on received instances (D-029, D-030).
- OPEN_QUESTIONS and PROJECT_STATUS updated. No production code yet.

### Added — Phase 1 (documentation only, 2026-12-02)
- Phase 1 requirements, scope, feasibility, security, quality and management documentation under `docs/` (27 documents), plus README.
- Proposed `.gitignore` rules documented in `docs/security/DATASET_SAFETY_POLICY.md` §7. The file itself is deferred to Phase 2 or 3 (owner decision D-027).

### Notes
- No application source code exists yet.
- No software was installed, no containers were started, and no datasets were downloaded.
- No tests have been executed. All test cases are **planned**.
