# Test Strategy and Planned Test Catalogue

| Field | Value |
|---|---|
| Work package | WP-12 |
| Status | **Planned.** No test has been written or executed. No result is claimed. |

## 1. Test levels and approach

| Level | Scope | Tooling (planned) | Environment | When |
|---|---|---|---|---|
| Python unit | Simulator validation, tag application, UID remap, outcome classification, manifest | pytest (+ coverage) | Local / CI, synthetic files generated in a temporary directory | P4–P5 |
| Java unit | Matching rules (decision table), state machines, authorization policies, gateway path and URL logic | JUnit 5, AssertJ, parameterized tests | Local / CI | P6–P9 |
| DICOM protocol integration | C-ECHO and C-STORE against a real Orthanc: accept/reject, duplicates, aborts, malformed objects | pytest + Orthanc container (Testcontainers-python or compose) | Local WSL / CI | P4–P5 |
| Metadata consistency | Tag diff before vs after preparation and vs Orthanc-stored tags | pytest | Same | P5 |
| Backend integration | Ingestion against real Orthanc + PostgreSQL; restart and fault injection | JUnit + Testcontainers | Local WSL / CI | P6–P7 |
| API | Endpoint × role matrix, validation, error formats | Spring MockMvc / REST-assured | CI | P6–P9 |
| Security | Authorization matrix, gateway attacks, headers, CSRF, lockout, port exposure, secret scan, dependency scan | JUnit, scripted curl checks, CI scanners | Local / CI | P6–P10 |
| FHIR | Resource validation, references, unsupported operations | HAPI FhirValidator in JUnit | CI | P11 |
| End-to-end | 4 critical journeys | Playwright (Chromium, 1 worker) | Local demo profile | P9–P10 |
| Resource utilization | Memory, CPU, disk, latency | typeperf, docker stats, browser timing | **Target machine only** | P3, P8, P10 |
| Backup & recovery | Backup, wipe, restore, sweep | Scripts | Local | P10 |
| Manual verification | Visual image sanity, dataset pixel review, independent code review | Checklists | Local | P4, P5, P7, P8, P10 |

**Evidence rules:**
- Every executed test run records the command, commit hash, date, environment and raw output location (AI_VERIFICATION_POLICY §5).
- A test counts as passed only if it is reproducible from the recorded command.

**Data rules:**
- Tests use only generated synthetic data.
- CI never downloads public datasets.

## 2. Planned test catalogue
Types: U = unit, I = integration, S = security, E = E2E, R = resource, M = manual. "Neg" marks a negative scenario.

### 2.1 Simulator (Python)
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-SIM-01 | Rejects non-DICOM and missing-required-tag files; no association opened (Neg) | U | FR-SIM-003 |
| TC-SIM-02 | Applies identity values only to the defined tag set | U | FR-SIM-004 |
| TC-SIM-03 | UID remap consistency (series, SOP uniqueness, FoR, internal references) | U | FR-SIM-005 |
| TC-SIM-04 | Pixel Data hash and geometry unchanged; no silent transcoding | U | FR-SIM-006 |
| TC-SIM-05 | Outcome classification and exit codes for success, warning, failure, none, abort (Neg) | U | FR-SIM-007, 008 |
| TC-SIM-06 | Manifest content and schema; local write; retry when the API is down | U | FR-SIM-009 |
| TC-SIM-07 | Modality profile mismatch rejected (Neg) | U | FR-SIM-011 |
| TC-SIM-08 | Dry-run produces diff and manifest without network | U | FR-SIM-012 |

### 2.2 DICOM protocol integration
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-DCM-01 | C-ECHO success; failure reason on a stopped server | I | FR-SIM-002 |
| TC-DCM-02 | C-STORE of CT, MR and DX synthetic studies; Orthanc counts equal the sent counts | I | FR-SIM-001 |
| TC-DCM-03 | Stored tags in Orthanc equal the prepared tags (identity, UIDs, geometry) | I | FR-SIM-004 … 006 |
| TC-DCM-04 | Duplicate retransmission: Orthanc instance count unchanged; observed status recorded (V-02) (Neg) | I | FR-SIM-010, FR-PACS-011 |
| TC-DCM-05 | Unsupported transfer syntax or rejected presentation context reported as failure (Neg) | I | FR-SIM-006, 008 |
| TC-DCM-06 | `--abort-after N` interrupted association: N stored, the rest NOT_SENT, exit code 1 (Neg) | I | FR-SIM-008, 010 |
| TC-DCM-07 | Malformed DICOM object (bypassing simulator validation) handled by Orthanc without corruption; behaviour recorded (Neg) | I | FR-SIM-003, T-11 |
| TC-DCM-08 | Unknown calling AET and wrong called AET rejected (Neg) | I/S | FR-SEC-013 |

