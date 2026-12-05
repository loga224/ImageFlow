# Phases 3, 4 and 5 — Combined Final Report

| Field | Value |
|---|---|
| Dates | 2026-12-03 |
| Machine | Employer-owned Windows 11 PC. Work was user-level only, as you authorized on 2026-12-03: no admin rights, no installs, no system changes. |
| Independent PM review | **Not approved / still outstanding** (PMF-00) |
| Key blocker | **Orthanc is unavailable.** `orthanc.uclouvain.be`, the only official host of the Windows binaries, refuses connections from this network over both IPv4 and IPv6. Docker needs admin rights, because there is no WSL distribution. You chose to continue without Orthanc. |

## A. Executive summary
**What works, with real evidence:**
- **The Python modality simulator:**
  - It generates synthetic CT, MR and DX phantom objects, validates them, and prepares fictional studies with consistent UID remapping.
  - It verifies that geometry, pixel data and transfer syntax are preserved.
  - It writes the two-step manifest.
  - It performs **real DICOM C-ECHO and C-STORE** with bounded retries and accurate per-instance results.
- **Simulator DICOM networking is verified against a real DICOM peer:** an in-process pynetdicom Storage SCP over loopback. That peer is **not Orthanc**.
- **The Java PACS integration component** is implemented:
  - an authenticated Orthanc client
  - change-log polling with an atomic persistent checkpoint
  - idempotent ingestion
  - collision and inconsistency detection
  - a reconciliation sweep
  - completeness verification against expected SOP Instance UIDs
  - deterministic identity rules
  - DICOMweb checks

  It is verified only against a **mock** Orthanc and with pure unit tests.

**What is not verified:**
- Anything involving real Orthanc: C-ECHO/C-STORE to Orthanc, storage and indexing, real change-log semantics, DICOMweb, restart persistence, unauthorized-access refusal, and the end-to-end demo.
- The scripts are ready, but the end-to-end demo currently **fails at step 1**, as designed, because there is no Orthanc binary.

## B. Phase completion status
| Phase | Status | Why |
|---|---|---|
| 3 — Environment | **PARTIALLY COMPLETE** | The tools, versions, Python venv, project structure, free ports and hardware baseline are all verified. **Orthanc cannot be started** (binaries unobtainable; no Docker). |
| 4 — Simulator | **PARTIALLY COMPLETE** | Everything works and is tested against a real DICOM test SCP. The exit criteria "C-ECHO works against the local Orthanc" and "C-STORE to Orthanc succeeds" are **unverified**. |
| 5 — Orthanc integration | **BLOCKED** | The code is implemented and passes mock-based tests. None of the Phase 5 exit criteria requiring real Orthanc can be verified. |

## C. Implemented functionality (actual code)
**Simulator** (`simulator/src/imageflow_sim/`):
- `synthetic.py`: CT (64×256²), MR (20×256²) and DX (1×1024²) phantoms. They are marked as synthetic: Patient Identity Removed = YES, a synthetic Image Comments marker, Burned-In Annotation = NO, and 2.25 UIDs.
- `dataset.py`: recursive discovery and checks:
  - Part 10 and required attributes
  - supported SOP classes (CT, MR, DX-For-Presentation, CR)
  - only uncompressed little-endian transfer syntaxes
  - modality profiles that never relabel data
  - malformed and truncated files
  - identical duplicates (ignored, with a warning) vs conflicting duplicates (an error)
  - a study/series summary
- `prepare.py`:
  - job validation (identifier patterns, accession ≤ 16 characters, names without `^`, past birth dates, sex)
  - only the defined identity tag set is written
  - Study, Series, SOP and Frame of Reference UIDs are remapped one-to-one, internal references included
  - private tags are removed
  - each prepared copy is re-read and verified (pixel hash, geometry, transfer syntax, UIDs, identity)
  - sources are never modified
  - writes `manifest.json` (step 1)
