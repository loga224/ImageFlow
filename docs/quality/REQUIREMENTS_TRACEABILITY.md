# Requirements Traceability Matrix (RTM)

| Field | Value |
|---|---|
| Status | Phase 1 baseline. **Verification status of every row: "Planned".** No requirement is implemented, tested or verified. |
| Status vocabulary | Planned → Implemented → Unit-tested → Integration-tested → Verified (see AI_VERIFICATION_POLICY §3) |
| Phase key | P2 … P13 per [DEVELOPMENT_ROADMAP](../planning/DEVELOPMENT_ROADMAP.md) |
| Priority | M/S/C (MoSCoW) + release (A/B) |

## 1. Business → software requirement summary

| BR | Software requirements |
|---|---|
| BR-001 | FR-SIM-001, FR-PACS-007, FR-VIEW-001, FR-RPT-004, FR-RPT-006; TC-E2E-01 |
| BR-002 | FR-SIM-001 … 012 |
| BR-003 | FR-PAT-001 … 005, FR-ORD-001 … 005, FR-ADM-003 |
| BR-004 | FR-PACS-001 … 015 |
| BR-005 | FR-REC-001 … 012, 016, FR-PACS-012, 013 |
| BR-006 | FR-REC-013 … 017 |
| BR-007 | FR-VIEW-001 … 008 |
| BR-008 | FR-RPT-001 … 005, 007, 008 |
| BR-009 | FR-RPT-006, FR-VIEW-003 |
| BR-010 | FR-SEC-001 … 018 |
| BR-011 | FR-AUD-001 … 005 |
| BR-012 | FR-ADM-001, 002 |
| BR-013 | FR-FHIR-001 … 009 |
| BR-014 | NFR-PERF-001 … 004, NFR-DEP-001 … 004 |
| BR-015 | NFR-PRIV-001 … 003, 005 |
| BR-016 | NFR-PRIV-004, FR-VIEW-007, FR-RPT-002 |
| BR-017 | NFR-MAIN-001 … 005 |
| BR-018 | NFR-REL-001 … 005, NFR-DEP-005, 006, NFR-COMP-001 |

## 2. Full matrix

