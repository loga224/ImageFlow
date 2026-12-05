# Phase 1 Final Report — Requirements Engineering, Scope Revision and Feasibility Planning

| Field | Value |
|---|---|
| Project | ImageFlow — Standalone PACS, Medical Imaging Management and Healthcare Interoperability Platform |
| Phase | 1 |
| Date | 2026-12-02 |
| Prepared by | Claude (engineering execution), for the project owner and independent PM review |
| Nature of work | **Documentation only.** No code, installs, containers, configuration, databases, dataset downloads or test executions. |

---

## A. Executive summary
The proposal scored 52/100 in independent PM review ("Requires major revision"). Phase 1 revises it into a smaller, testable and traceable plan.

**Revised concept:**
- **v0.1.0 = Release A**, a non-clinical imaging MVP:
  - a Python CLI modality simulator sending real DICOM C-STORE
  - Orthanc as the PACS
  - change-feed ingestion with manifest-verified completeness
  - deterministic exact identity matching with a reconciliation queue
  - OHIF viewing only through an application-mediated, study-authorized DICOMweb gateway
  - draft and final reports, role-based security and an append-only audit trail
  - deployment with Docker Compose on an 8 GB machine
- **FHIR R4** is now Release B: read-only Patient, ImagingStudy and DiagnosticReport, validated in tests.
- **Enterprise features** are Release C.

**What was established:**
- Requirements: 131, each with an acceptance criterion.
- Patient identity rules: a 24-row decision table.
- Study completeness rules: they explicitly reject inactivity as proof of completeness.
- A STRIDE threat model with 26 threats.
- An estimated hardware budget.
- A 100-case planned test catalogue.
- A full traceability matrix.
- An effort-based roadmap reconciled with the owner's confirmed 10 h/week.

**Key limitation:**
- The full PM review document was **not provided**.
- The findings register is provisional and was built from the brief's summary. The owner approved this approach (D-028).

---

## B. Documentation inventory (files that exist in `d:\Image Flow`)

| # | File | Content |
|---|---|---|
| 1 | README.md | Project overview, non-clinical notice, documentation map |
| 2 | CHANGELOG.md | Phase 1 entry |
| 3 | docs/planning/BRD.md | BRD + project charter (BR-001 … BR-018) |
| 4 | docs/planning/SRS.md | 105 FR, 26 NFR, 131 acceptance criteria, interfaces, error handling, recovery |
| 5 | docs/planning/SCOPE_AND_MVP_MATRIX.md | Release A/B/C matrix, Release A-minimal option, non-goals |
| 6 | docs/planning/USE_CASES.md | UC-01 … UC-19 |
| 7 | docs/planning/USER_STORIES.md | US-01 … US-22, GWT-01 … GWT-14 |
| 8 | docs/planning/DEVELOPMENT_ROADMAP.md | 13 phases, gates, effort ranges |
| 9 | docs/requirements/PATIENT_IDENTITY_RULES.md | Identifier analysis, normalization, R0–R11, decision table D1–D24, reconciliation UI |
| 10 | docs/requirements/STUDY_LIFECYCLE.md | Detection comparison, ingestion model, duplicates, manifest, completeness, 4 state diagrams, recovery |
| 11 | docs/requirements/DICOM_REQUIREMENTS.md | AEs, SOP classes, transfer syntaxes, metadata rules MC-1 … MC-10 |
| 12 | docs/requirements/DATA_OWNERSHIP.md | Systems of record, conceptual entities, consistency and recovery |
| 13 | docs/requirements/FHIR_SCOPE.md | Release B FHIR scope, mapping, validation, limitations |
| 14 | docs/security/SECURITY_REQUIREMENTS.md | Controls, role-permission matrix (P01–P23), gateway rules, audit catalogue |
| 15 | docs/security/PRELIMINARY_THREAT_MODEL.md | STRIDE, T-01 … T-26 |
| 16 | docs/security/DATASET_SAFETY_POLICY.md | Dataset policy, review checklists, proposed ignore rules |
| 17 | docs/feasibility/HARDWARE_RESOURCE_PLAN.md | Estimated budget, profiles, startup order, measurement procedure, fallback |
| 18 | docs/feasibility/TECHNOLOGY_ASSESSMENT.md | Stack verdicts, gateway alternatives, V-01 … V-14 |
| 19 | docs/feasibility/DATASET_AND_LICENSE_REGISTER.md | Dataset template and candidates; third-party licence register |
| 20 | docs/quality/TEST_STRATEGY.md | Levels, 100 planned test cases, 16 negative scenarios mapped |
| 21 | docs/quality/REQUIREMENTS_TRACEABILITY.md | BR → FR/NFR → UC → AC → TC → phase → priority → status |
| 22 | docs/quality/AI_VERIFICATION_POLICY.md | Status levels, evidence rules, independent review, phase report template |
| 23 | docs/management/PM_REVIEW_FINDINGS.md | PMF-00 … PMF-22 (provisional) |
| 24 | docs/management/RISK_REGISTER.md | R-01 … R-25 |
| 25 | docs/management/DECISION_REGISTER.md | D-001 … D-028 |
| 26 | docs/management/OPEN_QUESTIONS.md | Facts, answers to the PM's 8 questions, Q-01 … Q-13 |
| 27 | docs/management/PROJECT_STATUS.md | Current status |
| 28 | docs/management/PHASE_1_FINAL_REPORT.md | This report |
| 29 | docs/diagrams/DIAGRAMS.md | System context, workflow sequence, exception flow |

