# AI-Assisted Engineering Governance and Verification Policy

| Field | Value |
|---|---|
| Work package | WP-15 |
| Status | Draft. The independent-review arrangement is **pending owner approval (Q-07)**. |
| Applies to | All work produced with AI assistance (Claude, ChatGPT, Grok) in every phase |

## 1. Non-negotiable rules
1. **No fabricated results.**
   - Test results, benchmarks, screenshots and logs are reported only from real executions.
   - Each result has a reproducible command and its raw output.
2. **No unverified completion claims.**
   - "Done" means the status level defined in §3, together with its evidence.
3. **No blind acceptance of generated code.**
   - Every change is read and understood by the owner before it is committed.
   - Changes to critical modules also need independent review (§4).
4. **Humans decide architecture.**
   - Critical architectural decisions are recorded in the DECISION_REGISTER and approved by the owner.
5. **No overclaiming.**
   - The words "compliant", "certified", "production-ready", "HIPAA" and similar are never used about ImageFlow.
6. **Phase 1 itself** produced documentation only, and the documentation makes no implementation or test claims.

## 2. Change documentation
- All work goes through Git: small commits with descriptive messages.
- Each commit message records whether AI was used, which assistant, and what kind of help: generated, reviewed or refactored.
- Pull requests (even when self-merged) carry a summary, the linked requirement IDs, the tests that were added and how to run them.
- CHANGELOG.md is updated per phase.

## 3. Status levels (used in the traceability matrix)

| Level | Meaning | Minimum evidence |
|---|---|---|
| Planned | A requirement exists | SRS entry |
| Implemented | Code exists and compiles; it has been reviewed by the owner | Commit hash |
| Unit-tested | Automated unit tests pass | Test command + output |
| Integration-tested | Tests against real Orthanc or PostgreSQL pass | Test command + output + container versions |
| **Verified** | All acceptance-criterion tests pass, the independent review is complete for critical modules, and the evidence is recorded | Evidence pack entry |

## 4. Independent review of critical functionality

| Module | Why critical | Required review |
|---|---|---|
| Identity matching and reconciliation | Wrong-patient association | Line-by-line review against PATIENT_IDENTITY_RULES, plus a decision-table test run reviewed |
| Ingestion, idempotency and completeness | Data loss and duplicates | Review of transactions and checkpoints; fault-injection test evidence |
| Imaging gateway authorization | Cross-patient exposure | Review of the allow-list and path normalization; attack test evidence |
| Security configuration (Spring Security, Orthanc, compose ports, nginx) | Exposure | Configuration checklist review |
| Simulator DICOM tag and UID handling | Metadata corruption | Tag-diff evidence review |
| Audit | Accountability | Grants and transaction review |

**Proposed reviewer arrangement (Q-07):**
- (a) The owner reviews every change to these modules.
- (b) A second AI reviewer that did *not* author the code reviews the change. For example, ChatGPT reviews Claude-authored code, and the reverse. The reviewer is given only the requirements and the code, not the author's explanation.
- (c) Evidence goes to Grok (PM/QA) at phase gates.

**Limitation acknowledged:** AI reviewers are not independent humans, and they can share blind spots. If possible, a human reviewer with software experience should review the matching and gateway modules before v0.1.0, for example a mentor or a peer from an online community. Their name is recorded only with their consent.

## 5. Evidence recording
- Location: `docs/evidence/<phase>/`, created from Phase 2 onward.
- Contents: command, date, commit hash, environment (OS, versions), raw output (text), and a summary.
- Screenshots are supplementary, never the only evidence.
- Failed runs are recorded as well, and are not deleted.
- **Known-issues register:** `docs/management/KNOWN_ISSUES.md` (created in Phase 2), with ID, description, severity, affected requirements and status.

## 6. Mandatory phase-end report template
Every phase report contains these sections:
1. Work completed
2. Work pending
3. Files created or modified (list)
4. Tests executed (commands)
5. Actual test results (pass/fail counts, links to raw output)
6. Known defects
7. Security concerns
8. Remaining risks
9. Requirements coverage (RTM status changes)
10. Recommended next action
11. Explicit statement of what is implemented, what is tested and what is verified
