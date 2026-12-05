# Security Requirements and Role-Permission Matrix

| Field | Value |
|---|---|
| Work package | WP-07 (requirements part); threats are in [PRELIMINARY_THREAT_MODEL](PRELIMINARY_THREAT_MODEL.md) |
| Status | Draft — proposed. Nothing is implemented or verified. |
| Normative requirement IDs | FR-SEC-001 … 018, FR-VIEW-002 … 006, FR-AUD-001 … 005, NFR-PRIV-001 … 005 (defined in [SRS](../planning/SRS.md)) |

> **Security is built from Phase 6 onward, not at the end.**
> - Authentication and the deny-by-default policy arrive with the first backend endpoint (Phase 6).
> - The imaging gateway and study-level authorization arrive **before** OHIF is connected (Phase 8).
> - No phase may expose Orthanc to the browser, even temporarily for convenience.

## 1. Architecture-level controls

| Area | Control | Requirement |
|---|---|---|
| Network isolation | Orthanc HTTP sits on an internal Docker network only. PostgreSQL is internal only. Only nginx (UI/API) and the Orthanc DICOM port are published, both on 127.0.0.1. | FR-SEC-012, 013, 016 |
| Local-only development | No port forwarding, no tunnels, no LAN binding. Windows firewall rules are unchanged. The project never runs on hospital networks or equipment (constraints 3, 7, 8, 16). | FR-SEC-016 |
| Application-mediated imaging access | The Spring Boot imaging gateway is the **only** route to DICOMweb. It authenticates the session, authorizes the study, allow-lists the endpoint and rewrites URLs. | FR-VIEW-002 … 006 (D-014) |
| Study-level authorization | Per-request check: user × role × study state × study relationship (role matrix below) | FR-VIEW-003, FR-SEC-004 |
| Role-based permissions | Four human roles and two service principals. Deny by default. | FR-SEC-003 |
| Password storage | bcrypt or Argon2 through DelegatingPasswordEncoder | FR-SEC-002 |
| Secret management | `.env` (untracked) or Docker secrets. `.env.example` holds placeholders. No secrets in images or Git. | FR-SEC-007, 015 |
| Restricted Orthanc administration | Orthanc Explorer and REST are unreachable from the host. Admin tasks run via `docker exec` or a temporary, documented port mapping on a dev branch only, never in the demo profile. Orthanc REST authentication is enabled. | FR-SEC-012, 014 |
| Restricted DICOM communication | AET allow-list, called-AET check, no unknown senders, localhost binding | FR-SEC-013 |
| Audit logging | Same-transaction, append-only grants, defined event catalogue (§6) | FR-AUD-001 … 005 |
| Input validation | Bean Validation, parameterized JPA queries, React default escaping, no `dangerouslySetInnerHTML`. The gateway validates UIDs against the regex `^[0-9]+(\.[0-9]+)*$` (max 64 chars) and normalizes paths. | FR-SEC-011, FR-VIEW-004 |
| Dependency security | CI scanning (for example Dependabot, OWASP Dependency-Check or Trivy, pip-audit, npm audit). Exact tools are chosen in Phase 2, preferring free tools. Pinned versions. | FR-SEC-017, NFR-DEP-004 |
| Backup protection | Backups are stored locally outside the repo, excluded by Git ignore rules (NFR-PRIV-002), and contain only fictional data | NFR-DEP-005 |
| Non-clinical isolation | Banners on every page, fictional-data tags, no integration with HMS or hospital systems, no real data | NFR-PRIV-001, 004, 005 |
| Storage exhaustion | Orthanc storage cap with Reject mode (D-026) and disk usage on health | FR-SEC-018, FR-ADM-001 |
| Session security | HttpOnly and SameSite=Strict cookie, CSRF tokens, 30-min idle timeout, lockout | FR-SEC-001, 005, 006, 009 |

TLS: in the local-only MVP, traffic stays on the loopback interface, so TLS is optional. A self-signed TLS option for nginx is a Should for Release A, and its residual risk is recorded (T-14). The Secure cookie flag is enforced whenever TLS is on.

## 2. Roles and principals

| Role | Type | Summary |
|---|---|---|
| ADMIN | Human | User management, patient registration and editing, reconciliation, audit, health. **No clinical image or report access.** |
| TECHNICIAN | Human | Technician worklist, simulator job files, completeness monitoring and manual confirmation, queue view, image QA view |
| RADIOLOGIST | Human | View AVAILABLE studies, draft and finalize reports |
| REFERRING_DOCTOR | Human | Create orders and view the images and FINAL reports of their own orders |
| SIMULATOR | Service | Submit manifests only |
| FHIR_CLIENT | Service (Release B) | FHIR read only |

## 3. Role-permission matrix
Key: ✅ allowed · ❌ denied · ◐ conditional (condition stated). Every cell is enforced in the backend (FR-SEC-003/004) and tested by TC-SEC-02.

