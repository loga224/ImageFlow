# Revised Development Roadmap

| Field | Value |
|---|---|
| Work package | WP-14 |
| Status | Draft — pending owner approval (Q-01, Q-08) |
| Capacity basis | **About 10 h/week** (owner, 2026-12-02) |
| Rule | Effort ranges are estimates, not commitments. **No calendar dates are promised.** Re-estimate at every phase gate using actual hours. |

## 1. Reconciliation with earlier plans
- The original 13-phase list is kept for tracking, but **reordered by dependency**:
  - Backend authentication and the imaging gateway now come **before** OHIF is connected, so images are never served without authorization.
  - The Release A gate (P10) now comes **before** FHIR. FHIR is Release B, after the MVP is verified.
  - Security, testing and documentation are continuous. Every phase has test-evidence and security exit criteria, and P10 is a *verification* phase, not the first time security is considered.
- **Mapping to a five-stage view.** The PM's exact five stages are in the unavailable full review, so this mapping is provisional (PMF-14):

  | Stage | Phases |
  |---|---|
  | S1 Foundations | P1–P3 |
  | S2 DICOM core | P4–P6 |
  | S3 Workflow & secure access | P7–P9 |
  | S4 MVP verification & release | P10 |
  | S5 Interoperability & final review | P11–P13 |

## 2. Phases