**Consolidations from the proposed structure:**

| Proposed file | Now part of |
|---|---|
| PROJECT_CHARTER | BRD |
| SCOPE_AND_NON_GOALS + MVP_FEATURE_MATRIX | SCOPE_AND_MVP_MATRIX |
| ROLE_PERMISSION_MATRIX | SECURITY_REQUIREMENTS |
| DATASET_INVENTORY + LICENSE_REGISTER | DATASET_AND_LICENSE_REGISTER |
| ACCEPTANCE_CRITERIA | Inline in SRS, plus GWT in USER_STORIES |
| SYSTEM_CONTEXT + WORKFLOW | DIAGRAMS |
| STATE_DIAGRAMS | STUDY_LIFECYCLE |

No `.gitignore` was created (owner decision D-027).

---

## C. Requirements statistics (counted by grep over the finished files)

| Item | Count |
|---|---|
| Business requirements | **18** (BR-001 … 018; 17 Release A, 1 Release B) |
| Functional requirements | **105**: 95 Release A, 10 Release B |
| Non-functional requirements | **26** |
| Use cases | **19** |
| User stories | **22** |
| Acceptance criteria | **131** inline (one per requirement), plus **14** Given–When–Then criteria |
| Planned test cases | **100** (none executed) |
| Threats | **26** |
| Risks | **25** (11 High, 11 Medium, 3 Low) |
| Decisions | **28** (2 approved, 13 pending owner approval, 13 proposed) |
| Open owner questions | **13** (Q-01 … Q-13; 3 essential now) |
| Open verification items | **15** (V-01 … V-14, plus V-04b) |
| PM findings register entries | **23** (provisional) |

**Traceability checks performed (read-only scripts):**
- Every FR/NFR ID is defined exactly once in the SRS and appears in the RTM.
- Every test case referenced in the RTM exists in the catalogue, and every catalogued test case is referenced by the RTM.
- No non-Markdown files exist in the project folder.
- Internal Markdown links resolve.

---

## D. Project manager findings status (provisional; no finding is closed)

| ID | Prov. sev. | Proposed resolution | Status | Remaining verification |
|---|---|---|---|---|
| PMF-00 | P0 | Supply the full review; re-map | **Open** | Review vs register |
| PMF-01 Scope | P1 | Release A/B/C, A-minimal | Pending owner approval | PM review |
| PMF-02 Hardware | P1 | Budget, caps, profiles, fallback | Pending approval + measurement | TC-RES-* (P3, P10) |
| PMF-03 Timeline | P1 | Effort ranges at 10 h/week | Pending owner approval | Actual hours |
| PMF-04 Identity | P0 | R0–R11, D1–D24, reconciliation | Pending owner approval | TC-MAT-*, TC-REC-*, review |
| PMF-05 Metadata | P1 | MC-1 … MC-10, tag-diff tests | Pending implementation | TC-SIM-02 … 04, TC-DCM-03 |
| PMF-06 Dataset privacy | P0 | Synthetic-first, reviews, Git guard | Pending owner approval | TC-PRIV-*, TC-MAN-02 |
| PMF-07 Orthanc/OHIF security | P0 | Unpublished Orthanc, gateway, loopback, AET allow-list | Pending owner approval | TC-SEC-03 … 06, 13, 14 |
| PMF-08 Completeness | P1 | Manifest + verification; StableStudy ≠ complete | Pending owner approval | TC-ING-03 … 06 |
| PMF-09 Duplicates | P1 | No-overwrite, idempotent upserts, collisions | Pending implementation | TC-DCM-04, TC-ING-01, 07 … 09 |
| PMF-10 DB consistency | P1 | Ownership, atomic checkpoint, sweep, paired backup | Pending implementation | TC-ING-02, 10 … 13, TC-BKP-01 |
| PMF-11 FHIR depth | P2 | Release B, read-only, 3 resources, validated | Pending owner approval | TC-FHIR-* |
| PMF-12 AI verification | P1 | Status levels, evidence, cross-review | Pending owner approval | TC-MAN-03 |
| PMF-13 Acceptance criteria | P1 | 131 ACs, 14 GWT, 100 TCs, RTM | Proposed resolution | PM review |
| PMF-14 Five-stage roadmap | P2 | Mapped 13 phases → 5 stages | Pending owner approval | PM review |
| PMF-15 … 22 (PM questions 1–8) | P1 | Proposed answers in OPEN_QUESTIONS Part B | Pending owner approval (15 also needs measurement) | See OPEN_QUESTIONS |

