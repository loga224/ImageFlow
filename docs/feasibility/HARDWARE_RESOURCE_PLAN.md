# Hardware Feasibility and Resource Budget

| Field | Value |
|---|---|
| Work package | WP-08 |
| Target machine | Windows 11, **8 GB RAM**, personally owned (owner statement, 2026-12-02) |
| Status | **ESTIMATES ONLY. Nothing has been measured.** Measurement happens in Phase 3 (TC-RES-01 … 07). |

> Every number below is an engineering estimate based on typical published or observed footprints of these components, not on measurement on the target machine. It must be replaced with measured values in Phase 3 before any feasibility claim is made.

## 1. Proposed environment approach
- **Docker Engine inside a WSL2 Ubuntu distribution, without Docker Desktop** (D-012). Reasons:
  - It avoids Docker Desktop's extra VM and UI processes, an estimated 300–700 MB saving.
  - It avoids Docker Desktop's licensing terms, which are free for personal use; this keeps constraint 9 straightforward.
- **Cap the WSL2 VM** in `%UserProfile%\.wslconfig` with `memory=3584MB`, `swap=4GB` and `processors=` (half the cores). This is proposed and applied in Phase 3.
- **Enable WSL2 memory reclaim**, `autoMemoryReclaim=gradual` (availability depends on the WSL version; verify in V-11).
- **Run builds and tests inside WSL2.** The IDE is VS Code with Remote-WSL, which is lighter than IntelliJ. IntelliJ is permitted but must not run alongside the demo profile.

## 2. Per-component budget (estimates)

| Component | Estimated memory | Proposed ceiling | Starts after | Must run continuously? | Optimization | Bottleneck risk |
|---|---|---|---|---|---|---|
| Windows 11 + background | 2.5–3.5 GB | n/a. Close non-essential apps; disable startup apps during demos. | — | Yes | Trim startup apps | **High**: the largest consumer |
| WSL2 VM kernel + page cache | 0.2–0.5 GB plus cache | Included in the 3.5 GB WSL cap | — | While working | `autoMemoryReclaim` | Medium: cache growth |
| dockerd + containerd | 80–200 MB | — | WSL | While working | — | Low |
| Orthanc + DICOMweb plugin (SQLite index) | 60–250 MB (peaks during ingest and metadata generation) | `mem_limit: 384m` | — | Yes (core) | SQLite index (D-013), small `MaximumStorageSize`, no other plugins | Medium: metadata generation for large series |
| PostgreSQL | 80–200 MB | `mem_limit: 256m`, `shared_buffers=64MB`, `max_connections=20` | — | Yes (core) | Small pool (HikariCP max 5) | Low |
| Spring Boot backend (Java 21) | 350–650 MB RSS | `-Xmx384m -XX:MaxMetaspaceSize=128m -Xss512k`, `mem_limit: 640m` | PostgreSQL, Orthanc | Yes (core) | Serial or G1 GC tuning, lazy initialization in dev, no unused starters | Medium |
| nginx (static UI + OHIF, reverse proxy) | 10–30 MB | `mem_limit: 64m` | backend | Viewer and demo profiles | Static builds only | Low |
| React dev server (Vite) | 200–500 MB | Not in the demo profile | — | **No**, only while doing frontend work | Use a built bundle otherwise (D-017) | Medium in dev |
| Browser: ImageFlow UI + OHIF tab | 0.6–1.5 GB (CT volume caching) | 1 browser, ≤ 3 tabs; OHIF cache limit configured | — | During demo | A 64-slice 256² CT needs about 8 MB of raw pixels; a 128-slice 512² CT about 64 MB, plus decoding and texture overhead | **High** |
| Python simulator | 60–200 MB | Process per job | Orthanc | **No**, runs per job | Stream files one at a time; do not load the whole dataset | Low |
| IDE: VS Code (+ Java/Python extensions) | 0.5–1.2 GB (the Java language server is significant) | Close during the demo | — | Dev only | Disable unused extensions; limit Java LS heap | **High** in dev |
| Maven/Gradle build JVM | 0.5–1.0 GB (transient) | `-Xmx512m` for the build | — | Transient | Do not build while the demo stack runs | High, transient |
| Test processes (JUnit + Testcontainers) | 0.5–1.2 GB (transient, plus test containers) | Run the core stack *or* tests, not both | — | Transient | Testcontainers reuse; run tests by group | High, transient |
| Playwright (Chromium) | 0.3–0.6 GB | Transient | demo stack | Transient | Headless, one worker | Medium |
| Datasets on disk | < 100 MB initial | Orthanc `MaximumStorageSize` = 2 GB | — | — | Synthetic, uncompressed | Disk only |

## 3. Profiles and concurrent budgets (estimates)

