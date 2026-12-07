# Phase 13 — Final Verification, Review, Security Audit and Release (ImageFlow v1.0.0)

| | |
|---|---|
| Date | 2026-12-07 |
| Version | **1.0.0** (backend, frontend, simulator, FHIR CapabilityStatement) |
| Environment | Windows 11, i3-12100 (4C/8T), 7.7 GB RAM; user-level only; synthetic data only |
| Publication | GitHub `loga224/ImageFlow`. URLs, the CI result and the tag are recorded in [PUBLICATION_RECORD.md](PUBLICATION_RECORD.md), written after tagging so the release tag never moves |
| Independent review | **PMF-00 remains open.** This report is the developer's technical self-review, not independent approval or certification |

> ImageFlow is a non-clinical healthcare interoperability portfolio project using synthetic data. It is not intended for
> clinical diagnosis, patient treatment or production healthcare deployment.

## 1. Technical review: findings and fixes

All of the following were verified against the running system (§3–§5). Defects found during this review:

| # | Finding | Severity | Resolution |
|---|---|---|---|
| R1 | **Corrupted UI text.** `frontend/src/ui.tsx` held double-encoded characters (`Â·`, `â€¦`, `â€™`), visible in list pagers, "Loading…", "Matching…" and the "Couldn’t load this" error. Cause: a PowerShell 5 re-encode during RC preparation. It was present in the RC commits | Release-blocking (visible defect) | Exact reversal of the re-encoding. Regression tests: rendered text, plus a mojibake scan of all frontend sources, shown to fail on an injected sample |
| R2 | Dead code: an unused per-session "authorized studies" cache in the DICOMweb gateway, written on every image request and never read | Minor | Removed; authorization is evaluated on every request |
| R3 | Test-only `FixtureRegistry` shipped in production sources, plus an unused fixture JSON | Minor | Moved to test sources; dead loader and JSON removed |
| R4 | Test-harness labels and encoding: one restart step label overclaimed AWAITING_VERIFICATION; simulator output was decoded with the console code page | Cosmetic (tooling) | Corrected |

**Confirmed working, no change needed** (§3–§5):
- simulator C-ECHO and C-STORE; synthetic CT, MR and DX generation;
- Orthanc ingestion; DICOMweb gateway; OHIF;
- patients, orders, detection, completeness, reconciliation, reports;
- RBAC and study-level authorization; audit; responsive UI; FHIR.

No mock responses exist in production code: the only `Mock` or `Fake` classes are under `backend/src/test`.

## 2. Security audit

### 2.1 Previously found vulnerabilities: re-tested on this build

| Item | Evidence (this run) |
|---|---|
| Duplicate `StudyInstanceUID` authorization bypass | `SecurityRegressionTest.gatewayRejectsParameterSmugglingAndProxyAbuse` returns 400. The runtime smoke test re-confirms that Orthanc itself returns the **second** study for two parameters, so the fix is necessary |
| Cross-patient / referring-doctor escalation, BOLA | `objectLevelAccessAcrossDoctorsAndPatients`; role matrix `roleMatrixIsEnforcedServerSide` (13 endpoints × 4 roles + unauthenticated) |
| Session invalidation after a role change or account disable | `disabledOrRoleChangedUserLosesSessionImmediately` |
| Oversized authentication requests | `oversizedAndChunkedBodiesAreRejectedBeforeParsing` (413 / 411); runtime: a 3 MB login body returns 413 |
| Login rate limiting, account enumeration | `lockedAndUnknownAccountsGiveTheSameAnswerAndSprayingIsRateLimited` |
| SQL injection, XSS | `injectionAttemptsAreInertAndErrorsLeakNothing`; `SpringAdvisoryGuardTest.validationErrorsNeverEchoInput`; FHIR narrative escaping (`FhirApiTest`) |
| CSRF | `csrfRequiredForStateChanges`; runtime: a state change without a token returns 403 |
| DICOMweb gateway bypass, path traversal, SSRF | runtime: 11 traversal and proxy-abuse paths all 4xx with no PACS content; the gateway forwards only to the fixed Orthanc base, on allow-listed paths |
| Unauthorized FHIR access | `FhirApiTest` (cross-patient, paging links, drafts, unverified studies); E2E step 24 |
| Direct Orthanc access | runtime: Orthanc REST returns 401 without credentials; HTTP bound to 127.0.0.1 only |
| Final report modification | `reportLifecycle` (API 409, database trigger); `FhirApiTest` (final reports cannot be deleted) |
| Stale PIDs and accidental termination | `Get-OwnedProcess` verifies the executable or jar. Tested with a reused PID (Firefox `crashhelper.exe`) and a fake PID file pointing at an unrelated process; neither was trusted or stopped. The restart-recovery run stopped and started only ImageFlow's processes |
| Credential exposure and sensitive information | runtime: no secrets or patient names in logs; §6 repository audit |