- `network.py`:
  - C-ECHO and C-STORE
  - presentation contexts built from the data
  - no transcoding: an unaccepted context fails as `NO_ACCEPTED_CONTEXT`
  - status classification for success, warning and failure, including no response
  - rejection details are decoded
  - bounded association retries for transient failures only; permanent rejections are never retried
  - peer aborts and local aborts are detected
  - structured JSON-lines logs with no patient names
  - `result.json` (step 2) records every attempt and session
- `cli.py`: the commands `env`, `generate`, `validate`, `prepare`, `echo`, `send`, `retry`, `status`, with documented exit codes.

**Integration component** (`backend/`, plain Java 21; Spring Boot wiring is planned for Phase 6):
- **`OrthancClient`:**
  - basic auth, timeouts
  - bounded retries on I/O errors and 5xx; 401, 403 and 404 are never retried
  - identifier validation
  - REST: changes, instances, simplified tags, parent study, studies, lookup, raw content
  - DICOMweb passthrough, server-side only
- **`ChangePoller`:**
  - `/changes` polling, where each change's effects and the checkpoint are committed in one transaction
  - idempotent upserts and deduplicated workflow events
  - index-regression detection with reset, replay and sweep
  - change-history gap detection that triggers a sweep
  - 404 for a vanished resource is skipped and recorded
  - poison changes are retried, then recorded and skipped
  - Orthanc outages leave the checkpoint unchanged
  - SOP UID and Study UID collision detection
  - intra-study inconsistency causes an unlink
  - grace-period re-evaluation
  - a full reconciliation sweep that flags studies missing in PACS and ingests unknown studies
- **`CompletenessEvaluator`:**
  - VERIFIED_COMPLETE only when every expected SOP UID is present in the expected series
  - matching counts are not enough
  - StableStudy only leads to AWAITING_VERIFICATION
  - INCOMPLETE reasons: TRANSMISSION_FAILED, TRANSMISSION_ABANDONED, MISSING_INSTANCES, MISSING_SERIES
  - CONFLICT for series mismatches and collisions
  - an UNEXPECTED_INSTANCE flag
- **`IdentityMatcher`:** rules R0–R11 exactly as specified. Names are never used to match.
- **`StudyVerifier`:**
  - an expected-vs-received report
  - an optional pixel-content hash check against the manifest
  - DICOMweb QIDO-RS (study, series, instances) and WADO-RS (metadata, instance) checks
- **Temporary parts, labelled in the code:**
  - `IngestionStore`: embedded H2 file database (migration path: PostgreSQL + Flyway in Phase 6)
  - `ManifestRepository`: reads the simulator run directories (to be replaced by the manifest API)
  - `FixtureRegistry`: fictional patient fixture
  - `IntegrationHarness`: CLI

## D. Files created or modified (main ones)
| Path | Purpose |
|---|---|
| `simulator/` (pyproject, requirements, src, tests, configs, tools/local_test_scp.py, README) | Simulator and its tests |
| `backend/` (pom.xml, src/main, src/test) | Integration component and tests |
| `integrations/fixtures/registry.demo.json` | Fictional patient/order TEST FIXTURE |
| `infrastructure/orthanc/orthanc.template.json` | Hardened Orthanc config template: loopback HTTP, authentication, AET allow-list with host check, no overwrite, storage cap in Reject mode, DICOMweb with WADO-URI off |
| `scripts/` (common, check-env, start/stop-orthanc, orthanc-health, harness, run-tests, demo) | Reproducible PowerShell automation |
| `.env.example` | Secret placeholders. The real `.env` is created by you and never committed. |
| `sample-data/synthetic/SYN-{CT,MR,DX}-01` | Generated synthetic test objects (13.3 MB) |
| `tools/apache-maven-3.9.16` | Portable Maven (SHA-512 verified) |
| `docs/evidence/phase3-5/`, `docs/evidence/phase5/` | Measurements; failed-demo evidence |
| README.md, CHANGELOG.md, docs/management/PROJECT_STATUS.md | Updated |

The Phase 2 prototype was not touched.

