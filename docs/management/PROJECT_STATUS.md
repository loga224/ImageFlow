# Project Status

| Field | Value |
|---|---|
| Date | 2026-12-05 |
| Current phase | Phases 9–12 complete; **v1.0.0-rc1 ready for Phase 13 (independent final acceptance review)** |
| Repository | Local Git repository, branch `main`. **Not pushed, not tagged, not deployed.** Publishing waits for owner approval. |
| Machine | Employer-owned Windows 11, 7.7 GB RAM. User-level only: no Docker, WSL2, admin rights or services. |
| Independent PM review | **Not approved.** PMF-00 (the full review document) remains open for Phase 13. |

| Phase | Status |
|---|---|
| 1 Requirements · 2 Design | Documented (awaiting PM review) |
| 3–8 Environment, simulator, Orthanc, viewer, backend, frontend | COMPLETE — VERIFIED ([report](../PHASE_3_TO_8_FINAL_REPORT.md)) |
| 9 FHIR interoperability | COMPLETE — VERIFIED ([report](../PHASE_9_TO_12_FINAL_REPORT.md)) |
| 10 Security hardening | COMPLETE — VERIFIED (residual: 3 Spring 6.2 advisories, not reachable) |
| 11 Final testing and bug fixing | COMPLETE — VERIFIED (touch: emulation only) |
| 12 Deployment and GitHub preparation | PARTIALLY COMPLETE (`setup-orthanc.ps1` from a clean machine and CI on GitHub not verifiable here) |
| 13 Independent final acceptance review | Not started (owner) |

**Next action:** the owner and the independent reviewer follow §P of the Phases 9–12 report. Do not publish to GitHub
until the owner approves.
