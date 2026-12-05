# Risk Register

| Field | Value |
|---|---|
| Work package | WP-13 |
| Scales | Probability / Impact: L (1), M (2), H (3). Severity = P × I: 1–2 Low, 3–4 Medium, 6–9 High. |
| Risk owner | "Owner" = project owner. The engineering assistant proposes mitigations; the owner accepts them. |
| Status | All risks are **Open** at Phase 1 unless stated otherwise |

| ID | Description | Category | P | I | Sev | Mitigation | Contingency | Owner | Related reqs | Verification | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|
| R-01 | 8 GB RAM is insufficient for the stack, IDE and viewer | Hardware | M | H | 6 High | Docker Engine in WSL2; caps; profiles; small datasets; sequential startup | Fallback ladder (HARDWARE_RESOURCE_PLAN §7); 16 GB upgrade | Owner | NFR-DEP-002, NFR-PERF-* | TC-RES-01 … 06 (P3, P10) | Open |
| R-02 | Scope creep (features, UI polish, résumé-driven tech) | Scope | H | M | 6 High | Release A/B/C matrix; decision register for changes; no unnecessary libraries | Freeze features; Release A-minimal | Owner | SCOPE_AND_MVP_MATRIX | Phase gate review | Open |
| R-03 | Incorrect patient association | Patient safety (simulated) / integrity | M | H | 6 High | Exact rules; conflicts; no fuzzy matching; decision-table tests; independent review | Unlink and reject flows; audit trail | Owner | FR-REC-*, FR-PACS-012/013 | TC-MAT-*, TC-REC-*, TC-MAN-03 | Open |
| R-04 | Dataset privacy breach (real PHI, burned-in text) | Privacy | L | H | 3 Med | Synthetic-first; approval and review process; Git guard | Remove data; rewrite history; disclose | Owner | NFR-PRIV-* | TC-PRIV-*, TC-MAN-02 | Open |
| R-05 | Orthanc or DICOMweb exposed without authorization | Security | M | H | 6 High | Unpublished port; gateway; localhost binding; tests before the viewer demo | Disable the viewer profile until fixed | Owner | FR-SEC-012 … 016, FR-VIEW-* | TC-SEC-03 … 06, 13, 14 | Open |
| R-06 | FHIR library or version incompatibility (HAPI vs Spring Boot 3 / Java 21) | Technical | M | M | 4 Med | Pin versions after checking release notes (V-09); plain server only | Reduce to Patient + ImagingStudy; defer | Owner | FR-FHIR-* | V-09 check, TC-FHIR-* | Open |
| R-07 | Overclaiming (clinical, regulatory, readiness) damages credibility | Reputation | M | H | 6 High | Disclaimers; wording rules (AI_VERIFICATION_POLICY §1) | Correct the public materials | Owner | NFR-PRIV-004, BR-016 | Document review at each gate | Open |
| R-08 | AI-generated code defects accepted unknowingly | Quality | H | H | 9 High | Owner review; cross-AI review; tests first for critical modules; evidence | Revert; add regression tests | Owner | NFR-MAIN-002, 005 | TC-MAN-03; coverage | Open |
| R-09 | Schedule overrun at 10 h/week (Release A 29–44 weeks, estimate) | Schedule | H | M | 6 High | Effort-based planning; Release A-minimal option; re-estimation at gates | Cut Release B; extend | Owner | DEVELOPMENT_ROADMAP | Hours tracking | Open |
| R-10 | Third-party licensing obligations misunderstood (GPL/AGPL Orthanc, dataset licences) | Legal | L | M | 2 Low | License register; unmodified containers; no dataset redistribution | Replace the component or dataset | Owner | DATASET_AND_LICENSE_REGISTER | V-13 | Open |
| R-11 | Same SOP UID with different content is silently dropped by Orthanc and not detectable | Data integrity | L | M | 2 Low | Documented limitation; manifest hashes | Release B MD5 comparison | Owner | FR-PACS-011 | TC-DCM-04 (behaviour observed) | Open (accepted for MVP) |
| R-12 | Data inconsistency between Orthanc and PostgreSQL | Data integrity | M | H | 6 High | Atomic checkpoint; idempotency; sweep; paired backups | Rebuild references from Orthanc via the sweep | Owner | FR-PACS-002, 014; NFR-DEP-005 | TC-ING-02, 10 … 13; TC-BKP-01 | Open |
| R-13 | Orthanc behaves differently from documented assumptions (duplicates, IDs, change log, storage mode) | Technical | M | M | 4 Med | Verify V-02 … V-06 in P4 before building on them | Adjust design; decision register update | Owner | FR-PACS-* | ORTHANC_BEHAVIOUR_NOTES (P4) | Open |
| R-14 | Synthetic DICOM is invalid or doesn't render in OHIF | Technical | M | M | 4 Med | dciodvfy; follow IOD modules; early P4 check | Use a licensed public dataset subset | Owner | NFR-PRIV-005, FR-SIM-006 | V-14, TC-MAN-01 | Open |
| R-15 | UID remapping or tag application bugs corrupt relationships | Technical | M | H | 6 High | Tag-diff tests; independent review | Fix + regression test | Owner | FR-SIM-004 … 006 | TC-SIM-02 … 04, TC-DCM-03 | Open |
| R-16 | OHIF configuration complexity (data source, CSP, cookie authentication, study URL) | Technical | M | M | 4 Med | Pinned release; config only; V-08 spike early in P8 | Simpler OHIF mode; extended timebox | Owner | FR-VIEW-001 … 004 | V-08 | Open |
| R-17 | Gateway proxying of pixel data is slow or memory-heavy | Performance | M | M | 4 Med | Streaming proxy (no buffering); measure | Option B: nginx auth_request (TECHNOLOGY_ASSESSMENT §2) | Owner | FR-VIEW-*, NFR-PERF-002 | TC-RES-04 | Open |
| R-18 | Dependency compatibility (pydicom/pynetdicom majors, Spring Boot/Flyway/PostgreSQL, Testcontainers on WSL) | Technical | M | M | 4 Med | Pin and lock; verify V-01, V-10, V-12 | Downgrade to a known-good set | Owner | NFR-DEP-004 | V-items | Open |
| R-19 | Completeness design does not reflect real modality behaviour (manifest is simulator-specific) | Credibility | M | L | 2 Low | Label it clearly; document MPPS and Storage Commitment; manual confirmation path for no-manifest studies | Release C Storage Commitment demo | Owner | FR-PACS-007, 008 | Document review | Open |
| R-20 | Unreliable live demonstration | Reputation | M | H | 6 High | 5× repeatability gate; demo reset; health check before the demo; recorded backup video | Use the recorded demo | Owner | NFR-REL-005, NFR-DEP-006 | TC-DEP-03 | Open |
| R-21 | Fabricated or unreproducible evidence (AI hallucinated results) | Integrity | M | H | 6 High | Evidence rules (raw output, commands, commit hash); PM spot re-runs | Retract the claim; re-run | Owner | NFR-MAIN-005 | Evidence audit at each gate | Open |
| R-22 | The missing full PM review hides findings not in this register | Process | M | M | 4 Med | Owner supplies the review; re-map | Phase 1 addendum | Owner | All | PMF-00 | Open |
| R-23 | Single developer: fatigue, knowledge concentration, long gaps between sessions | Resourcing | M | M | 4 Med | Small phases; docs-as-you-go; status file | Pause and resume using PROJECT_STATUS | Owner | — | — | Open |
| R-24 | Known vulnerabilities in dependencies or images | Security | M | M | 4 Med | CI scanning; pinned, patched versions | Upgrade or replace; document as a known issue | Owner | FR-SEC-017 | CI scan evidence | Open |
| R-25 | Windows / WSL / Docker environment instability (updates, VM disk growth) | Environment | M | M | 4 Med | Documented setup; `wsl --shutdown` routine; disk compaction notes | Rebuild the environment from the docs | Owner | NFR-DEP-003 | TC-DEP-01 | Open |

**Count: 25 risks.** Tally by severity score:
- High (6–9): R-01, R-02, R-03, R-05, R-07, R-08, R-09, R-12, R-15, R-20, R-21 → **11**
- Medium (3–4): R-04, R-06, R-13, R-14, R-16, R-17, R-18, R-22, R-23, R-24, R-25 → **11**
- Low (1–2): R-10, R-11, R-19 → **3**