**Result:** 0 open applicable vulnerabilities in ImageFlow's code.

### 2.2 Dependency vulnerability assessment (fresh, 2026-12-07)

| Ecosystem | Tool | Result |
|---|---|---|
| Frontend (npm, production + development) | `npm audit` | **0 vulnerabilities** |
| Simulator (Python) | `pip-audit` (throw-away venv) | **0 known vulnerabilities** |
| Backend (Maven runtime, 88 artifacts) | OSV.dev batch query | 3 advisories in Spring Framework 6.2.19, assessed below; all other earlier findings resolved by upgrades (HAPI FHIR 8.12.1; Tomcat 10.1.62; Jackson 2.21.9; PostgreSQL JDBC 42.7.15; Log4j 2.25.6; OpenTelemetry 1.68.0; commons-lang3 3.22.0; Guava 33.8.0) |
| HAPI FHIR | OSV.dev | FHIR core 6.9.12: no open advisories |
| Orthanc 1.13.1, DICOMweb 1.24, OHIF plugin 1.8 / OHIF v3 | external binaries, not redistributed | The OHIF bundle runs only inside the authenticated `/ohif` path with a dedicated CSP. Orthanc HTTP is loopback-only and authenticated, and the browser never reaches it. No OSV ecosystem covers these Windows binaries, so they are not machine-scanned |

**Spring Framework advisories** (vendor pages read at spring.io/security; GitHub's database rates two of them Critical,
while Spring rates them Medium or Low):

| | CVE-2026-47884 (GHSA-pc63-qcmh-9cmg) | CVE-2026-47890 (GHSA-j9f9-w8pj-32f8) | CVE-2026-59281 (GHSA-549f-4rpc-3rw9) |
|---|---|---|---|
| Title | Improper Path Limitation in XsltView | SSE stream corruption while rendering fragments | XSS via EscapedErrors |
| Severity | Spring: Medium · GHSA: Critical (9.8) | Spring: Low · GHSA: Critical (9.8) | Spring: Medium · GHSA: Moderate |
| Installed | spring-webmvc 6.2.19 | spring-webmvc 6.2.19 | spring-web 6.2.19 |
| Fixed | 7.0.9 (OSS); 6.2.20 enterprise-support only | 7.0.9 (OSS); 6.2.20 enterprise only | 7.0.9 (OSS); 6.2.20 enterprise only |
| Vendor precondition | "Use of `XsltView` … `/**` mapping that results in view rendering … view name not explicitly specified" | the application sends view fragments to clients over SSE **and** the attacker controls streamed data | an `Errors` instance **with HTML escaping enabled** whose field errors are rendered through the no-argument accessors |
| ImageFlow | no XSLT view or resolver beans; the only view-rendering handlers are the SPA shell (fixed `forward:/index.html`) and Spring Boot's error page (fixed `error`, resolved to the non-XSLT whitelabel view) | no SSE emitters, no fragment rendering, no streaming view handlers | no server-side views; validation errors are serialized to JSON with fixed messages; no `EscapedErrors` or `RequestContext` usage |
| Reachability | **Not reachable** | **Not reachable** | **Not reachable** |
| Evidence and mitigation | `SpringAdvisoryGuardTest.noXsltViewRendering`, `noSseNoFragmentsAndOnlyExplicitViewNames`, `noReferencesToAffectedApisInImageFlowCode` (bytecode scan of 50+ classes) | same guards | `noReferencesToAffectedApisInImageFlowCode`, `validationErrorsNeverEchoInput` |
| Residual risk | Low: a future change could introduce the feature; the guard tests would then fail the build | Low | Low |

**Decision:** non-blocking. Remedy: a Spring Boot 4 / Spring Framework 7 migration, deliberately not done in this
release because no applicable vulnerability requires it.

