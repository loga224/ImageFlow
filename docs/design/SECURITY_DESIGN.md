# Security Design

Status: **design.** Requirements, the threat model and the role matrix are in [SECURITY_REQUIREMENTS](../security/SECURITY_REQUIREMENTS.md) and [PRELIMINARY_THREAT_MODEL](../security/PRELIMINARY_THREAT_MODEL.md). This document says *how* those requirements will be implemented. Nothing here is verified.

## 1. Spring Security filter chains (ordered)
| # | Matcher | Authentication | CSRF | Notes |
|---|---|---|---|---|
| 1 | `/actuator/health` | none | n/a | Returns `{status}` only; `management.endpoint.health.show-details=never`. All other actuator endpoints are disabled. |
| 2 | `/api/v1/transmissions/**` | `ApiKeyAuthenticationFilter` (`X-ImageFlow-Api-Key` → `service_principal`, kind SIMULATOR) | disabled (no cookies) | Stateless; sessions are never created |
| 3 | `/fhir/**` (Release B) | API key, kind FHIR_CLIENT | disabled | Stateless, read-only |
| 4 | `/dicomweb/**` | session | not needed (GET only; other methods rejected) | Gateway; `authorizeHttpRequests` permits GET only |
| 5 | `/api/v1/**` | session (form-less JSON login at `/api/v1/auth/login`) | `CookieCsrfTokenRepository` + SPA header | Method security `@PreAuthorize("hasAuthority('P09')")` and object checks in services |
| 6 | `/**` | denyAll | | The backend serves no static content; nginx does |

- **Sessions:**
  - Servlet `HttpSession` in memory. A single instance is enough, and a restart logs users out, which is acceptable.
  - 30-minute idle timeout.
  - The session ID changes on login (fixation protection).
  - At most 3 concurrent sessions per user.
- **Login throttling:**
  - Per account: lock for 15 min after 5 failures (FR-SEC-005).
  - Per IP: an in-memory token bucket, 20 attempts per minute, returning 429.
- **Passwords:** `DelegatingPasswordEncoder` with bcrypt, cost 12. The cost is measured in Phase 3 to keep login under about 300 ms on the target CPU.

## 2. Authorization model
- `Permission` enum P01–P23. A static `Map<Role, Set<Permission>>` equals the matrix and is unit-tested against a CSV copy of the matrix (TC-SEC-02).
- **Object-level checks live in one `AccessPolicy` service:**
  ```java
  boolean canViewStudy(User u, Study s) = switch (u.role()) {
    case RADIOLOGIST      -> s.available();
    case REFERRING_DOCTOR -> s.available() && s.order().requestingUserId().equals(u.id());
    case TECHNICIAN       -> s.identityState()==MATCHED && s.completeness() in {RECEIVING, AWAITING_VERIFICATION, COMPLETE};  // pending Q-05
    case ADMIN            -> false;   // metadata via queue only, no pixels
  };
  ```
- Repositories for user-facing lists take a `Visibility` filter derived from the same policy, so lists and detail views can't disagree.
- A denial is converted into a 404 problem response, plus an `ACCESS_DENIED` audit event.

## 3. Cross-patient access prevention
- Every study-scoped request resolves to an ImageFlow `study` row, then runs `AccessPolicy`.
- DICOMweb paths carry series and instance UIDs. The gateway checks that `seriesUid` belongs to that study and `sopUid` belongs to that series, using the PostgreSQL reference tables. This blocks UID splicing (T-06).
- Studies in CONFLICT, UNMATCHED or REJECTED are never viewable.