### 2.3 Identity matching (Java unit)
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-MAT-01 | Exact match, with and without DICOM demographics (D1, D2) | U | FR-REC-002, 008 |
| TC-MAT-02 | Wrong patient identifier → UNMATCHED / UNKNOWN_PATIENT (D3) (Neg) | U | FR-REC-004 |
| TC-MAT-03 | Missing issuer → UNMATCHED / MISSING_ISSUER (D5) (Neg) | U | FR-REC-003 |
| TC-MAT-04 | Different issuer → UNMATCHED (D6) (Neg) | U | FR-REC-002 |
| TC-MAT-05 | Accession of another patient's order → CONFLICT (D4, D12) (Neg) | U | FR-REC-005 |
| TC-MAT-06 | Missing or unknown accession → UNMATCHED (D10, D11) (Neg) | U | FR-REC-006, 007 |
| TC-MAT-07 | Demographic mismatch incl. invalid date → CONFLICT (D13–D16) (Neg) | U | FR-REC-008 |
| TC-MAT-08 | Modality mismatch → CONFLICT (D17) (Neg) | U | FR-REC-009 |
| TC-MAT-09 | Cancelled or already-linked order → CONFLICT (D18, D19) (Neg) | U | FR-REC-010 |
| TC-MAT-10 | Intra-study inconsistency → CONFLICT, unlink if previously matched (D20) (Neg) | U/I | FR-REC-001, 011 |
| TC-MAT-11 | Normalization: case sensitivity, trailing padding (D7, D8) | U | FR-REC-002 |
| TC-MAT-12 | Exhaustive decision table D1–D24 parameterized; decision record completeness | U | FR-REC-001 … 011, 016 |

### 2.4 Reconciliation
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-REC-01 | Manual link with reason → MATCHED (MANUAL), indicator, audit | I | FR-REC-014, 016 |
| TC-REC-02 | Manual link rejected when order patient ≠ chosen patient or modality differs (Neg) | I | FR-REC-014 |
| TC-REC-03 | Unlink blocked when a FINAL report exists (Neg) | I | FR-REC-015 |
| TC-REC-04 | Reject / quarantine → REJECTED, hidden | I | FR-REC-015 |
| TC-REC-05 | Non-admin reconciliation attempts → 403 (Neg) | S | FR-REC-014, FR-SEC-003 |
| TC-REC-06 | Manual re-evaluation after late registration; no automatic linking | I | FR-REC-017, 013, 012 |

### 2.5 Ingestion and completeness
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-ING-01 | Change replay idempotency (full replay ×2) (Neg: duplicate events) | I | FR-PACS-003, NFR-REL-001 |
| TC-ING-02 | Atomic checkpoint: fault after effects, before commit | I | FR-PACS-002 |
| TC-ING-03 | Manifest complete → COMPLETE; counts and attributes correct | I | FR-PACS-004 … 007 |
| TC-ING-04 | No manifest + StableStudy → AWAITING_VERIFICATION only; manual confirmation audited (Neg) | I | FR-PACS-008 |
| TC-ING-05 | Partial transmission and missing series → INCOMPLETE after grace (Neg: incomplete study) | I | FR-PACS-009 |
| TC-ING-06 | Retransmission of missing instances → COMPLETE | I | FR-PACS-010 |
| TC-ING-07 | Duplicate instance no-op; unexpected instance after COMPLETE flags the study | I | FR-PACS-011 |
| TC-ING-08 | SOP UID collision across studies → CONFLICT (Neg) | I | FR-PACS-012 |
| TC-ING-09 | Study UID under two Patient IDs → CONFLICT (Neg) | I | FR-PACS-013 |
| TC-ING-10 | Backend killed at 50% of ingestion and restarted → consistent (Neg) | I | NFR-REL-002, FR-PACS-014 |
| TC-ING-11 | Orthanc unavailable / restarted → backoff, DEGRADED, resume (Neg) | I | FR-PACS-015, NFR-REL-003 |
| TC-ING-12 | PostgreSQL unavailable → DOWN, 503 on writes, resume (Neg) | I | NFR-REL-004 |
| TC-ING-13 | Sweep: missing-in-PACS and unknown-in-DB detection; checkpoint regression | I | FR-PACS-014 |
| TC-ING-14 | Manifest API validation, authentication and idempotency (Neg) | I/S | FR-PACS-006, FR-SIM-009 |