## E. Tools and versions
| Tool | Version | Status |
|---|---|---|
| Windows 11 Pro | build 26300 | existing |
| Git | 2.56.0 | existing |
| Python | 3.14.10 | existing |
| pydicom / pynetdicom / pytest | 3.0.2 / 3.0.4 / 9.2.0 | **installed into the project venv** (`simulator/.venv`) |
| Java (Temurin) | 21.0.12.1 LTS | existing |
| Maven | 3.9.16 | **downloaded portable** to `tools/`, SHA-512 verified |
| Jackson / H2 / JUnit | 2.18.2 / 2.3.232 / 5.11.4 | Maven dependencies (user `.m2` cache) |
| Node.js / npm | 24.19.0 / 11.17.0 | existing (needed later) |
| Docker | — | **not available** (needs admin + WSL distribution) |
| WSL | present, **no distribution** | not configured (would need admin) |
| Orthanc + DICOMweb plugin | — | **not available** (download host unreachable) |
| PostgreSQL | a pre-existing service on 5432 | **not ImageFlow's; untouched and unused** |

## F. Test results (executed 2026-12-03 with `scripts\run-tests.ps1`)
| Suite | Passed | Failed | Skipped | Nature |
|---|---|---|---|---|
| Simulator unit tests | 60 | 0 | 0 | No networking. The association-retry logic uses a **mock** AE. |
| Simulator `localscp` | 13 | 0 | 0 | **Real DICOM** over loopback against a pynetdicom SCP (**not Orthanc**) |
| Simulator `orthanc` | 0 | 0 | **6** | Real Orthanc tests: skipped because Orthanc is unavailable |
| Backend pure logic (IdentityMatcher 24, CompletenessEvaluator 9) | 33 | 0 | 0 | Decision table D1–D23 (with D8 and "name never matches" as separate tests) |
| Backend with **mock** Orthanc (OrthancClient 9, ChangePoller 16) | 25 | 0 | 0 | JDK HttpServer fake + real embedded H2 |
| **Total** | **131** | **0** | **6** | |

**Defects found and fixed during testing:**
- pynetdicom reports a refused TCP connection as "aborted". The message originally blamed the peer; it now uses `EVT_CONN_OPEN` to tell the two apart.
- pydicom's `generate_uid()` defaults to pydicom's UID root, not the 2.25 form required by D-020. Fixed.
- `check-env.ps1` read a stale `$LASTEXITCODE`, and `Select-Object -First` killed native commands early. Fixed.
- The first memory measurement sampled the venv launcher process (3.8 MB) instead of the interpreter. It was re-measured over the whole process tree.
- A flaky test (about 1 run in 4): the privacy test checked that the manifest does not contain the string "1981", but random 2.25 UIDs can contain it. This was a test bug, not a leak. The test now checks the full birth-date forms, and had 0 failures in 15 repeated runs.

**Failure scenarios (brief §26):**

| # | Scenario | Verified how |
|---|---|---|
| 1 | Orthanc unavailable | Simulator: connection refused (real socket). Backend: mock outage, checkpoint unchanged. Harness exit 2 when it is really absent. |
| 2 | Incorrect port | Real (closed port) |
| 3 | Incorrect called AET | Real rejection by the test SCP; not retried |
| 4 | Association rejected | Real (test SCP) plus mock transient/permanent cases |
| 5 | Malformed file | Real files (text and truncated) |
| 6 | Unsupported transfer syntax | Real file (RLE UID); unaccepted SOP class leads to NO_ACCEPTED_CONTEXT |
| 7 | Interrupted transmission | Real local abort and real peer abort, then `retry` |
| 8 | Incomplete study | Evaluator + poller (mock) |
| 9 | Instance sent twice | Real SCP (same UIDs); mock poller idempotency. **Orthanc's own behaviour is unverified (V-02).** |
| 10 | Conflicting SOP UID | Mock poller collision |
| 11 | Missing patient identifier | Rule tests |
| 12 | Missing issuer | Rule tests + mock poller |
| 13 | Accession conflict | Rule tests |
| 14 | Orthanc restart | **Not verified** |
| 15 | Detection restart | Checkpoint survives reopening the store (mock) |
| 16 | Change-log replay | Mock replay |
| 17 | Missing instance | Mock |
| 18 | Unauthorized HTTP | Client test (mock 401). **Real Orthanc refusal is not verified.** |

