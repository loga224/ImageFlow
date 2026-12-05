# ImageFlow v1.0.0-rc1 — release candidate (not yet published)

**Status:** release candidate for the Phase 13 independent final acceptance review. There is no public release, no tag
and no deployment. Non-clinical demonstration software that uses fictional and synthetic data only.

## What's in it

- **End-to-end imaging workflow:**
  1. register a fictional patient and an order (order and accession numbers are generated);
  2. the simulator sends synthetic CT, MR or DX images by real DICOM C-STORE to Orthanc;
  3. ImageFlow detects the study, matches it by exact identifiers and verifies every expected SOP Instance UID;
  4. the study appears on the radiology worklist;
  5. the radiologist views it in OHIF through an authorizing DICOMweb gateway;
  6. the radiologist writes a report, and the final report is immutable;
  7. the requesting doctor reviews the study and the report.
- **Reconciliation** of studies that cannot be matched exactly (missing issuer, unknown patient, accession conflict,
  UID collisions). Link and reject both require a reason and are audited.
- **HL7 FHIR R4 read API:** `Patient`, `ImagingStudy` (verified, matched studies only) and `DiagnosticReport` (final
  reports only), with search, paging, an OperationOutcome for every error and a CapabilityStatement. Every resource is
  validated against FHIR R4 with the HAPI validator in the test suite. The UI shows the JSON for each resource and has
  an Interoperability page.
- **Four roles**, with authorization enforced server-side (including object level) across the REST API, the imaging
  gateway and FHIR.
- **Responsive React UI**, verified from 320 px to 2560 px in portrait, landscape and 200% zoom, with keyboard checks,
  in Chrome, Edge (Chromium) and Firefox (Gecko).
- **Windows scripts:**
  - `init-demo`, `start-imageflow`, `stop-imageflow`, `health`
  - `send-study`, `demo`, `reset-demo -Yes`
  - `run-tests`, `run-live-checks`
  - `setup-postgres`, `setup-orthanc`

## Security work in this release (Phase 10)

**Fixed and covered by regression tests:**
- **DICOMweb gateway parameter smuggling.** A repeated `StudyInstanceUID` was authorized on the first value while
  Orthanc answered on the last one. That allowed reading another study's QIDO attributes, which was confirmed against
  the real Orthanc.
- **Referring doctors** could gain access to an arbitrary patient by ordering for that patient's id.
- **Disabled users and role changes** now end existing sessions immediately.
- **Account lock state** was distinguishable at login (username oracle); there is now one generic answer.
- **Password spraying** is limited with a per-client rate limit.
- **Unbounded request bodies:** a 2 MB limit and a Content-Length requirement now apply.
- **Search wildcards:** `%` and `_` in search text were not escaped.
- **Response headers:** Permissions-Policy, COOP and related headers were added; the Secure cookie flag is configurable.
- **Database trigger:** report deletes were silently skipped by the immutability trigger.

**Dependencies:**
- Upgraded React Router (v7), Vite, Vitest and PostCSS. `npm audit` reports 0 vulnerabilities.
- Moved HAPI FHIR to 8.12.1 and patched Tomcat, Jackson, the PostgreSQL JDBC driver, Log4j API, OpenTelemetry API,
  commons-lang3 and Guava (OSV.dev scan).
- `pip-audit` reports no known vulnerabilities in the simulator dependencies.

**Residual, assessed:** three Spring Framework 6.2 advisories are fixed only in 7.x. The affected features
(`EscapedErrors` views, SSE fragments, `XsltView`) are not used. Remedy: a Spring Boot 4 upgrade.

## Fixed during final testing (Phase 11)

- The OHIF onboarding tour no longer appears; it is disabled through OHIF's supported `customizationService`.
- The OHIF toolbar no longer overlaps on phones (CSS for under 768 px only), the study panel collapses automatically,
  and the non-diagnostic notice no longer covers viewer overlays.
- Keyboard focus is no longer pulled out of dialogs and side sheets when the page behind them re-renders.
- After an explicit sign-out, the next user no longer lands on the previous user's last page.
- Long values in mobile cards no longer widen the page; Firefox found this on the Audit page.
- Demo data has a repeatable initialization and an explicit reset that only touches ImageFlow's marked data folder.

## Known limitations

- **Touch and Safari:** touch was verified with Chrome's touch emulation only. No physical iPhone, Android or Safari
  testing has been done.
- **Prior studies:** the OHIF prior-studies list is intentionally unavailable, because the gateway allows single-study
  queries only.
- **Deployment scope:** localhost only. There is no TLS, backup tooling or Docker deployment.
- **Orthanc setup script:** `setup-orthanc.ps1` has not been re-run from a clean machine. The PostgreSQL setup was
  verified.
- **CI:** the GitHub Actions workflow has been prepared but has not run on GitHub yet.
- **PM review:** the independent PM review (PMF-00) is still open and is part of Phase 13.