| # | Permission | ADMIN | TECHNICIAN | RADIOLOGIST | REFERRING_DOCTOR | SIMULATOR | FHIR_CLIENT |
|---|---|---|---|---|---|---|---|
| P01 | Log in to the UI | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| P02 | Manage users and roles | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| P03 | Register patient | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| P04 | Edit patient demographics | ✅ (reason) | ❌ | ❌ | ❌ | ❌ | ❌ |
| P05 | Search and view patient (demographics) | ✅ | ✅ | ✅ | ◐ own-order patients | ❌ | ❌ |
| P06 | Create order | ✅ (must name requester) | ❌ | ❌ | ✅ (requester = self) | ❌ | ❌ |
| P07 | Cancel order (no study linked) | ✅ | ❌ | ❌ | ◐ own orders | ❌ | ❌ |
| P08 | Technician worklist and job file | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| P09 | View study list (metadata) | ✅ | ✅ | ◐ AVAILABLE | ◐ own orders | ❌ | ❌ |
| P10 | View images (gateway) | ❌ | ◐ MATCHED studies in RECEIVING, AWAITING_VERIFICATION or COMPLETE (QA) *(Q-05)* | ◐ AVAILABLE | ◐ own orders, AVAILABLE | ❌ | ❌ |
| P11 | Confirm completeness manually | ❌ | ✅ (reason) | ❌ | ❌ | ❌ | ❌ |
| P12 | View reconciliation queue | ✅ | ✅ (read-only) | ❌ | ❌ | ❌ | ❌ |
| P13 | Reconcile: link, reject, unlink, re-evaluate | ✅ (reason) | ❌ | ❌ | ❌ | ❌ | ❌ |
| P14 | View images of UNMATCHED or CONFLICT studies | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| P15 | Create and edit draft report | ❌ | ❌ | ✅ (author only edits) | ❌ | ❌ | ❌ |
| P16 | Finalize report | ❌ | ❌ | ✅ (author) | ❌ | ❌ | ❌ |
| P17 | View DRAFT report | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ |
| P18 | View FINAL report | ❌ | ❌ | ✅ | ◐ own orders | ❌ | ❌ |
| P19 | Amend report (Release B) | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ |
| P20 | View audit log | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| P21 | View detailed health | ✅ | ◐ summary only | ❌ | ❌ | ❌ | ❌ |
| P22 | Submit manifest | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |
| P23 | FHIR read (Release B) | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |

Notes:
- **Admins have no clinical image or report access.** This is a separation-of-duties choice. Admins see only the metadata needed for reconciliation.
- **P10 for TECHNICIAN** is pending owner approval (Q-05). It is proposed because technician QA of images is needed before manual completeness confirmation.
- **"Own orders"** means the order's requesting practitioner is the logged-in user.
- **Hiding UI controls is cosmetic only.** Every permission is enforced on the server.

## 4. Imaging gateway rules (normative detail for FR-VIEW-003 … 006)

| Request | Handling |
|---|---|
| `GET /dicomweb/studies?StudyInstanceUID={uid}` | Allowed if `uid` is valid and authorized. The forwarded query is limited to that UID. |
| `GET /dicomweb/studies` (no or other filters) | 403 |
| `GET /dicomweb/studies/{uid}/series[...]`, `/metadata`, `/instances/...`, `/frames/...`, `/rendered`, `/thumbnail` | Allowed if `{uid}` is authorized. The path is normalized; `..`, encoded slashes and double slashes are rejected with 400. |
| Any POST, PUT or DELETE | 405 |
| WADO-URI, Orthanc REST paths, `/instances/{orthancId}` | 404 (not routed) |
| Response bodies | BulkDataURI and absolute URLs are rewritten to the gateway origin (FR-VIEW-006) |
| Upstream errors | Mapped to 502 or 504 without Orthanc details |

Series and instance UIDs in the path must belong to the authorized study. They are checked against PostgreSQL references, which blocks UID-splicing attacks (T-06).

## 5. Credentials and accounts
- **Bootstrap admin:** created from `IMAGEFLOW_BOOTSTRAP_ADMIN_PASSWORD`. A password change is forced on first login (FR-SEC-007).
- **Password policy (proposed):** minimum 12 characters, checked against a small list of common passwords. No forced rotation.
- **Service principals:** long random API keys from secrets, stored hashed. They are rotated by redeploying.
- **Orthanc REST credentials:** stored in secrets and used only by the backend.

## 6. Audit event catalogue (FR-AUD-001)

| Category | Events |
|---|---|
| Authentication | LOGIN_SUCCESS, LOGIN_FAILURE, ACCOUNT_LOCKED, LOGOUT, PASSWORD_CHANGED |
| User admin | USER_CREATED, USER_DISABLED, ROLE_CHANGED |
| Patient / order | PATIENT_REGISTERED, PATIENT_DEMOGRAPHICS_EDITED, ORDER_CREATED, ORDER_CANCELLED, ORDER_STATUS_CHANGED |
| Ingestion | MANIFEST_RECEIVED, STUDY_DETECTED, STUDY_COMPLETENESS_CHANGED, COMPLETENESS_CONFIRMED_MANUALLY, STUDY_MISSING_IN_PACS, INGESTION_ERROR |
| Identity | IDENTITY_DECISION, IDENTITY_CONFLICT_RAISED, DUPLICATE_IDENTIFIER_DETECTED, IDENTITY_REEVALUATED |
| Reconciliation | RECONCILIATION_LINKED, RECONCILIATION_REJECTED, RECONCILIATION_UNLINKED |
| Access | STUDY_VIEWED, ACCESS_DENIED (gateway and API 403/404 on protected objects), REPORT_VIEWED |
| Reports | REPORT_CREATED, REPORT_FINALIZED, REPORT_AMENDED (B) |
| Interop | FHIR_READ (B) |
| System | HEALTH_DEGRADED, HEALTH_RECOVERED, CHECKPOINT_REGRESSION_DETECTED |

Tamper resistance (MVP):
- Database grants make the table append-only (FR-AUD-003).
- The database superuser can still alter records. This residual risk is accepted for a local demo (T-17).
- A hash-chained audit log is a Release B candidate.