**Remaining verification (needs Orthanc):**
- the 6 skipped tests
- the end-to-end demo
- V-02 … V-06 (duplicate status, ID hashing, `/changes` semantics, Reject mode, AET host check)
- the content endpoint used by `--deep`
- restart persistence
- backup and restore

## G. Real DICOM transmission evidence
**Against Orthanc: none.**

The only real transmissions so far were against the local pynetdicom test SCP (not a PACS):

| Item | Value |
|---|---|
| Dataset | SYN-CT-01 (synthetic), modality CT, prepared for fictional NH10025 / ACC-5001 |
| Study Instance UID | A new 2.25 UID generated per run. Measurement runs were temporary and deleted. |
| Expected / transmitted / received by test SCP | 64 / 64 / 64 |
| Failed | 0 |
| Verification status | **Not applicable.** Completeness verification requires Orthanc. |
| DICOMweb retrieval | **Not performed** (needs Orthanc) |

## H. Hardware performance (measured 2026-12-03 unless stated)
**Machine:** i3-12100 (4 cores, 8 threads), 7.7 GB RAM, **only about 0.5–0.8 GB free before any ImageFlow process ran.** The largest consumers were memory compression (~1 GB), Chrome, VS Code and Claude.

| Metric | Measured | Source |
|---|---|---|
| Synthetic generation | CT 64 objects in 0.7 s · MR 20 in 0.5 s · DX 1 in 0.5 s | CLI timing |
| Dataset size | CT 8.5 MB (prepared 8.1 MB) · MR 2.7 MB · DX 2.1 MB | files |
| Preparation (64 instances) | 0.82–0.85 s wall; peak about 56 MB working set | `measurement-simulator-localscp.json` |
| Association establishment | 15–34 ms (loopback, test SCP) | simulator output |
| Transmission (64 instances) | 0.62–0.75 s session; 1.06 s process wall; 0.5 s CPU; peak about 57 MB | same |
| Test SCP process | about 55 MB, 0.1–0.2 s CPU | same |
| System free RAM during send | 709 MB minimum (from 727 MB) | sampled |
| Java harness JVM (`status`, -Xmx128m, SerialGC, H2) | peak about 111 MB working set, 1.3 s | `measurement-harness-jvm.json` |
| Backend compile / unit tests | 11 s compile; the full Maven test run takes about 1 minute, including startup | console |

**Not measured, because Orthanc is required:**
- Orthanc memory
- study-detection latency
- verification duration
- DICOMweb timings

**Caveats and bottleneck:**
- Memory was sampled every 50 ms or more, so short peaks may be under-reported.
- **The bottleneck is free RAM, not the ImageFlow components.** With about 0.7 GB free before starting, running Orthanc (estimated at 384 MB or less) alongside the browser and IDE will be tight. Close unused applications before running the demo.

## I. Known issues and limitations
1. **Orthanc is unavailable.** Phase 5 is blocked, and every Orthanc-specific assumption (V-02 … V-06) is still unverified.
2. **No `.gitignore` exists** (your standing instruction). The repository tree now contains `simulator/.venv`, `tools/` (Maven), `backend/target/`, `sample-data/` (synthetic DICOM), and later `simulator/runs/`. **Before any `git init` or commit, the ignore rules must be added:** DATASET_SAFETY_POLICY §7 plus `.venv/`, `tools/`, `target/`, `runs/`, `sample-data/` and `.env`. No commit or push was made.
3. **Simulator:**
   - only uncompressed transfer syntaxes are supported (deliberately: no transcoding)
   - the DX synthetic object has not been validated with `dciodvfy`; IOD validity has been checked only by attribute presence
   - the job file stores fictional demographics in the run directory
4. **Integration component:**
   - no Spring Boot yet; H2 file persistence (single process)
   - manifests are read from local files, not an API
   - the patient registry is a fixture
   - the deep content check relies on Orthanc's `/content/7fe0-0010` endpoint, whose behaviour is unverified