---

## E. Revised MVP scope
- **Included (Release A):**
  - CLI simulator: echo, validate, prepare, C-STORE, results, manifest, fault injection
  - Orthanc storage and DICOMweb
  - Change-feed ingestion with idempotency and recovery
  - Completeness tracking
  - Duplicate and collision handling
  - Patients and orders
  - Deterministic matching and the reconciliation queue
  - Authorized OHIF viewing
  - Draft and final reports
  - Authentication, RBAC and object-level authorization
  - Audit
  - Health
  - Compose deployment with memory limits, backup and restore
  - CI with data and secret guards
  - Disclaimers
- **Postponed:**
  - Release B: FHIR, report amendment, an improved reconciliation UI and image preview, a fuller order lifecycle, recovery demos, an admin UI, a simulator GUI, the MD5 content check and a hash-chained audit log.
  - Release C: Kubernetes and Helm, microservices, SMART on FHIR, multi-site, DR, physical modalities, HMS, MWL and MPPS, Storage Commitment, advanced OHIF customizations.
- **Optional further reduction:** Release A-minimal (D-025). It defers several convenience UIs and leaves identity, security and integrity untouched.
- **Removed outright:** nothing. FHIR has moved out of v0.1.0, and "security and testing at the end" is replaced by continuous practice.

---

## F. Major technical decisions (proposed; details in DECISION_REGISTER)

| Decision | Justification |
|---|---|
| D-004/005 Exact matching; demographics used only for conflicts; missing issuer leads to UNMATCHED | Safe, explainable failure. Prevents silent wrong-patient links. |
| D-006 Reconciliation as a logical link, without modifying DICOM | Avoids risky DICOM rewriting in the MVP. The discrepancy is shown openly. |
| D-008 `/changes` polling + atomic checkpoint + sweep | Pull-based, restart-safe and testable. Webhooks can lose events. |
| D-010 Manifest-verified completeness; StableStudy only as a hint | Inactivity is not proof. The manifest is clearly labelled as a simulator-specific stand-in for MPPS or Storage Commitment. |
| D-011 Separate identity and completeness states | Clear semantics; AVAILABLE is derived |
| D-014/015 Spring Boot imaging gateway; same-origin nginx; cookie sessions | One authorization point. No Orthanc exposure. No CORS or OAuth complexity. |
| D-003 Synthetic-first data | Removes the PHI and licence risk; reproducible in CI |
| D-012/013/017 Docker Engine in WSL2, Orthanc SQLite index, no dev server in demos | Memory on 8 GB |
| D-018 HAPI plain server, read-only FHIR | Depth over breadth; no second persistence layer |
| D-002 Roadmap reordering | Images are never served without authorization; the MVP is verified before it is extended |

---

## G. Hardware feasibility assessment
- **Measured evidence: none.** No measurement was performed in Phase 1.
- **Estimates:**
  - The demo profile is estimated at about 5.0–6.8 GB of 8 GB.
  - The development profiles are estimated at about 5.5–7.5 GB, which is tight.
  - The largest consumers are Windows itself, the browser or OHIF, and the IDE and Java language server.
- **Provisional judgement:** the MVP *appears* feasible with strict profile discipline and small synthetic studies. This is **not verified**.
- **Phase 3** must produce measured evidence using the procedure in HARDWARE_RESOURCE_PLAN §6.
- **If Phase 3 fails:** apply the fallback ladder, and consider a 16 GB upgrade (Q-11).

---

## H. Remaining blockers

