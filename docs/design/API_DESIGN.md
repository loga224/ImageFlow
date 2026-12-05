# API Design (REST, v1)

Status: **design.** Nothing is implemented. An OpenAPI 3.1 document will be generated from code (springdoc) in Phase 6 and must match this design.

## 1. Conventions
- **Base path:** `/api/v1`. JSON (`application/json`), UTF-8. Field names in `camelCase`. Timestamps in ISO-8601 UTC. IDs are UUID strings.
- **Authentication:**
  - Users: session cookie `IFSESSION` (HttpOnly, SameSite=Strict, plus Secure under TLS).
  - Services: header `X-ImageFlow-Api-Key`.
- **CSRF:** Spring `CookieCsrfTokenRepository`. The SPA sends the `X-XSRF-TOKEN` header on POST, PUT, PATCH and DELETE. API-key endpoints are exempt.
- **Pagination:** `?page=0&size=25` (max 100), with `sort=field,asc|desc` on whitelisted fields only. The response body is:
  ```json
  { "items": [...], "page": 0, "size": 25, "totalItems": 132, "totalPages": 6 }
  ```
- **Concurrency:** mutable resources return `ETag: "v<version>"`. PUT and PATCH require `If-Match`. A mismatch returns `412`.
- **Errors:** RFC 9457 `application/problem+json`:
  ```json
  { "type": "urn:imageflow:problem:validation", "title": "Validation failed", "status": 400,
    "detail": "One or more fields are invalid.", "instance": "/api/v1/patients",
    "correlationId": "4f0c…", "errors": [ { "field": "birthDate", "code": "PAST_DATE_REQUIRED", "message": "Birth date must be in the past." } ] }
  ```
  Responses never include stack traces, SQL or Orthanc details.

| Status | Used for |
|---|---|
| 200 / 201 / 204 | OK / created (with `Location`) / no content |
| 400 | Validation, malformed input |
| 401 | Not authenticated or session expired |
| 403 | Authenticated but the permission is missing (role-level), or a CSRF failure |
| 404 | Not found **or not visible to this user** (object-level denial; D-022) |
| 409 | Business-rule conflict (duplicate identifier, invalid state transition, final report edit) |
| 412 | ETag mismatch |
| 423 | Account locked |
| 429 | Login throttling |
| 502 / 503 / 504 | PACS error / dependency down / PACS timeout |

The Permission column below refers to the role matrix P01–P23 in [SECURITY_REQUIREMENTS](../security/SECURITY_REQUIREMENTS.md). "Own" means the object-level rule applies.

## 2. Authentication
| Method & path | Body → Response | Permission | Notes |
|---|---|---|---|
| GET `/auth/csrf` | → 204 (sets the XSRF cookie) | public | |
| POST `/auth/login` | `{username, password}` → 200 `{user}` | public | 401 on bad credentials (generic message); 423 when locked; audited |
| POST `/auth/logout` | → 204 | authenticated | invalidates the session |
| GET `/auth/me` | → `{id, username, displayName, role, permissions[], mustChangePassword}` | authenticated | the UI builds navigation from `permissions` |
| POST `/auth/password` | `{currentPassword, newPassword}` → 204 | authenticated | min 12 chars; not equal to the username |

## 3. Users (P02)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| GET `/users?role=&enabled=&q=` | — | page of `UserSummary` | |
| POST `/users` | `{username, displayName, role, temporaryPassword}` | 201 `User` | `mustChangePassword=true`; audited USER_CREATED |
| PATCH `/users/{id}` | `{displayName?, role?, enabled?}` + If-Match | 200 | cannot disable or demote yourself (409) |
| POST `/users/{id}/password-reset` | `{temporaryPassword}` | 204 | |

## 4. Patients (P03–P05)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| GET `/patients?q=&identifier=&issuer=&page=` | `q` = name prefix (≥ 2 chars) or exact identifier | page of `PatientSummary` | Referring doctor: own-order patients only |
| POST `/patients` | `PatientCreate` | 201 `Patient` | 409 `urn:imageflow:problem:duplicate-identifier` |
| GET `/patients/{id}` | — | `Patient` (+ identifiers) | |
| PATCH `/patients/{id}` | `{familyName?, givenName?, birthDate?, sex?, reason}` + If-Match | 200 | ADMIN only; the reason is 10–500 chars |
| GET `/patients/{id}/orders` | — | page of `OrderSummary` | |
| GET `/patients/{id}/studies` | — | page of `StudySummary` | MATCHED studies only |