| Phase | Objective | Depends on | In scope | Out of scope | Deliverables | Acceptance / exit gate | Required evidence | Effort (h, est.) | Key risks |
|---|---|---|---|---|---|---|---|---|---|
| **P1** Requirements & scope revision | Testable, traceable requirements and an approved scope | — | This documentation set | Any code | docs/* | Owner approval + independent PM review of Phase 1 | Documents only | (in progress) | Missing PM review (PMF-00) |
| **P2** Architecture & security design | Component, data and security design | P1 approved | C4 context and container diagrams, API outline (OpenAPI skeleton spec), logical data model, gateway design, compose topology, CI design, threat-model update, `.gitignore` and repo bootstrap, license decision | Feature code | ARCHITECTURE.md, ADRs, updated threat model, repo skeleton (no features) | Design reviewed by ChatGPT (architect) and owner-approved; critical decisions recorded | Review notes | 20–30 | Over-design |
| **P3** Environment & hardware validation | Prove the toolchain fits 8 GB, with measurements | P2 | WSL2 + Docker Engine install, `.wslconfig`, run stock Orthanc + PostgreSQL containers, baseline measurements (TC-RES-01), Testcontainers check (V-10, V-11, V-12) | App code | HARDWARE_MEASUREMENTS.md | Measured idle and core-profile memory recorded; fallback triggered if needed | Command logs, CSV | 10–15 | Hardware insufficient (R-01) |
| **P4** Synthetic data + minimal C-STORE PoC | Valid synthetic data and verified Orthanc behaviours | P3 | Synthetic generator (SYN-CT/MR/DX-01), dciodvfy check, ~50-line pynetdicom C-STORE spike, Orthanc config (AET allow-list, storage cap), **verify V-02 … V-06, V-14** | Full simulator | Generator, PoC, ORTHANC_BEHAVIOUR_NOTES.md | Data renders (stock viewer used locally inside the container network only) and validates; each V-item answered with evidence | Test output, logs | 20–30 | Synthetic data invalid (R-14); Orthanc behaviour differs from assumptions (R-13) |
| **P5** Modality simulator CLI | FR-SIM complete | P4 | FR-SIM-001 … 012, pytest suite TC-SIM-*, DICOM integration TC-DCM-* against Orthanc | GUI | Simulator package, tests | All Release A FR-SIM ACs pass; **independent review of tag and UID handling** | pytest + integration reports | 30–45 | UID remap bugs (R-15) |
| **P6** Backend foundation + Orthanc ingestion | Secure skeleton and reliable ingestion | P5 | Spring Boot modules, Flyway, **authentication + deny-by-default + audit framework from day one** (FR-SEC-001 … 009, FR-AUD-001 … 005 core), manifest API, ingestion (FR-PACS-001 … 015), health (FR-ADM-001) | UI, OHIF | Backend, tests TC-ING-*, TC-SEC-01/07/08/11 | Idempotency, restart and collision tests pass; **independent review of ingestion** | JUnit + Testcontainers reports | 55–80 | Data inconsistency (R-12) |
| **P7** Patients, orders, matching & reconciliation | Identity integrity | P6 | FR-PAT, FR-ORD, FR-REC (API level), decision-table tests TC-MAT-* and TC-REC-* | UI polish | APIs, tests | All decision-table rows pass; **independent review of matching logic**; no Release A FR-REC open | Test reports, review record | 45–65 | Incorrect association (R-03) |
| **P8** Authorized imaging gateway + OHIF | Secure viewing | P6, P7 | Gateway (FR-VIEW-002 … 006, 008), nginx same-origin, OHIF pinned build and config (V-07, V-08), TC-SEC-03 … 06, 13 | OHIF customization | Gateway, nginx config, OHIF config | Unauthorized-access tests pass **before** any viewer demo; first-image latency measured | Test reports, timing data | 35–55 | Gateway performance or memory (R-17); OHIF config complexity (R-16) |
| **P9** Frontend worklists, reporting, admin UI | User workflows | P7, P8 | React UI: login, registration, orders, worklists, queue, report editor, audit view, health view, disclaimers; FR-RPT | Release B UI | UI, Playwright TC-E2E-01 … 04 | E2E happy path + reconciliation flow pass | Playwright reports | 40–60 | UI scope creep (R-02) |
| **P10** Release A verification & v0.1.0 | Verified MVP | P5–P9 | Full security verification (threat-model controls), resource tests TC-RES-*, backup/restore TC-BKP-*, clean-clone reproduction TC-DEP-*, 5× demo run, documentation, known-issues register | New features | v0.1.0 tag, release notes, evidence pack | All Release A "Must" requirements Verified; 16 negative scenarios pass; **independent PM review** | Evidence pack | 35–55 | Unreliable demo (R-20) |
| **P11** FHIR R4 (Release B) | Validated read-only FHIR | P10 | FR-FHIR-001 … 009, TC-FHIR-* | Writes, SMART | FHIR module | Validator clean; negative tests pass | Test reports | 35–55 | HAPI compatibility (R-06) |
| **P12** Release B extensions | Portfolio polish | P10 (P11 optional) | Amendment, reconciliation UI improvements, recovery demos, simulator GUI, MD5 check, audit hash chain | Release C | Features + tests | Release B scope verified | Reports | 30–50 | Scope creep |
| **P13** Final independent review & release | Release B tag | P11, P12 | Final verification, documentation, PM review | — | v0.2.0, final report | PM review outcome recorded | Evidence pack | 10–20 | — |

## 3. Effort summary (estimates)

| Scope | Hours | Weeks @ 10 h/week |
|---|---|---|
| Release A (P2–P10) | **290–435** | **29–44** |
| Release A-minimal option (D-025) | ~220–320 | ~22–32 |
| Release B (P11–P13) | 75–125 | 8–13 |
| Total (A + B) | ~365–560 | ~37–56 |

**Reconciliation with the PM's 8–14 weeks:**
- That range would need about 21–54 h/week for Release A.
- At the confirmed 10 h/week, it is **not achievable** without cutting scope below a credible MVP.
- Options for the owner (Q-08): accept the longer duration, choose Release A-minimal, or increase weekly hours.
- AI assistance is already assumed in these figures; the estimates already include its review overhead.

## 4. Continuous activities (every phase)
- Tests are written with the code. Coverage thresholds apply to critical modules (NFR-MAIN-002).
- A security checklist is part of every phase exit, and the threat model is updated when the design changes.
- The traceability matrix, known issues, CHANGELOG and phase report follow the template in [AI_VERIFICATION_POLICY](../quality/AI_VERIFICATION_POLICY.md) §6.
- Effort is re-estimated from actual hours at each gate.