## 4. DICOMweb gateway
**Pipeline, per request:**
1. **Method:** anything other than GET or HEAD → 405.
2. **Path normalization:** decode once. Reject `..`, `//`, `%2F`, `%5C`, backslashes and NUL with 400. Match the result against the allow-list regexes in [API_DESIGN §12](API_DESIGN.md#12-authorized-dicomweb-gateway-not-under-apiv1); no match → 404.
3. **UID validation:** `^[0-9]+(\.[0-9]+)*$`, ≤ 64 chars.
4. **Study-level QIDO:** `StudyInstanceUID` is required (403 otherwise). All other query parameters are dropped except `includefield`, `limit` and `offset`.
5. **Authorization:**
   - Resolve the study by `study_instance_uid` among MATCHED studies.
   - If there is more than one row, it is a collision, so return 404.
   - Run `AccessPolicy`.
   - The decision is cached per (session, study) for 60 s, which avoids a database hit per frame.
6. **Forward** to `http://orthanc:8042/dicom-web/...` with basic authentication. Only `Accept` and `Range` headers are forwarded, never cookies.
7. **Response:**
   - Stream non-JSON responses (`StreamingResponseBody`, 64 KB buffer).
   - Buffer JSON (≤ 20 MB) and rewrite URLs.
   - Strip `Server` and other Orthanc headers.
   - Map upstream 5xx and timeouts to 502 or 504 with a generic problem body.
8. **Audit:** `STUDY_VIEWED` on `viewer-launch` (once per open), and `ACCESS_DENIED` on each denial. Successful frame fetches are not audited (volume).

**Limits:**
- Upstream connect timeout 3 s, read timeout 30 s.
- At most 8 concurrent upstream requests per session; excess requests wait. This protects memory on the 8 GB machine.

## 5. Orthanc isolation
- The compose network `imageflow-internal` is `internal: true` for postgres and orthanc. Orthanc publishes only `127.0.0.1:4242:4242`.
- Orthanc REST requires the `imageflow-backend` basic-auth user, with its secret from `.env`.
- **There is no admin UI path.** For debugging during development, use `docker compose exec orthanc curl -u … localhost:8042/...`. This is documented in the developer README, and the demo profile never maps 8042.

## 6. Secrets
| Secret | Where |
|---|---|
| PostgreSQL owner and app passwords | `.env` (untracked) → compose env |
| Orthanc backend password | `.env` |
| Bootstrap admin password | `.env`; a change is forced on first login |
| Simulator API key | Generated by `scripts/new-api-key` (Phase 6). The hash is stored in the database; the plain key goes in the developer's `.env.sim`, which is untracked. |

- `.env.example` holds placeholders only.
- The backend fails to start if a required secret is missing or equals a placeholder value.
- The CI secret scanner is gitleaks (MIT, a free GitHub Action).

## 7. Input validation and secure errors
- Bean Validation on every DTO, with an explicit size limit on every string (API_DESIGN).
- JPA only, with no string-built SQL. Sort fields come from whitelists.
- Request body limit of 2 MB on the API, except the manifest (2 MB).
- A global `@ControllerAdvice` maps errors to problem+json. Unknown exceptions return 500 with only the correlation ID; the stack trace goes to the log (without PHI, NFR-PRIV-003).
- **Logging:** JSON logs with `correlationId`. A logback mask converter for patient names and dates is not relied on; instead, the code never logs patient names or DOB, which the log-scan test TC-SEC-12 verifies.

## 8. Browser security
- **CSP (nginx):**
  ```
  default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
  ```
  - `wasm-unsafe-eval` and `blob:` are needed by OHIF codecs and workers. The exact set is verified with the pinned OHIF build (V-08).
  - `style-src 'unsafe-inline'` is a known compromise for OHIF. It is revisited in Phase 8.
- **Other headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **React:** no `dangerouslySetInnerHTML`. Report text is rendered as text with `white-space: pre-wrap`.

## 9. Dependency security
- **GitHub Dependabot:** Maven, npm, pip and Docker.
- **OWASP Dependency-Check** or **Trivy** (filesystem and image scan) in CI. Trivy is preferred: one tool covers images and lockfiles.
- **pip-audit** and **npm audit** (`--omit=dev`) in CI.
- High or critical findings are triaged into KNOWN_ISSUES before any release tag.

## 10. Audit implementation
- `AuditService.record(event)` is called inside the business transaction (`Propagation.MANDATORY`). If it fails, the whole operation rolls back (FR-AUD-005).
- **Denials** happen outside business transactions, so they are written with `REQUIRES_NEW`. A denial event must persist even though the request fails.
- The `imageflow_app` grants make `audit_event`, `identity_decision` and `completeness_event` insert-only (DATABASE_DESIGN).