`PatientCreate` validation:
- `identifierValue`: 1–64 chars, `^[A-Za-z0-9._-]+$`, no spaces. Trailing spaces are rejected rather than trimmed silently.
- `issuer`: defaults to `IMAGEFLOW-DEMO`, same pattern.
- `familyName` and `givenName`: 1–64 chars, letters, spaces, `'` and `-`, and no `^` (it is reserved by DICOM PN).
- `birthDate`: a past date, after 1900-01-01.
- `sex`: one of M, F, O, U.

## 5. Exam catalogue and orders (P06–P08)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| GET `/exam-types` | — | `[ {code, display, modality} ]` | |
| GET `/orders?status=&modality=&mine=&patientId=&q=&page=` | | page of `OrderSummary` | Referring doctor: forced `mine=true` |
| POST `/orders` | `{patientId, examCode, requestingUserId?, clinicalNote?}` | 201 `Order` (with generated `orderNumber`, `accessionNumber`) | Referring doctor: the requester is self, and any `requestingUserId` is ignored. ADMIN must provide it. |
| GET `/orders/{id}` | | `Order` + linked study summary | |
| POST `/orders/{id}/cancel` | `{reason}` | 200 | 409 if a study is linked |
| GET `/orders/{id}/simulator-job` | | `application/json` job file `{orderNumber, accessionNumber, patientId, issuer, familyName, givenName, birthDate, sex, modality, studyDescription}` | TECHNICIAN, ADMIN; audited |

`clinicalNote` (optional, ≤ 500 chars) holds fictional free text such as the requested indication.

## 6. Studies and worklists (P09–P11)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| GET `/studies?view=radiology\|technician\|all&identityState=&completenessState=&modality=&from=&to=&q=&page=` | | page of `StudySummary` | `view=radiology` = AVAILABLE and unreported first. Visibility is filtered by role. |
| GET `/studies/{id}` | | `StudyDetail`: states, reasons, flags, patient and order (if matched), series list, completeness counts (expected / transmitted / received), timeline | Unmatched studies: only ADMIN and TECHNICIAN can see them (queue context) |
| GET `/studies/{id}/transmissions` | | `[TransmissionSummary]` | |
| POST `/studies/{id}/completeness-confirmation` | `{reason}` | 200 | TECHNICIAN; AWAITING_VERIFICATION only (409 otherwise). In Release A-minimal this is **API only, with no UI button** (D-025). |
| POST `/studies/{id}/viewer-launch` | — | `{launchUrl, expiresAt}` | Checks P10; audits STUDY_VIEWED; 404 if not visible |

`StudySummary`:
```json
{ "id": "…", "studyInstanceUid": "2.25.…", "accessionNumber": "ACC-5001", "modality": ["CT"],
  "description": "CT Chest", "studyDate": "2026-12-02",
  "patient": { "id": "…", "displayName": "KUMAR, Ravi", "identifier": "NH10025", "issuer": "IMAGEFLOW-DEMO" },
  "identityState": "MATCHED", "completenessState": "COMPLETE", "available": true,
  "receivedInstances": 64, "expectedInstances": 64, "reportStatus": "DRAFT", "lastReceivedAt": "…" }
```

## 7. Reconciliation (P12, P13)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| GET `/reconciliation/queue?reason=&page=` | | page of `QueueItem` (DICOM identity as received, reasons, candidates by exact ID) | ADMIN, TECHNICIAN (read) |
| GET `/studies/{id}/identity-decisions` | | `[IdentityDecision]` (rule results R0–R11) | ADMIN, TECHNICIAN |
| POST `/studies/{id}/reconciliation/link` | `{patientId, orderId, reason}` + If-Match | 200 `StudyDetail` | ADMIN. Server re-validation (order belongs to the patient, modality matches, order not linked or cancelled, no UID collision) → 409 with a specific `type`. |
| POST `/studies/{id}/reconciliation/reject` | `{reason}` + If-Match | 200 | ADMIN |
| (Release B) `…/unlink`, `…/reevaluate` | | | deferred (A-minimal) |

