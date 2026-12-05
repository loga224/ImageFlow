# Use Cases — ImageFlow

Status: Draft, Phase 1. The actors are the roles defined in the [role matrix](../security/SECURITY_REQUIREMENTS.md#3-role-permission-matrix). The acceptance criteria refer to AC IDs in the [SRS](SRS.md). The demo data is fictional: Ravi Kumar, NH10025 / IMAGEFLOW-DEMO, ORD-5001 / ACC-5001, CT Chest.

---

### UC-01 — Register patient
- **Primary actor:** Administrator or Technician
- **Preconditions:** The actor is logged in. The patient is not yet registered.
- **Trigger:** A fictional patient needs imaging.
- **Main success scenario:**
  1. The actor opens "Register patient".
  2. The actor enters the ID NH10025, the issuer (pre-filled as IMAGEFLOW-DEMO), family name KUMAR, given name RAVI, a fictional birth date and sex M.
  3. The system validates the fields.
  4. The system stores the patient.
  5. The system audits PATIENT_REGISTERED.
  6. The system shows the patient detail page.
- **Alternative scenarios:** A1 — The actor searches first and finds the patient already exists, so no registration is needed.
- **Exception scenarios:**
  - E1 — A mandatory field is missing: field errors are shown (AC-PAT-001).
  - E2 — The (ID, issuer) pair already exists: 409, and the existing record is linked for the actor (AC-PAT-002).
  - E3 — The actor is a Radiologist: 403.
- **Postconditions:** One patient record exists and an audit event is recorded.
- **Related requirements:** FR-PAT-001, 002, 003; FR-AUD-001
- **Acceptance criteria:** AC-PAT-001, AC-PAT-002

### UC-02 — Create imaging order
- **Primary actor:** Referring doctor (or Administrator on their behalf)
- **Preconditions:** The patient exists.
- **Trigger:** The doctor recommends a CT Chest.
- **Main success scenario:**
  1. The actor selects the patient and chooses "New order".
  2. The actor selects CT Chest; the modality is derived as CT.
  3. The system generates or accepts ORD-5001 and ACC-5001.
  4. The system stores the order as SCHEDULED, with the doctor as requester.
  5. The system audits ORDER_CREATED.
  6. The order appears on the technician worklist.
- **Alternative scenarios:** A1 — An Administrator creates the order and must select the requesting doctor.
- **Exception scenarios:**
  - E1 — Duplicate accession: 409 (AC-ORD-002).
  - E2 — Unknown exam code: 400.
- **Postconditions:** The order is SCHEDULED.
- **Related requirements:** FR-ORD-001, 002, 005
- **Acceptance criteria:** AC-ORD-001, AC-ORD-002, AC-ORD-005

### UC-03 — Establish DICOM association (verification)
- **Primary actor:** Technician (using the simulator CLI)
- **Preconditions:** Orthanc is running. The simulator AET is configured in Orthanc.
- **Trigger:** Pre-transmission check.
- **Main success scenario:**
  1. The technician runs `imageflow-sim echo`.
  2. The simulator requests an association with the Verification context.
  3. Orthanc accepts.
  4. C-ECHO returns 0x0000.
  5. The simulator reports success and releases the association.
- **Alternative scenarios:** none
- **Exception scenarios:**
  - E1 — Connection refused: exit code 2, "PACS unreachable".
  - E2 — The association is rejected (unknown calling AET or wrong called AET): exit code 2 with the rejection reason (AC-SIM-002).
- **Postconditions:** None persistent.
- **Related requirements:** FR-SIM-002, FR-SEC-013
- **Acceptance criteria:** AC-SIM-002, AC-SEC-013

### UC-04 — Successful DICOM transmission
- **Primary actor:** Technician
- **Preconditions:**
  - UC-03 succeeds.
  - An approved dataset is available (SYN-CT-01).
  - The job file has been downloaded from the worklist for ORD-5001.
- **Trigger:** The technician starts the "scan".
- **Main success scenario:**
  1. The technician runs `imageflow-sim send --profile CT --dataset SYN-CT-01 --job ORD-5001.json`.
  2. The simulator validates the files (FR-SIM-003) and checks the profile (FR-SIM-011).
  3. The simulator applies the tags and remaps the UIDs (FR-SIM-004/005).
  4. The simulator opens an association and sends 64 C-STOREs. Each one returns 0x0000.
  5. The simulator writes the results and the manifest, and submits the manifest (FR-SIM-009).
  6. The simulator exits with code 0.
- **Alternative scenarios:** A1 — Some responses are warnings (0xB000-class): exit code 1, reported as "completed with warnings", **not** success.
- **Exception scenarios:** see UC-05.
- **Postconditions:** 64 instances are in Orthanc and the manifest is stored.
- **Related requirements:** FR-SIM-001, 003 … 009, 011
- **Acceptance criteria:** AC-SIM-001, AC-SIM-005, AC-SIM-006, AC-SIM-008, AC-SIM-009

### UC-05 — Failed DICOM transmission
- **Primary actor:** Technician
- **Preconditions:** As UC-04.
- **Trigger:** An association abort, Orthanc being stopped mid-send, or a rejected presentation context.
- **Main success scenario (failure handled correctly):**
  1. The transmission starts.
  2. After N instances the association aborts (real failure or `--abort-after N`).
  3. The simulator marks the remaining instances NOT_SENT.
  4. The simulator writes and submits a manifest with failures.
  5. The simulator exits with code 1.
  6. The backend marks the study INCOMPLETE (TRANSMISSION_FAILED) after the grace period (FR-PACS-009).
- **Alternative scenarios:** A1 — The technician retransmits the job: the study becomes COMPLETE (FR-PACS-010).
- **Exception scenarios:** E1 — The manifest API is unreachable: the manifest is kept locally, the exit code reflects that, and the study remains RECEIVING or AWAITING_VERIFICATION. It is never shown as COMPLETE.
- **Postconditions:** The study is visibly INCOMPLETE and does not appear on the radiologist worklist.
- **Related requirements:** FR-SIM-007 … 010, FR-PACS-009, 010
- **Acceptance criteria:** AC-SIM-008, AC-SIM-010, AC-PACS-009, AC-PACS-010

### UC-06 — Duplicate DICOM transmission
- **Primary actor:** Technician
- **Preconditions:** The study from UC-04 is COMPLETE.
- **Trigger:** The same job is retransmitted.
- **Main success scenario:**
  1. The simulator resends the same UIDs.
  2. Orthanc keeps the existing instances. The simulator records whatever status Orthanc returns (V-02).
  3. The backend sees no new references, or no-op upserts. The counts stay at 64 and the state stays COMPLETE.
- **Alternative scenarios:** A1 — An extra instance that is not in the manifest is sent: the study moves to AWAITING_VERIFICATION with the flag UNEXPECTED_INSTANCE (FR-PACS-011).
- **Exception scenarios:** E1 — The same SOP UID is sent under a different study: SOP_UID_COLLISION → CONFLICT (FR-PACS-012).
- **Postconditions:** No duplicate records.
- **Related requirements:** FR-PACS-003, 011, 012; NFR-REL-001
- **Acceptance criteria:** AC-PACS-003, AC-PACS-011, AC-PACS-012

### UC-07 — Detect study
- **Primary actor:** System (ingestion service)
- **Preconditions:** The backend and Orthanc are running.
- **Trigger:** A NewInstance or StableStudy change appears in Orthanc.
- **Main success scenario:**
  1. The poller reads the changes since the checkpoint.
  2. The poller fetches the tags and upserts the references.
  3. The study reference is created in RECEIVING and STUDY_DETECTED is audited once.
  4. Identity evaluation runs (UC-08/09/10).
  5. Completeness evaluation runs.
  6. The effects and the checkpoint are committed together.
- **Alternative scenarios:** A1 — The study was stored while the backend was down: the startup sweep ingests it (FR-PACS-014).
- **Exception scenarios:**
  - E1 — Orthanc is unreachable: backoff, DEGRADED, the checkpoint is held (FR-PACS-015).
  - E2 — A poison change: retried, then recorded as an ingestion error (D-009).
- **Postconditions:** The study reference reflects Orthanc.
- **Related requirements:** FR-PACS-001 … 005, 014, 015
- **Acceptance criteria:** AC-PACS-001 … AC-PACS-005, AC-PACS-014, AC-PACS-015

### UC-08 — Successful patient matching
- **Primary actor:** System (matching service)
- **Preconditions:** NH10025 and ACC-5001 are registered. The study carries the exact identifiers.
- **Trigger:** Study detection.
- **Main success scenario:**
  1. Rules R0–R10 pass.
  2. The identity state becomes MATCHED (AUTO).
  3. The decision is stored and audited.
  4. The order becomes IN_PROGRESS, or IMAGES_AVAILABLE once the study is COMPLETE.
- **Alternative scenarios:** A1 — Demographics are absent from DICOM: MATCHED with warnings (D2).
- **Exception scenarios:** see UC-09 and UC-10.
- **Postconditions:** The study is linked. It becomes AVAILABLE once it is COMPLETE.
- **Related requirements:** FR-REC-001, 002, 005, 008 … 010, 016
- **Acceptance criteria:** AC-REC-002, AC-REC-016

### UC-09 — Unmatched patient
- **Primary actor:** System; then an Administrator
- **Preconditions:** The study's identifiers are missing or unknown.
- **Trigger:** Study detection.
- **Main success scenario:**
  1. A rule fails: MISSING_ISSUER, UNKNOWN_PATIENT, MISSING_ACCESSION or UNKNOWN_ACCESSION.
  2. The state becomes UNMATCHED.
  3. The study appears only in the reconciliation queue and is hidden from worklists and the viewer.
- **Alternative scenarios:** A1 — The patient is registered later and the admin triggers re-evaluation, which results in MATCHED (FR-REC-017).
- **Exception scenarios:** none
- **Postconditions:** The study is queued and not clinically visible.
- **Related requirements:** FR-REC-003, 004, 006, 007, 012, 013
- **Acceptance criteria:** AC-REC-003, AC-REC-004, AC-REC-006, AC-REC-007, AC-REC-012

### UC-10 — Conflicting patient identity
- **Primary actor:** System; then an Administrator
- **Preconditions:** A conflict condition exists (decision table rows D4, D12–D23).
- **Trigger:** Study detection, or a new conflicting instance.
- **Main success scenario:**
  1. A conflict rule fires.
  2. The state becomes CONFLICT with the reason recorded.
  3. If the study was previously MATCHED, it is unlinked and the order reverts.
  4. IDENTITY_CONFLICT_RAISED is audited.
  5. The study is queued.
- **Alternative scenarios:** none
- **Exception scenarios:** E1 — A UID collision: only "reject" is offered (PATIENT_IDENTITY_RULES §7).
- **Postconditions:** No clinical visibility.
- **Related requirements:** FR-REC-005, 008 … 011, FR-PACS-012, 013
- **Acceptance criteria:** AC-REC-005, AC-REC-008 … AC-REC-011, AC-PACS-012, AC-PACS-013

### UC-11 — Manual reconciliation
- **Primary actor:** Administrator
- **Preconditions:** The study is UNMATCHED or CONFLICT.
- **Trigger:** The admin reviews the queue.
- **Main success scenario:**
  1. The admin opens the queue item and reviews the DICOM values, the decision history and the exact-ID candidates.
  2. The admin selects a patient and order and enters a reason.
  3. The system re-validates the selection (the order belongs to the patient, the modality matches, the order is not linked).
  4. The state becomes MATCHED (MANUAL) and the "DICOM identifiers differ" indicator is set.
  5. RECONCILIATION_LINKED is audited.
- **Alternative scenarios:**
  - A1 — Reject: REJECTED.
  - A2 — Unlink a MATCHED study that has no final report.
- **Exception scenarios:**
  - E1 — Validation fails: 409 with the reason.
  - E2 — The study has a FINAL report and an unlink is requested: 409.
  - E3 — The user is not an admin: 403.
- **Postconditions:** The decision history is extended. Nothing is overwritten.
- **Related requirements:** FR-REC-013 … 017
- **Acceptance criteria:** AC-REC-013, AC-REC-014, AC-REC-015, AC-REC-017

### UC-12 — View study
- **Primary actor:** Radiologist (or Referring doctor for their own orders, or a Technician for QA)
- **Preconditions:** The study is AVAILABLE, or in the QA-eligible state for a technician. The user is authorized.
- **Trigger:** "View" is clicked on the worklist.
- **Main success scenario:**
  1. The UI opens `/viewer?StudyInstanceUIDs=<uid>`.
  2. OHIF calls `/dicomweb/...` on the same origin.
  3. The gateway authorizes each request and proxies it to Orthanc, rewriting the URLs.
  4. The images render.
  5. STUDY_VIEWED is audited once.
- **Alternative scenarios:** none
- **Exception scenarios:**
  - E1 — Orthanc is down: the gateway returns 502 and the viewer shows an error.
  - E2 — The session has expired: 401 and redirect to login.
- **Postconditions:** An audit event is recorded.
- **Related requirements:** FR-VIEW-001 … 008
- **Acceptance criteria:** AC-VIEW-001 … AC-VIEW-008

### UC-13 — Unauthorized study access
- **Primary actor:** An authenticated user without permission, or an unauthenticated client
- **Preconditions:** The study exists.
- **Trigger:** A crafted URL, a manipulated UID, or a direct Orthanc or DICOMweb request.
- **Main success scenario (attack blocked):**
  1. The request reaches the gateway, or fails to reach Orthanc at all.
  2. The gateway returns 401, 403 or 404 per FR-VIEW-005.
  3. ACCESS_DENIED is audited.
  4. No pixel data or metadata leaks.
- **Alternative scenarios:**
  - A1 — Direct host access to the Orthanc HTTP port: the connection is refused.
  - A2 — An unscoped QIDO request: 403.
- **Exception scenarios:** none
- **Postconditions:** No data is disclosed.
- **Related requirements:** FR-VIEW-003 … 005, FR-SEC-003, 004, 012, 016
- **Acceptance criteria:** AC-VIEW-003, AC-VIEW-004, AC-VIEW-005, AC-SEC-012

### UC-14 — Create report
- **Primary actor:** Radiologist
- **Preconditions:** The study is AVAILABLE and has no existing non-final report.
- **Trigger:** "Create report" is clicked.
- **Main success scenario:**
  1. The system creates a DRAFT with the author set.
  2. The radiologist enters the findings and impression.
  3. The radiologist saves; optimistic locking applies.
  4. REPORT_CREATED is audited.
- **Alternative scenarios:** none
- **Exception scenarios:**
  - E1 — The study is not AVAILABLE: 409.
  - E2 — Concurrent edit: 409 (AC-RPT-008).
- **Postconditions:** The DRAFT is stored.
- **Related requirements:** FR-RPT-001 … 003, 008
- **Acceptance criteria:** AC-RPT-001, AC-RPT-002, AC-RPT-003, AC-RPT-008

### UC-15 — Finalize report
- **Primary actor:** Radiologist (author)
- **Preconditions:** A DRAFT exists, with findings and impression present.
- **Trigger:** "Finalize" is clicked and confirmed.
- **Main success scenario:**
  1. The system validates the report.
  2. The status becomes FINAL and the report becomes immutable.
  3. The order becomes REPORTED.
  4. REPORT_FINALIZED is audited.
- **Alternative scenarios:** none
- **Exception scenarios:**
  - E1 — A field is empty: 400.
  - E2 — The user is not the author: 403.
  - E3 — A later edit attempt: 409.
- **Postconditions:** The FINAL report is visible to the requester.
- **Related requirements:** FR-RPT-004, 005
- **Acceptance criteria:** AC-RPT-004, AC-RPT-005

### UC-16 — Referring doctor review
- **Primary actor:** Referring doctor
- **Preconditions:** The doctor's order is REPORTED.
- **Trigger:** The doctor opens "My orders".
- **Main success scenario:**
  1. The list shows only the doctor's own orders.
  2. The doctor opens ORD-5001, views the FINAL report and opens the images (UC-12).
  3. REPORT_VIEWED and STUDY_VIEWED are audited.
- **Alternative scenarios:** none
- **Exception scenarios:**
  - E1 — The doctor requests another doctor's order: 404.
  - E2 — The report is only a DRAFT: "Report pending".
- **Postconditions:** Audit events are recorded.
- **Related requirements:** FR-RPT-006, FR-VIEW-003, FR-SEC-004
- **Acceptance criteria:** AC-RPT-006, AC-VIEW-003

### UC-17 — FHIR resource retrieval (Release B)
- **Primary actor:** External FHIR client (service principal)
- **Preconditions:** The client is authenticated and the study is AVAILABLE and reported.
- **Trigger:** `GET /fhir/r4/Patient?identifier=urn:imageflow:issuer:IMAGEFLOW-DEMO|NH10025`
- **Main success scenario:**
  1. The client receives a Bundle with the Patient.
  2. The client fetches ImagingStudy and DiagnosticReport by `patient`.
  3. The references resolve and the resources validate.
  4. FHIR_READ is audited.
- **Alternative scenarios:** A1 — Search by study UID identifier.
- **Exception scenarios:**
  - E1 — Unauthenticated: 401.
  - E2 — Unsupported write: 405 with an OperationOutcome.
  - E3 — An unmatched study: absent from results.
- **Postconditions:** Read-only; nothing changes.
- **Related requirements:** FR-FHIR-001 … 009
- **Acceptance criteria:** AC-FHIR-001 … AC-FHIR-009

### UC-18 — Audit log review
- **Primary actor:** Administrator
- **Preconditions:** Logged in as ADMIN.
- **Trigger:** An investigation, for example of who reconciled a study.
- **Main success scenario:**
  1. The admin filters by object (study) and time.
  2. The list shows the events with actors and reasons.
- **Alternative scenarios:** none
- **Exception scenarios:**
  - E1 — A non-admin: 403.
  - E2 — Any attempt to modify or delete events through the API or the database application role fails.
- **Postconditions:** None. The query itself may be audited (optional).
- **Related requirements:** FR-AUD-001 … 004
- **Acceptance criteria:** AC-AUD-003, AC-AUD-004

### UC-19 — System failure and recovery
- **Primary actor:** System; Administrator observes
- **Preconditions:** A demo is running.
- **Trigger:**
  - the backend is killed during ingestion, or
  - Orthanc or PostgreSQL is restarted, or
  - a restore from backup.
- **Main success scenario:**
  1. Health shows DEGRADED or DOWN.
  2. Ingestion pauses without advancing the checkpoint.
  3. The component returns.
  4. Ingestion resumes. The sweep reconciles the data.
  5. The final state is consistent: no duplicates, no lost instances.
- **Alternative scenarios:** A1 — An Orthanc index regression is detected: the checkpoint is reset and a critical event is logged.
- **Exception scenarios:** E1 — Drift remains after the sweep: the drift is reported on health and the demo is not continued.
- **Postconditions:** Consistent state.
- **Related requirements:** FR-PACS-002, 014, 015; NFR-REL-002 … 004; NFR-DEP-005
- **Acceptance criteria:** AC-REL-002, AC-REL-003, AC-REL-004, AC-DEP-005

---
Use case count: **19** (UC-01 … UC-19).
