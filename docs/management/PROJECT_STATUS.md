# Project Status

| Field | Value |
|---|---|
| Date | 2026-12-07 |
| Version | **1.0.0** |
| Current phase | Phase 13 (final verification, review, audit and publication). See [PHASE_13_FINAL_REPORT](../PHASE_13_FINAL_REPORT.md) and [PUBLICATION_RECORD](../PUBLICATION_RECORD.md) |
| Repository | `https://github.com/loga224/ImageFlow` (public), branch `main` |
| Machine | Employer-owned Windows 11, 7.7 GB RAM; user-level only (no Docker, WSL2, admin rights or services) |
| Independent PM review | **Not approved. PMF-00 remains open.** No independent acceptance is claimed |

| Phase | Status |
|---|---|
| 1 Requirements · 2 Design | Documented |
| 3–8 Environment, simulator, Orthanc, viewer, backend, frontend | COMPLETE — VERIFIED |
| 9 FHIR interoperability | COMPLETE — VERIFIED |
| 10 Security hardening | COMPLETE — VERIFIED (Spring 6.2 advisories: not reachable, guarded) |
| 11 Final testing and bug fixing | COMPLETE — VERIFIED (touch: emulation only) |
| 12 Deployment and GitHub preparation | Completed in Phase 13 (publication). `setup-orthanc.ps1` from a clean machine is still unverified |
| 13 Final verification and release | See the publication record for the final release status |

**Open items:** PMF-00 (independent review); physical-device and Safari testing; a Spring Boot 4 migration to remove
the residual Spring 6.2 advisories.