5. **Orthanc DICOM listener:**
   - Orthanc has no DICOM bind-address option that I am aware of. It will listen on all interfaces.
   - Mitigations: `DicomCheckModalityHost` with 127.0.0.1-only modalities, and the Windows firewall, which by default blocks inbound connections for new apps; a non-admin user cannot allow them.
   - Status: **unverified.**
6. **Security:** no browser-facing authorization exists yet. That is Phase 6. Orthanc's HTTP API is loopback-only and authenticated by configuration, but **unverified in practice.**
7. **Brief inconsistency:** the brief proposed AE titles `IMAGEFLOW_SIM` → `IMAGEFLOW`. I kept the Phase 2 design (`IFSIM_<modality>` → `IMAGEFLOW_PACS`), which matches the Orthanc template.

## J. How to run
```powershell
cd "D:\Image Flow"
powershell -ExecutionPolicy Bypass -File scripts\check-env.ps1          # environment check
powershell -ExecutionPolicy Bypass -File scripts\run-tests.ps1          # all automated tests

# --- once Orthanc is available ---
# 1) put Orthanc.exe in tools\orthanc\ and the DICOMweb plugin DLL in tools\orthanc\plugins\
# 2) copy .env.example to .env and set ORTHANC_PASSWORD to a random secret
powershell -ExecutionPolicy Bypass -File scripts\start-orthanc.ps1      # start (loopback, authenticated)
powershell -ExecutionPolicy Bypass -File scripts\orthanc-health.ps1     # health + 401 check + DICOMweb plugin
cd simulator
.venv\Scripts\python -m imageflow_sim echo --config configs\destination.local.json
.venv\Scripts\python -m imageflow_sim prepare --source ..\sample-data\synthetic\SYN-CT-01 --job configs\jobs\demo-ct.json
.venv\Scripts\python -m imageflow_sim send --run runs\<manifestId>
cd ..
powershell -ExecutionPolicy Bypass -File scripts\harness.ps1 poll        # detect received studies
powershell -ExecutionPolicy Bypass -File scripts\harness.ps1 status      # list studies and states
powershell -ExecutionPolicy Bypass -File scripts\demo.ps1                # complete demonstration (writes docs\evidence\phase5\demo-*.json)
powershell -ExecutionPolicy Bypass -File scripts\stop-orthanc.ps1        # stop

# --- offline simulator demo without Orthanc (test SCP, NOT a PACS) ---
simulator\.venv\Scripts\python simulator\tools\local_test_scp.py 11112   # in a second terminal
cd simulator; .venv\Scripts\python -m imageflow_sim send --run runs\<manifestId> --port 11112
```

## K. Next steps
**Before Phase 6, unblock Phase 5.** Any one of these works:
- (a) Download the Orthanc Windows 64-bit standalone executable and the DICOMweb plugin from `orthanc.uclouvain.be/downloads/windows-64/` on another network, and copy them into `tools\orthanc\`.
- (b) Ask IT to allow that host.
- (c) Ask IT for a WSL distribution plus Docker Engine.

Then run `scripts\demo.ps1` and the 6 skipped tests, and resolve V-02 … V-06. Expect about 2–4 h if nothing surprising appears.

**Phase 6 — Secure OHIF Viewer Integration (not started):**
- Spring Boot application shell:
  - wire in the integration component
  - PostgreSQL + Flyway: a project-owned instance, **not** the pre-existing one on 5432, which needs a decision (portable PostgreSQL binaries vs keeping H2 for development)
  - the manifest API, replacing local file reading
- Authentication: session cookies + CSRF.
- The authorized DICOMweb gateway:
  - allow-list
  - study-level authorization
  - streaming
  - URL rewriting
  - 404 for unauthorized access
- nginx and same-origin hosting of the pinned OHIF build. The V-08 spike: cookie authentication, CSP and disabling the study list.
- Technician preview of incomplete studies, with a warning.
- Gateway security tests (TC-SEC-03 … 06, 13).

Phase 6 will not start without your approval.
