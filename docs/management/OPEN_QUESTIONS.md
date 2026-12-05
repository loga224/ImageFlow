# Open Questions and Proposed Answers to the PM's Eight Questions

| Field | Value |
|---|---|
| Status | Phase 1. Items marked **Owner approval** need the owner's decision. Items marked **Measurement** can only be answered with Phase 3+ evidence. |

## Phase 2 update (owner brief, 2026-12-02)

| Question | Status |
|---|---|
| Q-01 Scope / FHIR after the MVP | **Resolved:** FHIR comes after the core MVP. The roadmap reorder (D-002) is still proposed. |
| Q-02 FHIR resource list | Open. Not needed until Phase 11. |
| Q-03 Datasets | **Resolved in principle:** "small, permitted sample datasets". Synthetic-first stays the default. Any public dataset still needs approval before download. |
| Q-04 Strict identity rules | **Resolved:** retained (D-004, D-005) |
| Q-05 Technician image QA | Open (D-021). The prototype shows the proposed behaviour. |
| Q-06 Admin preview of unmatched images | Open. Proposed: no in Release A. |
| Q-07 Independent review arrangement | Open |
| Q-08 Release A vs A-minimal | **Resolved: Release A-minimal** (D-025) |
| Q-09 Repository licence and visibility | Open. Needed before the first public push (Phase 3). |
| Q-10 Full PM review document | **Open.** PMF-00 is still open. |
| Q-11 Memory budget / 16 GB upgrade | Open. Decide after the Phase 3 measurements. |
| Q-12 Detection and completeness | **Resolved:** completeness verification retained (D-010). Polling (D-008) is still proposed. |
| Q-13 Network and gateway | **Resolved:** secure, authorized DICOMweb gateway (D-014). The same-origin detail (D-015) is still proposed. |

