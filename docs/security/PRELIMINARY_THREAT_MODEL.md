# Preliminary Threat Model (STRIDE)

| Field | Value |
|---|---|
| Work package | WP-07 |
| Method | STRIDE per element on the proposed architecture ([DIAGRAMS](../diagrams/DIAGRAMS.md)) |
| Status | Preliminary. To be revisited in Phase 2 (architecture) and Phase 10 (verification). No control has been tested. |

## 1. Scope and assets
- **Assets:**
  - A1 fictional patient and identity data
  - A2 DICOM images
  - A3 reports
  - A4 audit trail
  - A5 credentials and secrets
  - A6 system availability for demos
  - A7 the developer workstation
  - A8 the owner's professional reputation, which depends on no real PHI and no overclaims
- **Trust boundaries:**
  - TB1 browser ↔ nginx
  - TB2 nginx ↔ backend
  - TB3 backend ↔ Orthanc (internal network)
  - TB4 simulator ↔ Orthanc (DICOM, loopback)
  - TB5 simulator ↔ backend (manifest API)
  - TB6 backend ↔ PostgreSQL
  - TB7 repository ↔ GitHub (public)
- **Adversaries considered:**
  - another local user or process
  - a device on the same LAN, if ports were bound to it
  - a malicious or malformed DICOM file
  - an authenticated user exceeding their role
  - accidental leakage by the developer
  - a supply-chain dependency

## 2. Threat register
L = likelihood, I = impact (H/M/L) before controls. Controls reference SRS IDs.