| # | Blocker | Type | Blocks |
|---|---|---|---|
| 1 | Full PM review document not provided (PMF-00) | Business / process | Certifying that "the complete review was analyzed" |
| 2 | Scope acceptance (Q-01) and the Release A vs A-minimal choice (Q-08) | Business | Phase 2 start |
| 3 | Orthanc behaviour assumptions V-02 … V-06 unverified | Technical | Final ingestion design (Phase 4 verification) |
| 4 | Hardware feasibility unmeasured | Technical | Confidence in the 8 GB plan (Phase 3) |
| 5 | OHIF same-origin cookie authentication and CSP unverified (V-08) | Technical | Gateway design detail (Phase 8 spike; could be pulled into Phase 2 as a desk check) |

---

## I. Questions requiring owner approval
**Essential now:**
- **Q-01:** Accept Release A/B/C and the reordered roadmap?
- **Q-08:** Full Release A or Release A-minimal, or more weekly hours?
- **Q-10:** Provide the full PM review.

**Needed by the start of Phase 2** (proposed defaults are given in OPEN_QUESTIONS): Q-04 identity rules, Q-12 detection and completeness, Q-13 network and gateway, Q-09 repository licence and visibility.

**Later:** Q-02 FHIR scope, Q-03 datasets, Q-05 technician QA access, Q-06 admin preview, Q-07 review arrangement, Q-11 memory budget and upgrade.

---

## J. Revised development roadmap (effort = estimates, at about 10 h/week)

| Phase | Effort (h) |
|---|---|
| P1 Requirements & scope revision | (this phase) |
| P2 Architecture & security design | 20–30 |
| P3 Environment & hardware validation | 10–15 |
| P4 Synthetic data + C-STORE PoC + Orthanc behaviour verification | 20–30 |
| P5 Modality simulator CLI | 30–45 |
| P6 Backend foundation (authentication + audit from day one) + ingestion | 55–80 |
| P7 Patients, orders, matching, reconciliation | 45–65 |
| P8 Imaging gateway + OHIF | 35–55 |
| P9 Frontend, reporting, admin UI | 40–60 |
| P10 Release A verification → v0.1.0 | 35–55 |
| **Release A total** | **290–435 h ≈ 29–44 weeks** (A-minimal ≈ 220–320 h ≈ 22–32 weeks) |
| P11 FHIR (B) / P12 B extensions / P13 final review | 35–55 / 30–50 / 10–20 |

The PM's 8–14 weeks is not reconcilable with 10 h/week without cutting below a credible MVP. Calendar dates are not promised.

---

## K. Phase 1 self-assessment
**Strengths:**
- Every requirement is atomic and has an acceptance criterion.
- The identity, completeness, duplicate and authorization rules are explicit and mapped to negative tests.
- Estimates are clearly separated from facts.
- The RTM is checked by script for consistency.
- Security is designed in before the viewer is integrated.

**Weaknesses and honest gaps:**
1. The PM review is missing, so findings may be incomplete and the severities are provisional.
2. Technology compatibility and Orthanc behaviours are based on documentation knowledge without live lookup in this session (15 V-items).
3. The performance targets (NFR-PERF) are reasoned guesses that need calibration.
4. Release B items beyond FHIR and FR-RPT-007 are not yet specified as requirements.
5. NFR-MAIN-001 … 003 rely on CI jobs not yet designed.
6. The role matrix includes two choices that still need owner confirmation (Q-05, Q-06).
7. With 131 requirements, the documentation is large for a single developer. Release A-minimal partly addresses this.

**No independent approval is claimed.** The decision belongs to the independent PM reviewer.

---

## L. Final phase status

# PHASE 1 INCOMPLETE — OWNER INPUT REQUIRED

Reasons:
- The full PM review must be supplied (PMF-00).
- Essential decisions Q-01 and Q-08 are needed.

Once these are provided and the register has been re-mapped, the package can be resubmitted as "ready for independent review".

---

## M. Next phase recommendation (not started)
Phase 2, Architecture & Security Design, should:
1. Produce a C4 context and container design, a logical data model and an OpenAPI outline.
2. Specify the gateway's detailed design, including streaming, path validation and URL rewriting.
3. Define the Compose topology with profiles and memory limits.
4. Define the CI pipeline: build, test, lint, dependency scan, DICOM and secret guard.
5. Update the threat model.
6. Bootstrap the repository: `.gitignore`, `.env.example`, licence and the skeleton README. No feature code.
7. Do a desk check of V-08 and V-13.
8. Record architecture decision records (ADRs) for the critical decisions.

The exit gate is design review by the technical architect and owner approval.

**Phase 2 will not begin without your explicit approval.**