## Part A — Confirmed facts (owner statements, 2026-12-02)
- F-1: The development machine is personally owned or authorized (constraint 16 is satisfied by the owner's statement).
- F-2: Available capacity is about 10 hours per week.
- F-3: Phase 1 deliverables are Markdown files in `d:\Image Flow`. No `.gitignore` or other non-documentation files in Phase 1 (D-027).
- F-4: Proceed with a provisional PM findings register. The full review document is not yet available (D-028).
- F-5: The development computer is Windows with 8 GB RAM (brief, constraint 1). **The actual free memory has not been measured.**

## Part B — The PM's eight questions

### 1. Maximum concurrent memory budget and sample study constraints (PMF-15)
- **Proposed engineering decision:**
  - The demo profile targets **≤ 6.8 GB total system use (estimate)**.
  - The WSL2 cap is 3.5 GB, with per-container limits: Orthanc 384 MB, PostgreSQL 256 MB, backend 640 MB, nginx 64 MB.
  - No IDE or dev server during demos.
  - Initial studies: CT 64×256², MR 20×256², DX one image, under 100 MB total (HARDWARE_RESOURCE_PLAN).
- **Assumptions:** the Windows baseline is 2.5–3.5 GB.
- **Owner approval:** Q-11.
- **Measurement:** TC-RES-01 … 06 in Phase 3 and Phase 10. The budget is **not** feasible-proven until then.

### 2. Approved sample datasets and de-identification evidence (PMF-16)
- **Proposed:** synthetic datasets SYN-CT-01, SYN-MR-01 and SYN-DX-01, generated in Phase 4. Public datasets are optional candidates only.
- **Fact:** no dataset is approved or downloaded yet. No de-identification evidence exists yet.
- **Owner approval:** Q-03.

### 3. Exact patient identity matching rules (PMF-17)
- **Proposed:** rules R0–R11 and decision table D1–D24 (PATIENT_IDENTITY_RULES).
- **Owner approval:** Q-04 (strict missing-issuer rule) and Q-06.
- **Measurement:** none. The rules are verified by tests in Phase 7.

### 4. Orthanc study detection and completeness handling (PMF-18)
- **Proposed:**
  - `/changes` polling with an atomic checkpoint, plus a sweep (D-008).
  - Manifest-verified completeness. StableStudy only leads to AWAITING_VERIFICATION (D-010).
- **Assumptions:** Orthanc behaviours V-02 … V-06 are as documented.
- **Owner approval:** Q-12.
- **Measurement:** Phase 4 verification of the V-items.

### 5. Orthanc network exposure and access restrictions (PMF-19)
- **Proposed:**
  - The Orthanc HTTP port is never published.
  - The DICOM port is published on 127.0.0.1 only, with an AET allow-list and called-AET check.
  - Orthanc REST authentication is enabled.
  - All browser imaging access goes through the Spring Boot gateway (D-014, D-015).
- **Owner approval:** Q-13.
- **Measurement:** TC-SEC-04, TC-SEC-14 (Phase 4/8/10). V-06 covers the AET host check behind Docker.

### 6. Minimum FHIR resource scope (PMF-20)
- **Proposed:** Release B, read-only Patient, ImagingStudy and DiagnosticReport, validated (FHIR_SCOPE, D-018).
- **Owner approval:** Q-02.

### 7. Independent verification of AI-generated critical functionality (PMF-21)
- **Proposed:**
  - The owner reviews every change.
  - A cross-AI reviewer who is not the author reviews critical modules.
  - The PM receives the evidence at gates.
  - A human reviewer is recommended before v0.1.0 (AI_VERIFICATION_POLICY §4).
- **Owner approval:** Q-07.

### 8. Acceptance of the reduced MVP scope (PMF-22)
- **Proposed:** Release A/B/C as in SCOPE_AND_MVP_MATRIX, with the Release A-minimal option.
- **Owner approval:** Q-01, Q-08.

## Part C — Questions requiring owner approval

| ID | Question | Proposed answer | Essential before |
|---|---|---|---|
| Q-01 | Do you accept v0.1.0 = Release A (no FHIR), with FHIR in Release B and the reordered roadmap (D-001, D-002)? | Yes | Phase 2 start |
| Q-02 | Do you approve the read-only FHIR scope of Patient, ImagingStudy and DiagnosticReport (D-018)? | Yes | Phase 11 (can wait) |
| Q-03 | Do you approve the synthetic-first dataset strategy, with public datasets only after licence and privacy review and your approval (D-003)? | Yes | Phase 4 |
| Q-04 | Do you approve the strict rules, especially that a missing issuer always leads to UNMATCHED (D-004, D-005)? | Yes | Phase 7 (needed for the Phase 2 design) |
| Q-05 | May technicians view images of matched studies before COMPLETE, for QA (D-021)? | Yes | Phase 8 |
| Q-06 | May admins preview images of unmatched studies during reconciliation? | No in Release A; reconsider in Release B | Phase 8 |
| Q-07 | Do you approve the independent-review arrangement (owner + cross-AI + PM gates, plus a human reviewer recommended)? | Yes | Phase 5 |
| Q-08 | Full Release A (≈29–44 weeks at 10 h/week, est.) or Release A-minimal (≈22–32 weeks), or more weekly hours? | Owner's choice. Engineering recommends **Release A-minimal**, with the deferred items going first into Release B. | Phase 2 start |
| Q-09 | What licence and visibility for the ImageFlow repository (for example MIT, public on GitHub)? | MIT, public, once the CI data guard is active | Phase 2 |
| Q-10 | Can you provide the full independent PM review document? | Needed to close PMF-00 | Phase 1 review |
| Q-11 | Do you approve the memory budget and profiles? Would you consider a 16 GB upgrade if the Phase 3 measurements fail? | Approve; decide on the upgrade after measurement | Phase 3 |
| Q-12 | Do you approve the detection and completeness design (D-008, D-010)? | Yes | Phase 6 (needed for the Phase 2 design) |
| Q-13 | Do you approve the network exposure and gateway design (D-014, D-015)? | Yes | Phase 2 |

**Essential now (blocking Phase 1 completion or the Phase 2 start):** Q-01, Q-08, Q-10. The others can be approved at the start of Phase 2 using the proposed defaults.

## Part D — Questions requiring future technical measurement
V-01 … V-14 (TECHNOLOGY_ASSESSMENT §4); TC-RES-01 … 07 (memory, latency, storage).