The reason is 10–500 chars. Every action writes `identity_decision` and `audit_event` in one transaction.

## 8. Transmissions — simulator API (P22, API key)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| POST `/transmissions` | `TransmissionAnnouncement` (before sending) | 201, or 200 if `jobId` already exists with an identical payload; 409 if the payload differs | `status=ANNOUNCED` |
| PUT `/transmissions/{jobId}/result` | `TransmissionResult` (after sending, including partial) | 200 | idempotent; 409 if the instance set differs from the announcement |
| GET `/transmissions/{jobId}` | | `Transmission` with per-series expected / transmitted / received | API key or ADMIN/TECHNICIAN session |

The schemas are in [DICOM_INTEGRATION_DESIGN §5](DICOM_INTEGRATION_DESIGN.md#5-transmission-manifest-v1). Validation:
- UIDs match `^[0-9]+(\.[0-9]+)*$` with length ≤ 64.
- Each `sopInstanceUid` is unique within the job.
- `expectedCount` equals the number of listed instances.
- Payloads are ≤ 2 MB.

## 9. Reports (P15–P18)
| Method & path | Request | Response | Notes |
|---|---|---|---|
| GET `/studies/{id}/report` | | `Report` or 404 | Referring doctor: FINAL and own only |
| POST `/studies/{id}/report` | `{findings?, impression?}` | 201 DRAFT | RADIOLOGIST; the study must be AVAILABLE (409) |
| PUT `/reports/{id}` | `{findings, impression}` + If-Match | 200 | author only (403); FINAL → 409; ≤ 20,000 chars per field |
| POST `/reports/{id}/finalize` | `{confirm: true}` + If-Match | 200 FINAL | both fields non-empty (400); order → REPORTED |

## 10. Audit (P20)
| Method & path | Request | Response |
|---|---|---|
| GET `/audit-events?from=&to=&actorId=&action=&objectType=&objectId=&outcome=&page=` | `from`/`to` required, range ≤ 31 days | page of `AuditEvent` |

In Release A-minimal this is **API only, with no UI** (D-025). The UI screen is designed for Release B.

## 11. System and dashboard
| Method & path | Response | Permission |
|---|---|---|
| GET `/actuator/health` (not under `/api`) | `{status}` only | public, for compose health checks; never shows details |
| GET `/api/v1/system/status` | `{overall, components: {database, orthanc, ingestion: {lastSeq, orthancLastSeq, lag, lastPollAt, openErrors}}, storage: {usedMb, capMb}}` | ADMIN full; TECHNICIAN summary |
| GET `/api/v1/dashboard/summary` | role-scoped counts (see UI_UX_DESIGN §3) | authenticated; counts are filtered by role visibility |
| GET `/api/v1/activity?limit=20` | recent domain events visible to the user (derived from domain timestamps, **not** the audit table, for non-admins) | authenticated |

## 12. Authorized DICOMweb (gateway, not under `/api/v1`)
- **Base:** `/dicomweb`.
- **Authentication:** session cookie, sent automatically by same-origin OHIF fetches. CSRF does not apply because the gateway is GET only.

| Allowed (GET only) | Check |
|---|---|
| `/dicomweb/studies?StudyInstanceUID={uid}[&includefield=…]` | `uid` authorized; all other filters are dropped |
| `/dicomweb/studies/{uid}/series` | study authorized |
| `/dicomweb/studies/{uid}/metadata` | study authorized; response URLs rewritten |
| `/dicomweb/studies/{uid}/series/{s}/metadata` | `s` ∈ study (DB check) |
| `/dicomweb/studies/{uid}/series/{s}/instances` | `s` ∈ study |
| `/dicomweb/studies/{uid}/series/{s}/instances/{i}/frames/{f}` | `i` ∈ `s` ∈ study |
| `/dicomweb/studies/{uid}/series/{s}/instances/{i}` | as above |
| `/dicomweb/studies/{uid}/series/{s}/instances/{i}/rendered` and `/thumbnail` | as above |

Everything else returns 403, 404 or 405 as defined in [SECURITY_DESIGN §4](SECURITY_DESIGN.md#4-dicomweb-gateway).