| Profile | Running | Estimated total | Headroom vs 8 GB |
|---|---|---|---|
| **demo** (minimum concurrent demonstration config) | Windows, WSL (Orthanc, PostgreSQL, backend, nginx), browser with UI and OHIF, simulator when sending. **No IDE, no dev server, no builds.** | ~5.0–6.8 GB | ~1.2–3.0 GB |
| **ingest-dev** | Windows, WSL (Orthanc, PostgreSQL, backend), VS Code, simulator, a light browser tab | ~5.5–7.3 GB | Tight (0.7–2.5 GB) |
| **viewer-dev** | Windows, WSL (Orthanc, PostgreSQL, backend, nginx), browser with OHIF, VS Code (frontend only) | ~5.8–7.5 GB | **Very tight** |
| **test** | Windows, WSL (build + Testcontainers), VS Code | ~5.5–7.5 GB | Tight; do not run the stack at the same time |

**Conclusion (provisional):**
- The **demo** profile appears feasible on paper with moderate headroom.
- The development profiles are tight and need disciplined sequencing.
- This conclusion is unverified until Phase 3 measurements.

## 4. Sequential startup strategy
1. Close non-essential Windows apps. Start WSL.
2. `docker compose --profile core up -d postgres orthanc`, then wait for health.
3. Start the backend, then wait for `/actuator/health` = UP.
4. For viewer or demo: start nginx.
5. Open one browser window.
6. Run the simulator for one job at a time.
7. Shut down in reverse order. Run `wsl --shutdown` after sessions to release memory.

## 5. Initial dataset size (proposal) and rationale

| Dataset | Content | Est. size |
|---|---|---|
| SYN-CT-01 | 1 series, 64 slices, 256×256, 16-bit | ~8.5 MB |
| SYN-MR-01 | 1 series, 20 slices, 256×256, 16-bit | ~2.7 MB |
| SYN-DX-01 | 1 image, 2048×2048, 16-bit (or 1024² initially) | ~8 MB (2 MB) |
| SYN-CT-02 (after Phase 3 measurements) | 1 series, 128 slices, 512×512 | ~64 MB |

Rationale:
- Small studies keep browser and Orthanc memory low and make tests fast and repeatable.
- They are still large enough to exercise multi-instance completeness and duplicate logic.
- The size is increased only after the measured headroom is known.

## 6. Hardware verification procedure (Phase 3, plus the demo check in Phase 10)

| Metric | Tool (free, built-in where possible) | Procedure | Evidence |
|---|---|---|---|
| Total and available RAM | Task Manager / `Get-CimInstance Win32_OperatingSystem` | Idle baseline after reboot, then per profile | Table + screenshot |
| System memory use over time | `typeperf "\Memory\Available MBytes" -si 5` | Log for the whole profile run | CSV |
| Peak per-process memory | `docker stats --no-stream` (loop), Process Explorer / `Get-Process` for vmmem and browser | Sample every 5 s during ingest and view | CSV |
| CPU | `typeperf "\Processor(_Total)\% Processor Time"` and `docker stats` | Same | CSV |
| Disk usage | `docker system df`, Orthanc `/statistics`, folder size | Before and after dataset load | Table |
| DICOM ingestion duration | Simulator start and end timestamps vs StudyRef COMPLETE timestamp | 5 runs per dataset (NFR-PERF-001) | Log extract |
| First-image latency | Browser Performance panel / Playwright timing | 5 cold runs (NFR-PERF-002) | Timings |
| API response time | Scripted requests (for example `curl -w` loop or k6 OSS) | 200 requests (NFR-PERF-003) | p50/p95 |
| Behaviour under memory pressure | Open an additional browser load, then the IDE, while the demo runs; observe swapping, OOM kills, OHIF errors | Record the outcome (TC-RES-06) | Notes + logs |

All results go into `docs/feasibility/HARDWARE_MEASUREMENTS.md` (to be created in Phase 3), with the date, machine state and exact commands.

## 7. Fallback plan (applied in order, if measurements show instability)
1. Reduce the dataset: CT at 64×256², DX at 1024².
2. Lower ceilings: backend `-Xmx256m`, Orthanc `mem_limit 256m`, OHIF cache limit lowered.
3. Strict profile separation: no IDE during demos; use pre-built containers.
4. Reduce WSL cap usage by stopping the nginx and OHIF profile while developing ingestion.
5. Replace the full OHIF deployment with OHIF in "viewer-only" mode against the same gateway. This is still OHIF, but with extensions trimmed in its config (this needs V-08).
6. **Recommend a hardware upgrade to 16 GB RAM** (a low-cost owner decision). This is the most effective mitigation.
7. Last resort: demonstrate the viewer on a smaller MR or DX study and document the limitation honestly.

Out of scope as fallbacks: cloud hosting, because of cost, privacy and the local-only principle. Any such change would need an approved scope change.
