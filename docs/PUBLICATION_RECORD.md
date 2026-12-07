# Publication record — ImageFlow v1.0.0

This record was written **after** the release was tagged, so the `v1.0.0` tag stays on the verified source snapshot.
The commit that adds this file comes after the tag and changes documentation only.

| Item | Value |
|---|---|
| Final release status | **SUCCESSFULLY PUBLISHED AND RELEASED** |
| Version | 1.0.0 |
| Repository | https://github.com/loga224/ImageFlow (public, default branch `main`, licence detected: MIT) |
| Release | https://github.com/loga224/ImageFlow/releases/tag/v1.0.0. Title "ImageFlow v1.0.0 — Healthcare Imaging & Interoperability Platform"; not a draft, not a pre-release, **no attached binaries**; published 2026-12-07 04:51 UTC |
| Tag `v1.0.0` (annotated) | points to `6ca4c24f3ad0a58cd784af6f431492dc0a4b1794`, verified identical locally and on GitHub |
| Description and topics | set as specified; 18 topics |

## Commits published

| Commit | Content |
|---|---|
| `96654f0` | v1.0.0-rc1 (Phases 1–12) |
| `8f6b0b9` | Phase 9–12 evidence and script safety fixes |
| `2aa66ac` | `release: prepare ImageFlow v1.0.0` (Phase 13 fixes, guards, version, docs) |
| `a6ad24c` | canonical MIT licence text (so GitHub detects MIT) and CI badge |
| `6ca4c24` | CI actions updated to current majors (removes the Node 20 deprecation warning). **Tagged `v1.0.0`** |

`6ca4c24` contains the same application code as the locally verified `2aa66ac`. The two later commits change only the
LICENSE text, README, release notes and CI workflow.

## GitHub Actions (actual runs)

| Run | Commit | Result |
|---|---|---|
| [47750404066](https://github.com/loga224/ImageFlow/actions/runs/47750404066) | `2aa66ac` | success: backend 94 passed; frontend 15 passed + production build; simulator 73 passed, 6 skipped (real-Orthanc tests; no PACS on CI) |
| [47750653498](https://github.com/loga224/ImageFlow/actions/runs/47750653498) | `a6ad24c` | success |
| [47751061736](https://github.com/loga224/ImageFlow/actions/runs/47751061736) | `6ca4c24` (tag) | success; 0 annotations |

**What CI covers:** the simulator unit and local-SCP DICOM network tests, the backend suite (embedded PostgreSQL 16 on
Linux, API, FHIR validation, security regression, advisory guards), and the frontend tests and build.

**Verified locally only** (real Orthanc, browsers): the 6 real-Orthanc simulator tests, the CT/MR/DX end-to-end runs,
the browser E2E, responsive, Firefox, viewer and touch-emulation checks, runtime security and restart recovery (see the
[Phase 13 report](PHASE_13_FINAL_REPORT.md)).

## Test totals

| Where | Passed | Failed | Skipped |
|---|---|---|---|
| Local, `scripts\run-tests.ps1` on the release code (Orthanc running) | **188** (79 + 94 + 15) | **0** | 0 |
| GitHub Actions on the tagged commit | 182 (73 + 94 + 15) | 0 | 6 (need a PACS) |

## Post-publication verification (fresh clone from GitHub)

- The clone's HEAD is `6ca4c24` and its tag is `v1.0.0`; 494 files.
- **gitleaks** on the published history found no leaks. No `.env`, binaries, DICOM, runtime data, logs,
  `node_modules`, `dist` or `target` were published.
- **README:** all 25 relative links resolve and all 13 screenshots are served. GitHub renders the disclaimer as a
  warning alert, plus the Mermaid diagrams and images. The CI badge reports "passing". The licence shows as MIT.
- **Anonymous access:** the repository and the release page both return HTTP 200.

## Open items

- **PMF-00:** no independent external review has taken place. This release is backed by the developer's technical
  self-review and automated evidence only.
- **Device testing:** physical-device touch testing and Safari/WebKit testing were not performed.
- **`setup-orthanc.ps1`:** not verified on a clean machine.
- **Spring Framework 6.2:** advisories not reachable and guarded; the remedy is Spring Boot 4.
