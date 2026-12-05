# Scope, Non-Goals and MVP Feature Matrix

| Field | Value |
|---|---|
| Status | Draft — the Release A/B/C split is **pending owner approval (Q-01)** |
| Change control | Moving any item between releases requires a Decision Register entry and owner approval |

## 1. Feature matrix

| # | Feature | Release | Requirements | Notes |
|---|---|---|---|---|
| 1 | Python CLI simulator: echo, validate, prepare (tags and UIDs), C-STORE, per-instance results | **A** | FR-SIM-001 … 008, 011 | |
| 2 | Transmission manifest and fault injection (abort or skip) | **A** | FR-SIM-009, 010 | Simulator-specific mechanism |
| 3 | Dry-run mode | A (Should) | FR-SIM-012 | |
| 4 | Synthetic CT, MR and DX dataset generator | **A** | NFR-PRIV-005 | Phase 4 |
| 5 | Orthanc C-STORE receiving, storage and DICOMweb | **A** | FR-SEC-012 … 014, 018 | Configuration only |
| 6 | Change-feed ingestion, checkpoint, idempotency, sweep | **A** | FR-PACS-001 … 005, 014, 015 | |
| 7 | Completeness tracking (manifest, grace, manual confirm) | **A** | FR-PACS-006 … 010 | |
| 8 | Duplicate and UID collision handling | **A** | FR-PACS-011 … 013 | |
| 9 | Patient registration and search | **A** | FR-PAT-001 … 005 | |
| 10 | Imaging orders and technician worklist | **A** | FR-ORD-001 … 005 | Basic lifecycle |
| 11 | Deterministic matching | **A** | FR-REC-001 … 012, 016 | |
| 12 | Minimal reconciliation queue and actions | **A** | FR-REC-013 … 015, 017 | Metadata-only view |
| 13 | Authorized OHIF viewing through the gateway | **A** | FR-VIEW-001 … 008 | |
| 14 | Reports: draft and final | **A** | FR-RPT-001 … 006, 008 | |
| 15 | Authentication, RBAC, object-level authorization, CSRF, lockout | **A** | FR-SEC-001 … 011 | |
| 16 | Audit trail and audit query | **A** | FR-AUD-001 … 005 | |
| 17 | Health endpoint and admin dashboard | **A** | FR-ADM-001 … 003 | |
| 18 | Docker Compose profiles, memory limits, backup and restore, demo reset | **A** | NFR-DEP-001 … 006 | |
| 19 | CI: tests, lint, dependency scan, DICOM/secret guard | **A** | NFR-MAIN-003, FR-SEC-017, NFR-PRIV-002 | |
| 20 | Non-clinical disclaimers | **A** | NFR-PRIV-004, FR-VIEW-007, FR-RPT-002 | |
| 21 | FHIR R4 Patient, ImagingStudy, DiagnosticReport (read-only, validated) | **B** | FR-FHIR-001 … 009 | |
| 22 | Report amendment with version history | **B** | FR-RPT-007 | |
| 23 | Improved reconciliation UI (admin image preview, bulk actions) | **B** | — (to be specified) | Q-06 |
| 24 | Fuller order lifecycle (scheduling times, priorities) | **B** | — | |
| 25 | Failure-recovery demonstration scripts | **B** | — | |
| 26 | Improved admin interface | **B** | — | |
| 27 | Minimal simulator GUI (PySide6) | **B** | — | |
| 28 | Manifest-hash vs Orthanc MD5 content check | **B** | — | Mitigates R-11 |
| 29 | Hash-chained audit log | **B** | — | Mitigates T-17 |
| 30 | Storage Commitment demonstration | **C** | — | |
| 31 | Kubernetes, Helm, microservices, advanced monitoring | **C** | — | |
| 32 | SMART on FHIR, comprehensive FHIR server | **C** | — | |
| 33 | Multi-hospital architecture, enterprise DR, production-scale storage | **C** | — | |
| 34 | Physical modality integration, live HMS, full DICOM MWL / MPPS | **C** | — | Constraints 2–5 |
| 35 | Advanced OHIF customizations | **C** | — | |

## 2. Release A-minimal option (pending owner choice, D-025 / Q-08)
At 10 h/week, full Release A is estimated at 29–44 weeks. **Release A-minimal** moves the following items to Release B:
- the manual-completeness **UI**: the API remains, and the technician confirms through an admin API call or script
- the audit review **UI** (FR-AUD-004 stays as an API only)
- the admin dashboard (FR-ADM-002); the health endpoint remains
- the re-evaluate and unlink reconciliation actions (FR-REC-015 unlink part, FR-REC-017)
- dry-run (FR-SIM-012)

The estimated saving is about 70–115 h. Identity, security, completeness and duplicate handling are **not** reduced in either option.

## 3. Explicit non-goals (all releases)
- Clinical or diagnostic use, AI diagnosis, decision support
- Any regulatory compliance claim (FDA, CE/MDR, CDSCO, HIPAA, DPDP, NABH) or "production-ready" claim
- Real patient data; connection to hospital networks, modalities, Practo Insta HMS or Medsynapse
- Paid or enterprise software
- Running on employer-owned equipment without authorization

## 4. Items removed from the original concept
- "Scoped FHIR APIs" as part of v0.1.0: **moved** to Release B, not removed.
- An implied 13-phase waterfall with security and testing at the end: **replaced** by continuous security and testing (roadmap).
- Nothing else has been removed outright. All other original features are placed in A, B or C above.
