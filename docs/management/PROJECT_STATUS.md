# Project Status

| Field | Value |
|---|---|
| Date | 2026-12-04 |
| Current phase | Phases 3–8 complete; **awaiting owner review**. Release B (FHIR) has not started, by instruction. |
| Machine | Employer-owned Windows 11, 7.7 GB RAM. All work is user-level (owner-authorized): no Docker, WSL2, admin rights or system services. |
| Independent PM review | **Not approved.** PMF-00 (the full review document) is still open. |

| Phase | Status |
|---|---|
| 1 Requirements | Documented (awaiting PM review) |
| 2 Design + prototype | Documented; prototype checked and kept unchanged in `prototype/` |
| 3 Environment | **COMPLETE — VERIFIED** |
| 4 Simulator | **COMPLETE — VERIFIED** |
| 5 Orthanc integration | **COMPLETE — VERIFIED** |
| 6 Secure OHIF viewer | **COMPLETE — VERIFIED** (limitations in report §J) |
| 7 Backend | **COMPLETE — VERIFIED** |
| 8 Frontend | **COMPLETE — VERIFIED** |
| Release B (FHIR), deployment | Not started |

**Tests (2026-12-04):**
- 161 passed, 0 failed (simulator 79, backend 73, frontend 9).
- The API E2E passes for CT, MR and DX.
- The UI E2E passes 15/15.
- The responsive check ran 400 page checks across 20 viewports with 0 failures.

See [PHASE_3_TO_8_FINAL_REPORT](../PHASE_3_TO_8_FINAL_REPORT.md).

**Open items:**
1. PMF-00: the full PM review.
2. OHIF limitations: the prior-studies query is blocked by design; the onboarding tour shows on a fresh profile; the toolbar is crowded at 390 px; touch input is untested.
3. No Git repository has been initialised and nothing has been pushed. `.gitignore` is in place.

**Next action:** the owner reviews the report and runs the demo with `scripts\start-imageflow.ps1` and then `scripts\demo.ps1`. Then decide on Release B.