## 3. Automated tests (final run on the release code)

| Suite | Result |
|---|---|
| Simulator (pytest, including 6 real-Orthanc tests) | **79 passed** |
| Backend (JUnit + embedded PostgreSQL 16 + production migrations) | **94 passed**: ApiIntegration 15, FhirApi 8, SecurityRegression 9, **SpringAdvisoryGuard 4**, ChangePoller 16, CompletenessEvaluator 9, IdentityMatcher 24, OrthancClient 9 |
| Frontend (Vitest) and type-checked build | **15 passed** (UI 10, FHIR 3, encoding 2); build OK |
| **Total** | **188 passed, 0 failed, 0 skipped** |

The baseline was 182. The 6 new tests are the 4 advisory guards and 2 encoding regression tests; no test was removed or
weakened. The exact final run is recorded in [PUBLICATION_RECORD.md](PUBLICATION_RECORD.md).

## 4. End-to-end, browser, responsive and FHIR verification (real stack)

`scripts\measure-under-load.ps1` ran `run-live-checks.ps1`. **All 9 groups passed** (2026-12-07 09:41,
[live-checks-20261207-094143.json](evidence/phase13/live-checks-20261207-094143.json)):

| Group | Result |
|---|---|
| API end-to-end | CT 19/19, MR 18/18, DX 18/18 steps. Brief steps 1–19 covered; step 20 by the CT mismatch study entering reconciliation (hidden from radiologists) |
| Browser end-to-end (Chrome) | 22/22 steps, 0 JS errors, including reconciliation **link and reject through the UI** (brief step 21). Edge: 22/22 earlier the same day on the preceding build |
| Responsive + keyboard + 200 % zoom | 528 page checks, 0 failures, 22 viewports; keyboard pass; viewer renders in desktop, phone-portrait and phone-landscape layouts |
| Firefox 162 (Gecko) | 75 checks, 0 failures; OHIF renders |
| OHIF render | CT 2.10 s, MR 2.06 s, DX 2.21 s; 0 direct PACS requests; JS heap 26–31 MB |
| Viewer interaction | mouse scroll, window/level and zoom; **emulated** touch drag and pinch at 390×844 and 844×390 |
| Runtime security | 32/32 |
| **Restart recovery (brief step 22)** | Backend crashed; 64 CT instances C-STORE'd while it was down; after restart the study was detected, matched and referenced exactly once (64). It is correctly *not* complete (no manifest: `RECEIVING / NO_MANIFEST`). All existing records and the FINAL report were unchanged, and FHIR still served it. A full stack restart (backend, Orthanc, PostgreSQL) also preserved everything ([restart-recovery.json](evidence/phase13/restart-recovery.json)) |

**FHIR R4:**
- `FhirApiTest` validates Patient, ImagingStudy, DiagnosticReport, searchset Bundles, the CapabilityStatement and
  OperationOutcome with the HAPI R4 validator: 0 errors, plus a negative control.
- Identifier systems, references, paging links that re-apply authorization, content types, 401/403/404/405/406 outcomes
  and cross-patient denial are all tested.
- E2E steps 21–24 retrieve all three resources for real C-STORE'd studies; every value comes from application data.
- No HL7 certification or full conformance is claimed.

**Not performed:** physical phone or tablet testing; Safari/WebKit.

## 5. Performance and hardware (measured)

Memory was sampled every 2 s, 234 samples, during the full live run
([hardware-under-load.json](evidence/phase13/hardware-under-load.json)). The minimum of 0 for some processes comes from
the restart windows.

