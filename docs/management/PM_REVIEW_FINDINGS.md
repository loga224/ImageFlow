# Independent PM Review — Findings Register (PROVISIONAL)

| Field | Value |
|---|---|
| Work package | WP-01 |
| Review received | Score **52/100**, decision **REQUIRES MAJOR REVISION** (per the project brief) |
| **Limitation** | **The full review document was not provided.** Only the summary in the project brief §3, the five-stage roadmap mention (§WP-14) and the eight owner questions (§11) were available. Original finding IDs, original severities and the full wording are **unknown**. The owner chose to proceed with this provisional register on 2026-12-02. |
| Severity column | "Prov." = provisional severity assigned by engineering. **It is not the PM's rating.** It must be re-mapped when the full review is supplied. |
| Status vocabulary | Open · Proposed resolution · Pending owner approval · Pending implementation · Pending verification · Verified and closed · Deferred with justification |

> No finding is closed. A documented resolution is not an implemented or verified one.

| ID | Prov. severity | Original issue (as summarized in the brief) | Engineering impact | Proposed resolution | Requirements affected | Planned verification | Phase | Status | Remaining risk |
|---|---|---|---|---|---|---|---|---|---|
| PMF-00 | P0 (process) | The full review document is missing from the Phase 1 inputs | Findings may be missing or mis-rated; Phase 1 cannot be certified as having "analyzed the complete review" | Owner to supply the review; re-map PMF IDs and severities; add any missing findings | All | Side-by-side check of the review vs this register | P1 | **Open** | Unknown findings |
| PMF-01 | P1 | Excessive project scope | Infeasible on time and hardware; superficial result | Release A/B/C split; FHIR moved to B; Release A-minimal option | SCOPE_AND_MVP_MATRIX, D-001, D-025 | Owner approval; PM review | P1 | Pending owner approval (Q-01, Q-08) | Scope creep (R-02) |
| PMF-02 | P1 | Hardware limitations (8 GB) | OOM, unstable demos | Estimated budget; Docker Engine in WSL2; SQLite index; memory caps; profiles; measurement plan; fallback ladder | NFR-DEP-002, NFR-PERF-*, HARDWARE_RESOURCE_PLAN | TC-RES-01 … 07 on the target machine | P3, P10 | Pending owner approval (Q-11), then verification | Estimates may be wrong (R-01) |
| PMF-03 | P1 | Unrealistic development timeline | Missed expectations; rushed, unverified code | Effort ranges; re-estimation at gates; no promised dates; explicit 10 h/week reconciliation (29–44 weeks for Release A) | DEVELOPMENT_ROADMAP | Actual hours tracked per phase | All | Pending owner approval (Q-08) | Schedule overrun (R-09) |
| PMF-04 | P0 | Patient identity matching | Wrong-patient association: the highest-impact defect | Deterministic exact rules R0–R11; decision table D1–D24; conflict states; reconciliation with audit; no fuzzy matching | FR-REC-001 … 017, FR-PAT-002 | TC-MAT-01 … 12, TC-REC-01 … 06; independent review | P7 | Pending owner approval (Q-04), then implementation | Rule gaps or implementation defects (R-03) |
| PMF-05 | P1 | DICOM metadata consistency | Invalid objects; broken viewing; identity drift | Rules MC-1 … MC-10; UID remapping; pixel and geometry preservation; tag-diff tests; dciodvfy | FR-SIM-003 … 006, DICOM_REQUIREMENTS | TC-SIM-02 … 04, TC-DCM-03, TC-MAN-01 | P4–P5 | Pending implementation | Synthetic validity (R-14), remap bugs (R-15) |
| PMF-06 | P0 | Dataset privacy and de-identification | Real PHI exposure; licence breach | Synthetic-first; approval before download; metadata and pixel reviews; register; Git guard | NFR-PRIV-001, 002, 005; DATASET_SAFETY_POLICY | TC-PRIV-01, 02, TC-MAN-02 | P2, P4 | Pending owner approval (Q-03) | Public-dataset residual risk (R-04) |
| PMF-07 | P0 | Orthanc and OHIF security | Unauthenticated access to all images | Orthanc never published; imaging gateway with study-level authorization; localhost binding; AET allow-list; Orthanc REST auth; built from Phase 6/8, not at the end | FR-SEC-012 … 016, FR-VIEW-002 … 006 | TC-SEC-03 … 06, 13, 14 | P4, P6, P8 | Pending owner approval (Q-13) | Gateway defects (R-05) |
| PMF-08 | P1 | Study completeness detection | Partial studies shown as complete | Manifest-based completeness (simulator-specific, labelled); StableStudy → AWAITING_VERIFICATION only; grace period; INCOMPLETE; manual confirmation audited | FR-PACS-006 … 010 | TC-ING-03 … 06 | P6 | Pending owner approval (Q-12) | Real-modality behaviour differs (R-19) |
| PMF-09 | P1 | Duplicate DICOM handling | Duplicate records; silent overwrites | `OverwriteInstances=false`; idempotent upserts; collision detection; behaviour verification V-02/V-03 | FR-PACS-003, 011 … 013 | TC-DCM-04, TC-ING-01, 07 … 09 | P4, P6 | Pending implementation | Undetectable same-UID different content (R-11) |
| PMF-10 | P1 | Database consistency (Orthanc ↔ PostgreSQL) | Drift; orphaned references | Clear ownership; one-way sync; atomic checkpoint; sweep; MISSING_IN_PACS; paired backup and restore | DATA_OWNERSHIP, FR-PACS-002, 014, NFR-REL-*, NFR-DEP-005 | TC-ING-02, 10 … 13, TC-BKP-01 | P6, P10 | Pending implementation | R-12 |
| PMF-11 | P2 | FHIR implementation depth | A superficial, unvalidated API harms credibility | Release B; read-only; three resources; validator in tests; CapabilityStatement accuracy; explicit limitations | FR-FHIR-001 … 009, FHIR_SCOPE | TC-FHIR-01 … 07 | P11 | Pending owner approval (Q-02) | HAPI compatibility (R-06) |
| PMF-12 | P1 | AI-generated code verification | Hidden defects; fabricated claims | Status levels; evidence rules; independent cross-review of critical modules; phase report template | AI_VERIFICATION_POLICY, NFR-MAIN-005 | TC-MAN-03; evidence packs | All | Pending owner approval (Q-07) | AI reviewers share blind spots (R-08) |
| PMF-13 | P1 | Insufficient technical acceptance criteria | Untestable requirements | 131 requirements, each with an AC; 14 GWT criteria; 100 planned test cases; RTM | SRS, USER_STORIES, TEST_STRATEGY, RTM | PM review of Phase 1 | P1 | Proposed resolution (awaiting PM review) | Criteria may still be judged insufficient |
| PMF-14 | P2 | PM recommended a condensed five-stage roadmap (8–14 weeks) | Conflicts with 10 h/week capacity | 13 phases mapped to 5 stages; dependency reordering; effort reconciliation | DEVELOPMENT_ROADMAP | PM review | P1 | Pending owner approval (Q-08) | Mapping is provisional (PMF-00) |
| PMF-15 | P1 (question 1) | Maximum concurrent memory budget and sample study constraints | — | Proposed answer in OPEN_QUESTIONS §1 | NFR-DEP-002 | Phase 3 measurement | P3 | Pending owner approval + measurement | R-01 |
| PMF-16 | P1 (question 2) | Approved sample datasets and de-identification evidence | — | Synthetic-first; candidate register | NFR-PRIV-001 | TC-PRIV-02 | P4 | Pending owner approval | R-04 |
| PMF-17 | P1 (question 3) | Exact patient identity matching rules | — | PATIENT_IDENTITY_RULES | FR-REC-* | TC-MAT-* | P7 | Pending owner approval | R-03 |
| PMF-18 | P1 (question 4) | Orthanc study detection and completeness handling | — | STUDY_LIFECYCLE | FR-PACS-* | TC-ING-* | P6 | Pending owner approval | R-19 |
| PMF-19 | P1 (question 5) | Orthanc network exposure and access restrictions | — | SECURITY_REQUIREMENTS §1, §4 | FR-SEC-012 … 016 | TC-SEC-04, 14 | P4 | Pending owner approval | R-05 |
| PMF-20 | P1 (question 6) | Minimum FHIR resource scope | — | FHIR_SCOPE | FR-FHIR-* | TC-FHIR-* | P11 | Pending owner approval | R-06 |
| PMF-21 | P1 (question 7) | Independent verification of AI-generated critical functionality | — | AI_VERIFICATION_POLICY §4 | NFR-MAIN-005 | TC-MAN-03 | All | Pending owner approval | R-08 |
| PMF-22 | P1 (question 8) | Acceptance of the reduced MVP scope | — | SCOPE_AND_MVP_MATRIX | All | Owner sign-off | P1 | Pending owner approval | R-02 |

**Counts:** 23 register entries (PMF-00 … PMF-22). Provisional severities:
- P0: 4 (PMF-00, 04, 06, 07)
- P1: 17
- P2: 2 (PMF-11, PMF-14)
- P3: 0 (unknown; the full review is needed)

Every P0 and P1 entry has a documented proposed resolution, except PMF-00, which needs the review document itself.
