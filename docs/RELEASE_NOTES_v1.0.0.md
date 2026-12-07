# ImageFlow v1.0.0 — Healthcare Imaging & Interoperability Platform

> **ImageFlow is a non-clinical healthcare interoperability portfolio project using synthetic data. It is not intended
> for clinical diagnosis, patient treatment or production healthcare deployment.** It is not a medical device and makes
> no claim of regulatory compliance, certification or production readiness.

## Overview

ImageFlow implements the imaging chain of a hospital end to end, with real standards and real open-source components:

1. A virtual modality sends synthetic CT, MR and X-ray studies by DICOM to an Orthanc PACS.
2. ImageFlow detects each study, matches it to a fictional patient and imaging order by exact identifiers, and verifies
   that every expected image arrived.
3. Radiologists view the images in OHIF through an authorizing gateway and sign reports.
4. Referring doctors see their results.
5. Everything authorized is available as HL7 FHIR R4.

It runs as user-level processes on an 8 GB Windows laptop.

## Highlights

- **Virtual modality simulator** (Python, pydicom, pynetdicom):
  - synthetic CT (64 slices), MR (20) and DX phantoms;
  - fictional study preparation from an order's job file;
  - real **C-ECHO / C-STORE** with retries;
  - a transmission manifest of the expected SOP Instance UIDs.
- **Orthanc PACS integration:**
  - Orthanc 1.13.1 with DICOMweb, loopback-only and authenticated;
  - checkpointed change-log ingestion that is idempotent and survives crashes;
  - UID collision and intra-study conflict detection;
  - **SOP-level completeness verified against the PACS**.
- **Secure OHIF viewer:** OHIF v3 inside the application. Every DICOMweb request goes through ImageFlow's gateway,
  which checks study, series and instance membership and allows only read-only paths; PACS credentials and URLs never
  reach the browser. The phone layout is adapted and the onboarding tour is disabled.
- **Patient and imaging order management:** fictional registry with identifier and issuer; orders with generated order
  and accession numbers.
- **Patient identity reconciliation:**
  - exact matching only, never by name;
  - mismatched studies are queued and hidden;
  - a technician links or rejects with a mandatory reason; the server re-validates and audits it.
- **Radiology reporting:** draft → final with optimistic locking. Finalization requires a matched, verified study, and
  final reports are immutable (API and database trigger).
- **HL7 FHIR R4 (read-only):**
  - resources: `Patient`, `ImagingStudy`, `DiagnosticReport`;
  - search, searchset Bundles, paging, OperationOutcome errors and a CapabilityStatement;
  - validated with the official HAPI FHIR R4 validator;
  - same authorization as the app;
  - in the UI: a FHIR JSON viewer with copy, and an Interoperability page.
- **Security:**
  - session cookies with CSRF protection; bcrypt hashing, lockout and rate limiting;
  - immediate session revocation when an account is disabled or its role changes;
  - object-level authorization shared by the API, the gateway and FHIR; parameter-smuggling protection;
  - request limits, security headers, an append-only audit log;
  - stale-PID-safe process control in the scripts.
- **Responsive UI:** React and TypeScript from 320 to 2560 px, keyboard accessible, with role-specific dashboards.

## Verified results (2026-12-07, Windows 11, i3-12100, 7.7 GB RAM)

| Check | Result |
|---|---|
| Automated tests | **188 passed, 0 failed**: simulator 79 (incl. 6 against real Orthanc), backend 94 (API, FHIR validation, security regression, Spring advisory guards, ingestion, matching), frontend 15 |
| End-to-end on the real stack | CT 19/19, MR 18/18, DX 18/18 steps, including FHIR and unauthorized-access rejection; a mismatched study enters reconciliation |
| Browser end-to-end | 22/22 steps in Chrome, including OHIF rendering, report finalization, FHIR view and reconciliation link/reject through the UI. Also 22/22 in Edge on the preceding build |
| Responsive | 528 page checks, 0 failures across 22 viewports (portrait, landscape, 200 % zoom); keyboard checks pass; Firefox 162: 75 checks, 0 failures |
| Viewer | CT, MR and DX render with 0 direct PACS requests; mouse and **emulated** touch interaction verified |
| Runtime security | 32/32 checks |
| Restart recovery | A study sent while the backend was down is ingested once after restart; data persists across a full restart |
| GitHub Actions (Linux, no PACS) | **Passed**: backend 94, frontend 15 + production build, simulator 73 (6 real-Orthanc tests skipped on CI by design; they pass locally against Orthanc) |

**Performance:**
- **Memory:** backend ≈ 285 MB, Orthanc ≈ 94 MB, PostgreSQL ≈ 59 MB; OHIF 26–31 MB JS heap per study.
- **DICOM transmission:** CT 64 instances in 1.0 s.
- **Study detection:** 4–6 s.
- **OHIF load:** about 2.1 s.
- **FHIR:** 7–30 ms per request.

## Installation requirements

Windows 10/11 without administrator rights, plus:
- JDK 21, Maven 3.9, Node.js 20+, Python 3.11+;
- PostgreSQL 16 (`scripts\setup-postgres.ps1`);
- Orthanc 1.13.1 with the DICOMweb and OHIF plugins, from the official installer (`scripts\setup-orthanc.ps1`).

Neither Orthanc nor PostgreSQL is distributed with this release. Quick start:

```powershell
scripts\init-demo.ps1      # then open http://127.0.0.1:8080
```

## Known limitations

- **Device testing:** touch was verified with Chrome's touch emulation only. Physical phones and tablets and
  Safari/WebKit were not tested.
- **Spring Framework 6.2:** three advisories (CVE-2026-47884, CVE-2026-47890, CVE-2026-59281) are fixed only in
  7.0.9 OSS. Their preconditions (XsltView, SSE view fragments, HTML-escaping `Errors` in rendered views) are absent,
  and automated guard tests enforce this. Remedy: Spring Boot 4.
- **Orthanc setup script:** `setup-orthanc.ps1` has not been verified on a clean machine.
- **OHIF prior studies:** unavailable by design (single-study gateway).
- **Scope:** localhost only; no TLS, backup tooling or high availability.
- **Independent review:** no independent external review of the project has taken place (PMF-00 open).

Full details: `docs/PHASE_13_FINAL_REPORT.md`. Licence: MIT for ImageFlow's original code (© 2026 Loganathan R.);
third-party components keep their own licences (see `THIRD_PARTY_NOTICES.md`).