| Measurement | Value |
|---|---|
| Backend JVM (`-Xmx256m`) | avg 285 MB, peak 293 MB |
| Orthanc | avg 94 MB, peak 123 MB |
| PostgreSQL | avg 59 MB, peak 74 MB |
| Headless test browsers | up to 844 MB |
| Free system RAM | min 324 MB, avg 783 MB (of 7,877 MB; IDEs and the owner's browsers were also running) |
| DICOM transmission | CT 64 instances in 1.03 s, MR 20 in 0.53 s, DX 1 in 0.38 s |
| Study detection → verified/matched | 6.1 s / 4.0 s / 4.1 s (5 s poll interval) |
| OHIF first rendered image | 2.1 / 2.1 / 2.2 s |
| FHIR response time | 7.3–29.5 ms |

**Limitation:** the stack fits comfortably in 8 GB, but running the browser test suite alongside IDEs leaves little
headroom.

## 6. Repository safety and privacy audit

| Check | Result |
|---|---|
| gitleaks 8.30.1 (release checksum verified), full git history | **no leaks** |
| gitleaks, every file intended for publication (tracked + untracked, not ignored) | **no leaks** |
| Exact `.env` secret values in every revision | **0** |
| Employer or personal identifiers, private IPv4 ranges, user-profile paths, tokens and private keys (history + files) | **0** |
| Commit identities | GitHub noreply address of `loga224` (verified against the account id). The repository-local identity is now "Loganathan R." with the same noreply address; global git config unchanged |
| Ignored and not published | `.env`, `tools/` (Orthanc, PostgreSQL, Maven binaries), `sample-data/` (DICOM), runtime data, logs, `.venv`, `node_modules`, `dist`, `target` |
| Content | All patients, names, identifiers, studies and reports in fixtures, evidence and screenshots are fictional or synthetic. Demo accounts are fictional personas. No hospital network information |
| Third-party assets | none bundled: no fonts, icons, vendored libraries or external images; screenshots are self-made |

## 7. Licence verification

- **ImageFlow code:** MIT, © 2026 Loganathan R. The licence applies to the original source only.
- **Orthanc and its plugins** (GPL-3.0 / AGPL-3.0): not redistributed; used as a separate process. OHIF (MIT) is served
  from the user's own Orthanc OHIF plugin.
- **PostgreSQL:** not redistributed; fetched by the user via a script.
- **Libraries:** HAPI FHIR, Spring, Jackson, Tomcat (Apache-2.0), PostgreSQL JDBC (BSD-2), pydicom and pynetdicom (MIT),
  React and Vite (MIT), lucide-react (ISC) are used under their licences.
- **Notices:** [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) lists the licences and the HL7/DICOM trademarks.
- **Result:** no licensing violation identified.

## 8. Reproducibility

The Phase 12 clean-clone verification still applies, since only versions, documentation, tests and the encoding fix
changed: frontend, backend and simulator build and test from a fresh clone, and `setup-postgres.ps1` and the `.env`
generation work. CI on GitHub repeats the clean build; see the publication record. **Not verified:**
`setup-orthanc.ps1` on a clean machine, because the installer is not available in this environment.

## 9. Release gates

| Gate | Status |
|---|---|
| No unresolved release-blocking defects | ✅ (R1 fixed) |
| No unresolved applicable high or critical vulnerabilities | ✅ (§2.2: the three Spring advisories are not reachable and guarded) |
| No secrets in published files or history | ✅ (§6) |
| No real patient information | ✅ |
| No licensing violations | ✅ (§7) |
| Local automated tests | ✅ 188/188 |
| Real DICOM integration | ✅ (§4) |
| Critical authorization tests | ✅ |
| FHIR validation tests | ✅ |
| Working application demonstration | ✅ (clean demo data seeded; screenshots captured from it) |
| Accurate installation documentation | ✅ (README; the Orthanc clean-machine step is labelled unverified) |
| GitHub Actions (release tag requires this) | see [PUBLICATION_RECORD.md](PUBLICATION_RECORD.md) |

## 10. Remaining limitations (non-blocking, documented)

1. **Device testing:** no physical mobile or tablet testing and no Safari/WebKit testing; touch was verified by
   emulation only.
2. **Spring 6.2 advisories:** not reachable and guarded; the remedy is Spring Boot 4.
3. **`setup-orthanc.ps1`:** not verified on a clean machine.
4. **Deployment:** no Docker deployment, TLS, backup tooling or high availability; localhost demonstration only.
5. **OHIF prior studies:** intentionally unavailable.
6. **FHIR validation scope:** terminology checked in memory only; `resultsInterpreter` is display-only.
7. **Independent review:** **no independent external review (PMF-00 open).**

## 11. Startup

```powershell
scripts\init-demo.ps1             # first run (.env, checks, build, start, demo data)
scripts\start-imageflow.ps1       # http://127.0.0.1:8080 — admin / tech / rad / refdoc / refdoc2 (password in .env)
scripts\run-tests.ps1 ; scripts\run-live-checks.ps1
scripts\stop-imageflow.ps1
```