| BR | Requirement | Use case | Acceptance | Planned tests | Phase | Pri | Status |
|---|---|---|---|---|---|---|---|
| BR-002 | FR-SIM-001 | UC-04 | AC-SIM-001 | TC-DCM-02 | P5 | M/A | Planned |
| BR-002 | FR-SIM-002 | UC-03 | AC-SIM-002 | TC-DCM-01 | P5 | M/A | Planned |
| BR-002 | FR-SIM-003 | UC-04 | AC-SIM-003 | TC-SIM-01, TC-DCM-07 | P5 | M/A | Planned |
| BR-002 | FR-SIM-004 | UC-04 | AC-SIM-004 | TC-SIM-02, TC-DCM-03 | P5 | M/A | Planned |
| BR-002 | FR-SIM-005 | UC-04 | AC-SIM-005 | TC-SIM-03, TC-DCM-03 | P5 | M/A | Planned |
| BR-002 | FR-SIM-006 | UC-04 | AC-SIM-006 | TC-SIM-04, TC-DCM-03, TC-DCM-05, TC-MAN-01 | P5 | M/A | Planned |
| BR-002 | FR-SIM-007 | UC-04, UC-05 | AC-SIM-007 | TC-SIM-05 | P5 | M/A | Planned |
| BR-002 | FR-SIM-008 | UC-04, UC-05 | AC-SIM-008 | TC-SIM-05, TC-DCM-05, TC-DCM-06 | P5 | M/A | Planned |
| BR-002, BR-004 | FR-SIM-009 | UC-04, UC-05 | AC-SIM-009 | TC-SIM-06, TC-ING-14 | P5 | M/A | Planned |
| BR-002 | FR-SIM-010 | UC-05, UC-06 | AC-SIM-010 | TC-DCM-04, TC-DCM-06 | P5 | M/A | Planned |
| BR-002 | FR-SIM-011 | UC-04 | AC-SIM-011 | TC-SIM-07 | P5 | M/A | Planned |
| BR-002 | FR-SIM-012 | UC-04 | AC-SIM-012 | TC-SIM-08 | P5 | S/A | Planned |
| BR-003 | FR-PAT-001 | UC-01 | AC-PAT-001 | TC-API-01 | P7 | M/A | Planned |
| BR-003 | FR-PAT-002 | UC-01 | AC-PAT-002 | TC-API-01 | P7 | M/A | Planned |
| BR-003 | FR-PAT-003 | UC-01 | AC-PAT-003 | TC-API-01 | P7 | M/A | Planned |
| BR-003 | FR-PAT-004 | UC-01, UC-08 | AC-PAT-004 | TC-API-04 | P7 | M/A | Planned |
| BR-003 | FR-PAT-005 | UC-01 | AC-PAT-005 | TC-API-01, TC-SEC-02 | P7 | M/A | Planned |
| BR-003 | FR-ORD-001 | UC-02 | AC-ORD-001 | TC-API-02 | P7 | M/A | Planned |
| BR-003 | FR-ORD-002 | UC-02 | AC-ORD-002 | TC-API-02 | P7 | M/A | Planned |
| BR-003 | FR-ORD-003 | UC-08, UC-15 | AC-ORD-003 | TC-API-03 | P7 | M/A | Planned |
| BR-003 | FR-ORD-004 | UC-02 | AC-ORD-004 | TC-API-03 | P7 | M/A | Planned |
| BR-003 | FR-ORD-005 | UC-02, UC-04 | AC-ORD-005 | TC-API-04 | P7 | M/A | Planned |
| BR-004 | FR-PACS-001 | UC-07 | AC-PACS-001 | TC-ING-03, TC-RES-03 | P6 | M/A | Planned |
| BR-004 | FR-PACS-002 | UC-07, UC-19 | AC-PACS-002 | TC-ING-02 | P6 | M/A | Planned |
| BR-004 | FR-PACS-003 | UC-06, UC-07 | AC-PACS-003 | TC-ING-01 | P6 | M/A | Planned |
| BR-004 | FR-PACS-004 | UC-07 | AC-PACS-004 | TC-ING-03 | P6 | M/A | Planned |
| BR-004 | FR-PACS-005 | UC-07 | AC-PACS-005 | TC-ING-03 | P6 | M/A | Planned |
| BR-004 | FR-PACS-006 | UC-04 | AC-PACS-006 | TC-ING-14 | P6 | M/A | Planned |
| BR-004 | FR-PACS-007 | UC-07 | AC-PACS-007 | TC-ING-03 | P6 | M/A | Planned |
| BR-004 | FR-PACS-008 | UC-07 | AC-PACS-008 | TC-ING-04 | P6 | M/A | Planned |
| BR-004 | FR-PACS-009 | UC-05 | AC-PACS-009 | TC-ING-05 | P6 | M/A | Planned |
| BR-004 | FR-PACS-010 | UC-05 | AC-PACS-010 | TC-ING-06 | P6 | M/A | Planned |
| BR-004 | FR-PACS-011 | UC-06 | AC-PACS-011 | TC-ING-07, TC-DCM-04 | P6 | M/A | Planned |
| BR-004, BR-005 | FR-PACS-012 | UC-06, UC-10 | AC-PACS-012 | TC-ING-08 | P6 | M/A | Planned |
| BR-004, BR-005 | FR-PACS-013 | UC-10 | AC-PACS-013 | TC-ING-09 | P6 | M/A | Planned |
| BR-004 | FR-PACS-014 | UC-07, UC-19 | AC-PACS-014 | TC-ING-13, TC-ING-10 | P6 | M/A | Planned |
| BR-004 | FR-PACS-015 | UC-07, UC-19 | AC-PACS-015 | TC-ING-11 | P6 | M/A | Planned |
| BR-005 | FR-REC-001 | UC-08 | AC-REC-001 | TC-MAT-10, TC-MAT-12 | P7 | M/A | Planned |
| BR-005 | FR-REC-002 | UC-08 | AC-REC-002 | TC-MAT-01, TC-MAT-04, TC-MAT-11 | P7 | M/A | Planned |
| BR-005 | FR-REC-003 | UC-09 | AC-REC-003 | TC-MAT-03, TC-E2E-02 | P7 | M/A | Planned |
| BR-005 | FR-REC-004 | UC-09 | AC-REC-004 | TC-MAT-02 | P7 | M/A | Planned |
| BR-005 | FR-REC-005 | UC-10 | AC-REC-005 | TC-MAT-05 | P7 | M/A | Planned |
| BR-005 | FR-REC-006 | UC-09 | AC-REC-006 | TC-MAT-06 | P7 | M/A | Planned |
| BR-005 | FR-REC-007 | UC-09 | AC-REC-007 | TC-MAT-06 | P7 | M/A | Planned |
| BR-005 | FR-REC-008 | UC-08, UC-10 | AC-REC-008 | TC-MAT-01, TC-MAT-07 | P7 | M/A | Planned |
| BR-005 | FR-REC-009 | UC-10 | AC-REC-009 | TC-MAT-08 | P7 | M/A | Planned |
| BR-005 | FR-REC-010 | UC-10 | AC-REC-010 | TC-MAT-09 | P7 | M/A | Planned |
| BR-005 | FR-REC-011 | UC-10 | AC-REC-011 | TC-MAT-10 | P7 | M/A | Planned |
| BR-005 | FR-REC-012 | UC-09, UC-13 | AC-REC-012 | TC-SEC-03, TC-REC-06 | P7 | M/A | Planned |
| BR-006 | FR-REC-013 | UC-11 | AC-REC-013 | TC-REC-06, TC-E2E-02 | P7 | M/A | Planned |
| BR-006 | FR-REC-014 | UC-11 | AC-REC-014 | TC-REC-01, TC-REC-02, TC-REC-05 | P7 | M/A | Planned |
| BR-006 | FR-REC-015 | UC-11 | AC-REC-015 | TC-REC-03, TC-REC-04 | P7 | M/A | Planned |
| BR-005, BR-006 | FR-REC-016 | UC-08, UC-11 | AC-REC-016 | TC-MAT-12, TC-REC-01 | P7 | M/A | Planned |
| BR-006 | FR-REC-017 | UC-09, UC-11 | AC-REC-017 | TC-REC-06 | P7 | S/A | Planned |
| BR-007 | FR-VIEW-001 | UC-12 | AC-VIEW-001 | TC-E2E-01 | P8 | M/A | Planned |
| BR-007 | FR-VIEW-002 | UC-12, UC-13 | AC-VIEW-002 | TC-SEC-04 | P8 | M/A | Planned |
| BR-007, BR-010 | FR-VIEW-003 | UC-12, UC-13, UC-16 | AC-VIEW-003 | TC-SEC-03, TC-SEC-06, TC-E2E-03 | P8 | M/A | Planned |
| BR-007, BR-010 | FR-VIEW-004 | UC-13 | AC-VIEW-004 | TC-SEC-05 | P8 | M/A | Planned |
| BR-007, BR-010 | FR-VIEW-005 | UC-13 | AC-VIEW-005 | TC-SEC-03 | P8 | M/A | Planned |
| BR-007 | FR-VIEW-006 | UC-12 | AC-VIEW-006 | TC-SEC-13 | P8 | M/A | Planned |
| BR-016 | FR-VIEW-007 | UC-12 | AC-VIEW-007 | TC-E2E-04 | P8 | M/A | Planned |
| BR-007, BR-011 | FR-VIEW-008 | UC-12 | AC-VIEW-008 | TC-API-06 | P8 | M/A | Planned |
| BR-008 | FR-RPT-001 | UC-14 | AC-RPT-001 | TC-RPT-01 | P9 | M/A | Planned |
| BR-008, BR-016 | FR-RPT-002 | UC-14 | AC-RPT-002 | TC-RPT-01, TC-E2E-04 | P9 | M/A | Planned |
| BR-008 | FR-RPT-003 | UC-14 | AC-RPT-003 | TC-RPT-01 | P9 | M/A | Planned |
| BR-008 | FR-RPT-004 | UC-15 | AC-RPT-004 | TC-RPT-02 | P9 | M/A | Planned |
| BR-008 | FR-RPT-005 | UC-15 | AC-RPT-005 | TC-RPT-02 | P9 | M/A | Planned |
| BR-009 | FR-RPT-006 | UC-16 | AC-RPT-006 | TC-RPT-03, TC-E2E-03 | P9 | M/A | Planned |
| BR-008 | FR-RPT-007 | UC-15 | AC-RPT-007 | (to be defined in P12) | P12 | S/B | Planned |
| BR-008 | FR-RPT-008 | UC-14 | AC-RPT-008 | TC-RPT-04 | P9 | S/A | Planned |
| BR-010 | FR-SEC-001 | UC-12, UC-13 | AC-SEC-001 | TC-SEC-01 | P6 | M/A | Planned |
| BR-010 | FR-SEC-002 | UC-01 | AC-SEC-002 | TC-SEC-07 | P6 | M/A | Planned |
| BR-010 | FR-SEC-003 | UC-13 | AC-SEC-003 | TC-SEC-02, TC-REC-05 | P6 | M/A | Planned |
| BR-010 | FR-SEC-004 | UC-13, UC-16 | AC-SEC-004 | TC-SEC-02, TC-SEC-06 | P6 | M/A | Planned |
| BR-010 | FR-SEC-005 | UC-13 | AC-SEC-005 | TC-SEC-07 | P6 | M/A | Planned |
| BR-010 | FR-SEC-006 | UC-12 | AC-SEC-006 | TC-SEC-08 | P6 | M/A | Planned |
| BR-010 | FR-SEC-007 | — | AC-SEC-007 | TC-SEC-07, TC-SEC-10 | P6 | M/A | Planned |
| BR-010 | FR-SEC-008 | UC-18 | AC-SEC-008 | TC-SEC-02 | P6 | M/A | Planned |
| BR-010 | FR-SEC-009 | UC-15 | AC-SEC-009 | TC-SEC-08 | P6 | M/A | Planned |
| BR-010 | FR-SEC-010 | UC-12 | AC-SEC-010 | TC-SEC-09 | P8 | S/A | Planned |
| BR-010 | FR-SEC-011 | UC-01, UC-14 | AC-SEC-011 | TC-SEC-09 | P6 | M/A | Planned |
| BR-010 | FR-SEC-012 | UC-13 | AC-SEC-012 | TC-SEC-04 | P4 | M/A | Planned |
| BR-010 | FR-SEC-013 | UC-03 | AC-SEC-013 | TC-DCM-08, TC-SEC-14 | P4 | M/A | Planned |
| BR-010 | FR-SEC-014 | UC-13 | AC-SEC-014 | TC-SEC-04 | P4 | M/A | Planned |
| BR-010 | FR-SEC-015 | — | AC-SEC-015 | TC-SEC-10 | P2 | M/A | Planned |
| BR-010 | FR-SEC-016 | UC-13 | AC-SEC-016 | TC-SEC-14 | P4 | M/A | Planned |
| BR-010 | FR-SEC-017 | — | AC-SEC-017 | TC-SEC-10 | P2 | M/A | Planned |
| BR-010 | FR-SEC-018 | UC-19 | AC-SEC-018 | TC-RES-07 | P4 | M/A | Planned |
| BR-011 | FR-AUD-001 | UC-18 | AC-AUD-001 | TC-API-06 | P6 | M/A | Planned |
| BR-011 | FR-AUD-002 | UC-18 | AC-AUD-002 | TC-API-06, TC-SEC-12 | P6 | M/A | Planned |
| BR-011 | FR-AUD-003 | UC-18 | AC-AUD-003 | TC-SEC-11 | P6 | M/A | Planned |
| BR-011 | FR-AUD-004 | UC-18 | AC-AUD-004 | TC-API-06 | P9 | M/A | Planned |
| BR-011 | FR-AUD-005 | UC-18 | AC-AUD-005 | TC-SEC-11 | P6 | M/A | Planned |
| BR-012 | FR-ADM-001 | UC-19 | AC-ADM-001 | TC-API-05, TC-ING-11 | P6 | M/A | Planned |
| BR-012 | FR-ADM-002 | UC-19 | AC-ADM-002 | TC-API-05 | P9 | S/A | Planned |
| BR-003 | FR-ADM-003 | UC-02 | AC-ADM-003 | TC-API-05 | P7 | M/A | Planned |
| BR-013 | FR-FHIR-001 | UC-17 | AC-FHIR-001 | TC-FHIR-01 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-002 | UC-17 | AC-FHIR-002 | TC-FHIR-01 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-003 | UC-17 | AC-FHIR-003 | TC-FHIR-02 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-004 | UC-17 | AC-FHIR-004 | TC-FHIR-03 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-005 | UC-17 | AC-FHIR-005 | TC-FHIR-02, TC-FHIR-03 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-006 | UC-17 | AC-FHIR-006 | TC-FHIR-01, TC-FHIR-06 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-007 | UC-17 | AC-FHIR-007 | TC-FHIR-04, TC-FHIR-07 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-008 | UC-17 | AC-FHIR-008 | TC-FHIR-05 | P11 | M/B | Planned |
| BR-013 | FR-FHIR-009 | UC-17 | AC-FHIR-009 | TC-FHIR-04 | P11 | M/B | Planned |
| BR-014 | NFR-PERF-001 | UC-07 | AC-PERF-001 | TC-RES-03 | P10 | S/A | Planned |
| BR-014 | NFR-PERF-002 | UC-12 | AC-PERF-002 | TC-RES-04 | P8, P10 | S/A | Planned |
| BR-014 | NFR-PERF-003 | — | AC-PERF-003 | TC-RES-05 | P10 | S/A | Planned |
| BR-014 | NFR-PERF-004 | UC-07 | AC-PERF-004 | TC-RES-03 | P6 | M/A | Planned |
| BR-018 | NFR-REL-001 | UC-06 | AC-REL-001 | TC-ING-01 | P6 | M/A | Planned |
| BR-018 | NFR-REL-002 | UC-19 | AC-REL-002 | TC-ING-10 | P6 | M/A | Planned |
| BR-018 | NFR-REL-003 | UC-19 | AC-REL-003 | TC-ING-11 | P6 | M/A | Planned |
| BR-018 | NFR-REL-004 | UC-19 | AC-REL-004 | TC-ING-12 | P6 | M/A | Planned |
| BR-018 | NFR-REL-005 | — | AC-REL-005 | TC-DEP-03 | P10 | M/A | Planned |
| BR-015 | NFR-PRIV-001 | UC-04 | AC-PRIV-001 | TC-PRIV-02, TC-MAN-02 | P4 | M/A | Planned |
| BR-015 | NFR-PRIV-002 | — | AC-PRIV-002 | TC-PRIV-01 | P2 | M/A | Planned |
| BR-015 | NFR-PRIV-003 | — | AC-PRIV-003 | TC-SEC-12 | P6 | M/A | Planned |
| BR-016 | NFR-PRIV-004 | — | AC-PRIV-004 | TC-E2E-04 | P9 | M/A | Planned |
| BR-015 | NFR-PRIV-005 | UC-04 | AC-PRIV-005 | TC-PRIV-02 | P4 | M/A | Planned |
| BR-017 | NFR-MAIN-001 | — | AC-MAIN-001 | (architecture test, P6) | P6 | M/A | Planned |
| BR-017 | NFR-MAIN-002 | — | AC-MAIN-002 | (coverage report in CI) | P5–P10 | M/A | Planned |
| BR-017 | NFR-MAIN-003 | — | AC-MAIN-003 | (CI lint job) | P2–P10 | M/A | Planned |
| BR-017 | NFR-MAIN-004 | — | AC-MAIN-004 | TC-DEP-01 | P6 | M/A | Planned |
| BR-017 | NFR-MAIN-005 | — | AC-MAIN-005 | TC-MAN-03 | P2–P13 | M/A | Planned |
| BR-014 | NFR-DEP-001 | — | AC-DEP-001 | TC-DEP-02 | P6, P10 | M/A | Planned |
| BR-014 | NFR-DEP-002 | — | AC-DEP-002 | TC-DEP-02, TC-RES-01, TC-RES-02, TC-RES-06 | P3, P10 | M/A | Planned |
| BR-014 | NFR-DEP-003 | — | AC-DEP-003 | TC-DEP-01 | P10 | M/A | Planned |
| BR-014 | NFR-DEP-004 | — | AC-DEP-004 | TC-DEP-01 | P2–P10 | M/A | Planned |
| BR-018 | NFR-DEP-005 | UC-19 | AC-DEP-005 | TC-BKP-01 | P10 | M/A | Planned |
| BR-018 | NFR-DEP-006 | — | AC-DEP-006 | TC-BKP-02 | P10 | S/A | Planned |
| BR-018 | NFR-COMP-001 | UC-12 | AC-COMP-001 | TC-E2E-01 … 04 | P9, P10 | M/A | Planned |

## 3. Coverage notes (gaps found during Phase 1, to be closed later)
- **FR-RPT-007** (Release B) has no planned test yet. It will be defined in P12.
- **NFR-MAIN-001 … 003** are verified by CI jobs rather than catalogue test cases. Those jobs are defined in P2.
- **Rows with "—" in the use-case column** are cross-cutting or operational requirements with no user-facing use case. This is acceptable.
- **Every Release A "Must" requirement maps to at least one planned test case or CI check.** This was established by manual review in Phase 1 and is to be re-checked by script once the repository exists.