### 2.6 Security
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-SEC-01 | Unauthenticated API and gateway requests → 401; cookie flags | S | FR-SEC-001 |
| TC-SEC-02 | Endpoint × role matrix (P01–P23) parameterized | S | FR-SEC-003, 004, 008 |
| TC-SEC-03 | Unauthorized viewer access (another doctor's study; unmatched study) → 404, identical to nonexistent; audited (Neg) | S | FR-VIEW-003, 005, FR-REC-012 |
| TC-SEC-04 | Direct Orthanc HTTP access from the host or LAN fails; Orthanc REST requires authentication internally (Neg) | S | FR-SEC-012, 014, FR-VIEW-002 |
| TC-SEC-05 | Unscoped QIDO, STOW, DELETE, WADO-URI, path traversal on the gateway denied (Neg: direct DICOMweb access) | S | FR-VIEW-004 |
| TC-SEC-06 | Cross-patient UID manipulation (path splice of series or instance UIDs) denied (Neg) | S | FR-VIEW-003, FR-SEC-004 |
| TC-SEC-07 | Brute-force lockout; password hash format; bootstrap admin forced change | S | FR-SEC-002, 005, 007 |
| TC-SEC-08 | Session timeout, logout invalidation, CSRF required | S | FR-SEC-006, 009 |
| TC-SEC-09 | SQL injection and XSS payloads inert; security headers present | S | FR-SEC-010, 011 |
| TC-SEC-10 | Secret scan of the repo and history; dependency scan executed in CI | S | FR-SEC-015, 017, 007 |
| TC-SEC-11 | Audit table UPDATE/DELETE denied for the application role; audit failure rolls back the operation | S | FR-AUD-003, 005 |
| TC-SEC-12 | Log scan: no names, DOBs, passwords or tokens | S | NFR-PRIV-003, FR-AUD-002 |
| TC-SEC-13 | DICOMweb responses contain no internal Orthanc URLs | S | FR-VIEW-006 |
| TC-SEC-14 | Published ports bound to 127.0.0.1 only; PostgreSQL and Orthanc HTTP unpublished | S | FR-SEC-013, 016 |

### 2.7 Reports
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-RPT-01 | Radiologist creates a draft for an AVAILABLE study only; one active draft; non-author edit denied | I | FR-RPT-001 … 003 |
| TC-RPT-02 | Finalize validation; FINAL immutable (409); order → REPORTED | I | FR-RPT-004, 005 |
| TC-RPT-03 | Referring doctor sees own FINAL only; drafts hidden | S | FR-RPT-006 |
| TC-RPT-04 | Optimistic locking on concurrent saves | I | FR-RPT-008 |

### 2.8 Patient, order and admin API
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-API-01 | Patient registration validation, duplicate (ID, issuer) 409, search, admin-only edit | I | FR-PAT-001 … 005 |
| TC-API-02 | Order creation validation, accession uniqueness | I | FR-ORD-001, 002 |
| TC-API-03 | Order lifecycle valid and invalid transitions; cancel rules | U/I | FR-ORD-003, 004 |
| TC-API-04 | Worklists filter and job-file content | I | FR-ORD-005, FR-PAT-004 |
| TC-API-05 | Health endpoint states; exam catalogue seeded | I | FR-ADM-001, 003 |
| TC-API-06 | Audit query filters, pagination, admin only; event catalogue coverage | I | FR-AUD-001, 002, 004 |

### 2.9 FHIR (Release B)
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-FHIR-01 | Patient read and search valid per validator | U/I | FR-FHIR-001, 002, 006 |
| TC-FHIR-02 | ImagingStudy mapping (UID urn:oid, counts) valid | U/I | FR-FHIR-003, 005, 006 |
| TC-FHIR-03 | DiagnosticReport final only; references resolve | U/I | FR-FHIR-004, 005 |
| TC-FHIR-04 | Unsupported interactions → 405 + OperationOutcome; malformed parameters → 400 (Neg) | I | FR-FHIR-007, 009 |
| TC-FHIR-05 | Unauthenticated → 401; unmatched data not exposed (Neg) | S | FR-FHIR-008 |
| TC-FHIR-06 | Invalid FHIR resource detected by the validator (deliberately broken fixtures) (Neg) | U | FR-FHIR-006 |
| TC-FHIR-07 | CapabilityStatement matches implementation | I | FR-FHIR-007 |

### 2.10 End-to-end
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-E2E-01 | Ravi Kumar happy path: register → order → send → AVAILABLE → view → report → referrer review | E | BR-001 (multiple) |
| TC-E2E-02 | Missing issuer → queue → manual link → view | E | FR-REC-013, 014 |
| TC-E2E-03 | Referring doctor restricted to own orders in the UI and viewer | E | FR-RPT-006, FR-VIEW-003 |
| TC-E2E-04 | Disclaimers on all routes, including the viewer | E | NFR-PRIV-004, FR-VIEW-007, FR-RPT-002 |

### 2.11 Resource utilization (target machine)
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-RES-01 | Idle and per-profile memory baseline | R | NFR-DEP-002 |
| TC-RES-02 | Peak memory during CT ingest and view | R | NFR-DEP-002 |
| TC-RES-03 | Ingestion duration (5 runs) | R | NFR-PERF-001, 004 |
| TC-RES-04 | First-image latency (5 cold runs) | R | NFR-PERF-002 |
| TC-RES-05 | API p95 latency with seeded data | R | NFR-PERF-003 |
| TC-RES-06 | Behaviour under memory pressure (Neg) | R | NFR-DEP-002, T-20 |
| TC-RES-07 | Storage exhaustion: cap reached → C-STORE rejected, no recycling, health shows it (Neg) | R/S | FR-SEC-018, FR-ADM-001 |

### 2.12 Backup, deployment, privacy, manual
| ID | Title | Type | Requirements |
|---|---|---|---|
| TC-BKP-01 | Backup → wipe → restore → sweep shows zero drift | I | NFR-DEP-005 |
| TC-BKP-02 | Demo reset returns a seeded state | I | NFR-DEP-006 |
| TC-DEP-01 | Clean-clone reproduction following the README | M | NFR-DEP-003, 004 |
| TC-DEP-02 | Compose profiles start healthy; memory limits applied | I | NFR-DEP-001, 002 |
| TC-DEP-03 | Demo repeatability ×5 | E | NFR-REL-005 |
| TC-PRIV-01 | CI blocks `.dcm` or DICM-magic file commits (Neg) | S | NFR-PRIV-002 |
| TC-PRIV-02 | Synthetic dataset tag audit (markers present, no real-looking identifiers, no private tags) | U | NFR-PRIV-001, 005 |
| TC-MAN-01 | Manual visual sanity of each synthetic series in OHIF (orientation, windowing) | M | V-14, FR-SIM-006 |
| TC-MAN-02 | Pixel and burned-in review for any public dataset | M | NFR-PRIV-001 |
| TC-MAN-03 | Independent review checklist for critical modules (matching, ingestion, gateway, security config, simulator UID/tag handling) | M | NFR-MAIN-005, BR-017 |

**Planned test case count: 100.**
- TC-SIM 8, TC-DCM 8, TC-MAT 12, TC-REC 6, TC-ING 14, TC-SEC 14, TC-RPT 4, TC-API 6, TC-FHIR 7, TC-E2E 4, TC-RES 7, TC-BKP 2, TC-DEP 3, TC-PRIV 2, TC-MAN 3.

## 3. Entry and exit criteria
- **Entry** (per phase): requirements for the phase are approved, and the test cases are listed in the traceability matrix.
- **Exit** (per phase):
  - All planned tests for the phase are executed, with recorded evidence.
  - No open "Must" defects.
  - Coverage thresholds are met (NFR-MAIN-002).
  - The independent review is done for critical modules.

## 4. Mandatory negative scenarios (brief §WP-12)

| # | Scenario | Planned test(s) |
|---|---|---|
| 1 | Wrong patient identifier | TC-MAT-02 |
| 2 | Missing identifier issuer | TC-MAT-03, TC-E2E-02 |
| 3 | Accession number conflict | TC-MAT-05 |
| 4 | Duplicate DICOM object | TC-DCM-04, TC-ING-01, TC-ING-07 |
| 5 | Conflicting SOP Instance UID | TC-ING-08 |
| 6 | Interrupted DICOM transmission | TC-DCM-06, TC-ING-05 |
| 7 | Incomplete study | TC-ING-04, TC-ING-05 |
| 8 | Orthanc unavailable | TC-ING-11 |
| 9 | PostgreSQL unavailable | TC-ING-12 |
| 10 | Unauthorized viewer access | TC-SEC-03 |
| 11 | Direct DICOMweb access attempt | TC-SEC-04, TC-SEC-05 |
| 12 | Cross-patient access attempt | TC-SEC-06, TC-E2E-03 |
| 13 | Invalid FHIR resource | TC-FHIR-06 (Release B) |
| 14 | Malformed DICOM object | TC-DCM-07, TC-SIM-01 |
| 15 | Storage exhaustion | TC-RES-07 |
| 16 | Restart during study ingestion | TC-ING-10 |

None of these tests has been executed.