| ID | STRIDE | Threat | Element | L | I | Controls | Verification | Residual |
|---|---|---|---|---|---|---|---|---|
| T-01 | S | Unauthorized user access through guessed or default credentials | Login | M | H | FR-SEC-002, 005, 007 | TC-SEC-07, TC-SEC-10 | Low |
| T-02 | E | Broken access control: a role calls an API it should not | Backend API | M | H | FR-SEC-003, 004 (deny-by-default, method and object checks) | TC-SEC-02 | Low–Med (depends on test completeness) |
| T-03 | I/T | Direct Orthanc access from the host or LAN, bypassing ImageFlow (read, delete, upload) | Orthanc HTTP | M | H | FR-SEC-012, 014, 016 | TC-SEC-04 | Low |
| T-04 | I | Unrestricted DICOMweb: unscoped QIDO lists all studies | Gateway | M | H | FR-VIEW-004 | TC-SEC-05 | Low |
| T-05 | I | Cross-patient study access: a referring doctor opens another doctor's study | Gateway | M | H | FR-VIEW-003, FR-SEC-004 | TC-SEC-03, TC-SEC-06 | Low |
| T-06 | E | Study UID manipulation: an authorized study UID in the path combined with series or instance UIDs from another study | Gateway | M | H | §4 of SECURITY_REQUIREMENTS: series and instance membership check | TC-SEC-06 | Low |
| T-07 | I | UID existence oracle through 403 vs 404 differences | Gateway | M | L | FR-VIEW-005 | TC-SEC-03 | Low |
| T-08 | I | Insecure credentials: secrets committed to Git or baked into images | Repo / images | M | H | FR-SEC-015, NFR-PRIV-002, secret scan in CI | TC-SEC-10 | Low |
| T-09 | E | Exposed admin interfaces: Orthanc Explorer, Spring Actuator, PostgreSQL port | Containers | M | H | FR-SEC-012, 016. Actuator restricted to `health` with details for ADMIN only. PostgreSQL not published. | TC-SEC-04, TC-SEC-14 | Low |
| T-10 | S | Unauthorized DICOM sender stores data (data injection) | Orthanc DICOM | M | M | FR-SEC-013 (AET allow-list, called-AET check, loopback) | TC-DCM-08, TC-SEC-14 | Med: AETs are not authentication; any local process can spoof an AET. Accepted for local-only use. |
| T-11 | T/D | Malicious or malformed DICOM causes a parser crash or exploit in Orthanc, the viewer or the simulator | Orthanc, OHIF | L | H | Only approved datasets (NFR-PRIV-001), simulator validation (FR-SIM-003), pinned and patched Orthanc, container isolation | TC-DCM-07 | Med (third-party parsers) |
| T-12 | I | Sensitive information in logs: names, DOB, tokens | Backend logs | M | M | NFR-PRIV-003, FR-AUD-002 | TC-SEC-12 | Low |
| T-13 | T | SQL injection through search parameters | Backend | L | H | FR-SEC-011 | TC-SEC-09 | Low |
| T-14 | S/I | Session theft: XSS cookie theft, or sniffing on plain HTTP | Browser / nginx | L | M | HttpOnly, SameSite, CSP (FR-SEC-001, 010), loopback only. TLS optional (Should). | TC-SEC-08, TC-SEC-09 | Low–Med (no TLS by default) |
| T-15 | T | Cross-site scripting through report text or patient names | UI | M | M | React escaping, CSP, no raw HTML (FR-SEC-011) | TC-SEC-09 | Low |
| T-16 | T/E | Insecure configuration: debug endpoints, CORS `*`, Orthanc defaults (RemoteAccessAllowed, no auth) | All | M | H | Configuration review checklist in Phase 10; FR-SEC-012…016; same-origin (no CORS needed) | TC-SEC-04, TC-SEC-05, manual review TC-MAN-03 | Low–Med |
| T-17 | R/T | Audit record tampering or deletion | PostgreSQL | L | M | FR-AUD-003 grants, FR-AUD-005 | TC-SEC-11 | Med: the database superuser can alter records. Accepted for the MVP; hash chain in Release B. |
| T-18 | R | A user denies performing a reconciliation or finalization | Audit | L | M | FR-AUD-001/002, mandatory reasons | TC-REC-01 | Low |
| T-19 | E | Vulnerable dependency (Java, npm, Python, container base image) | Supply chain | M | M–H | FR-SEC-017, NFR-DEP-004 | CI scan evidence | Med |
| T-20 | D | Denial of service: a large or rapid C-STORE flood, or many viewer requests exhausting 8 GB RAM | Orthanc, backend | M (accidental) | M | Container memory limits (NFR-DEP-002), small datasets, local-only access | TC-RES-06 | Med |
| T-21 | D | Storage exhaustion fills the disk; Orthanc recycling deletes old studies | Orthanc storage | M | H | FR-SEC-018 (Reject mode, D-026), disk on health | TC-RES-07 | Low |
| T-22 | T | The manifest API is abused to mark studies COMPLETE falsely | Manifest API | L | M | Service principal authentication (FR-PACS-006). The manifest is verified against Orthanc (FR-PACS-007). | TC-ING-14 | Low |
| T-23 | I | Real PHI accidentally enters through a public dataset (burned-in annotations, private tags) | Datasets | L–M | H | DATASET_SAFETY_POLICY, synthetic-first (D-003), pixel review | TC-PRIV-02, TC-MAN-02 | Low |
| T-24 | I | PHI or dataset files pushed to a public GitHub repository | Repo | M | H | NFR-PRIV-002 CI check, ignore rules | TC-PRIV-01 | Low |
| T-25 | S | CSRF: a malicious page triggers report finalization | Browser | L | M | FR-SEC-009, SameSite=Strict | TC-SEC-08 | Low |
| T-26 | E | Path traversal or encoded-slash tricks in gateway paths reach other Orthanc routes | Gateway | M | H | Path normalization and allow-list (SECURITY_REQUIREMENTS §4) | TC-SEC-05 | Low |

## 3. Out of scope for this threat model
The following are not addressed:
- physical attacks on the laptop
- OS-level malware
- nation-state threats
- multi-tenant isolation
- regulatory privacy obligations for real data (no real data is permitted)

## 4. Next steps
- Phase 2: update the threat model against the finalized architecture and data-flow diagrams.
- Phase 10: verify each control with recorded evidence and update the residual column.
