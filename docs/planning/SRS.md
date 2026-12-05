# Software Requirements Specification (SRS) — ImageFlow

| Field | Value |
|---|---|
| Document ID | IF-SRS |
| Version | 0.1 (Phase 1 draft) |
| Date | 2026-12-02 |
| Status | Draft — pending owner approval and independent PM review |
| Release target | v0.1.0 = Release A (non-clinical imaging MVP); Release B = interoperability extension |

> All requirements in this document are **planned**. None is implemented. Status per requirement is tracked in [REQUIREMENTS_TRACEABILITY](../quality/REQUIREMENTS_TRACEABILITY.md).

---

## 1. Introduction

### 1.1 Purpose
This SRS specifies the functional and non-functional requirements for ImageFlow, which has two parts:
- the **ImageFlow Modality Simulator**
- the **ImageFlow Platform**

The SRS is the single source of truth for requirement identifiers. Every other document refers to these IDs and does not redefine them.

### 1.2 Scope
ImageFlow demonstrates a non-clinical medical imaging workflow:

1. Register a fictional patient and an order.
2. Transmit DICOM with C-STORE to Orthanc.
3. Detect the study and evaluate completeness.
4. Match identity deterministically, or send the study to reconciliation.
5. View the study in OHIF through authorized access.
6. Create and finalize a report.
7. Let the referring doctor review it.
8. Audit the above.

Release B adds read-only FHIR R4. Scope boundaries are in [SCOPE_AND_MVP_MATRIX](SCOPE_AND_MVP_MATRIX.md).

### 1.3 Definitions

| Term | Meaning |
|---|---|
| AE / AET | DICOM Application Entity / Application Entity Title |
| C-STORE / C-ECHO | DICOM DIMSE services for storing objects and verifying connectivity |
| DICOMweb | QIDO-RS (query), WADO-RS (retrieve), STOW-RS (store) web services |
| Manifest | Simulator-specific JSON record of what was transmitted (see [STUDY_LIFECYCLE](../requirements/STUDY_LIFECYCLE.md) §4). It stands in for MPPS or Storage Commitment, which physical modalities may use. |
| Identity state | Whether a study is linked to a registered patient and order: PENDING, MATCHED, UNMATCHED, CONFLICT or REJECTED |
| Completeness state | Whether all expected instances are present: RECEIVING, AWAITING_VERIFICATION, COMPLETE, INCOMPLETE or MISSING_IN_PACS |
| AVAILABLE | Derived state: completeness = COMPLETE **and** identity = MATCHED |
| Imaging gateway | The ImageFlow backend component that mediates and authorizes all DICOMweb requests from OHIF to Orthanc |
| Service principal | Non-human API client: `simulator` (manifest submission) or `fhir-client` (Release B FHIR reads) |

### 1.4 References
- DICOM Standard PS3.3, PS3.4, PS3.7, PS3.15, PS3.18 (current edition, NEMA)
- HL7 FHIR R4 (4.0.1)
- Orthanc Book (orthanc.uclouvain.be/book)
- OHIF Viewer v3 documentation
- Project documents linked throughout

---

## 2. Overall description

### 2.1 Product perspective
ImageFlow is a standalone, locally deployed system. Its context and containers are shown in [DIAGRAMS](../diagrams/DIAGRAMS.md):

- The simulator is a Python CLI that runs on the developer host or inside WSL2.
- Orthanc, PostgreSQL, the Spring Boot backend and nginx run as Docker containers on one machine.
- nginx serves the React UI and OHIF as static builds from a single origin.
- The browser talks only to nginx.
- Orthanc's HTTP interface is reachable only from the backend.

### 2.2 User classes

| Role | Description | Technical skill |
|---|---|---|
| Administrator | Manages users, registers patients, performs reconciliation, reviews audit and health | Moderate |
| Radiology technician | Prepares and runs simulator transmissions, monitors worklists and completeness, confirms completeness manually | Moderate (CLI use) |
| Radiologist | Views available studies and writes and finalizes reports | Low to moderate |
| Referring doctor | Creates orders and views images and final reports for their own orders | Low |
| Simulator (service) | Submits transmission manifests | N/A |
| FHIR client (service, Release B) | Reads FHIR resources | N/A |

### 2.3 Operating environment
- Host: Windows 11, 8 GB RAM, personally owned (owner confirmation 2026-12-02).
- Containers: Docker Engine inside WSL2 is proposed (D-012). Validation happens in Phase 3.
- Browsers: current Chrome or Edge (NFR-COMP-001).
- Network: local machine only. No LAN or internet exposure.

### 2.4 Constraints
The 16 constraints in the project brief apply. The constraints that affect requirements most are:
- 8 GB RAM
- no real patient data
- no hospital systems
- no paid software
- non-clinical status
- no compliance or readiness claims

The constraints are referenced by the requirements below and by [BRD §8](BRD.md).

### 2.5 Assumptions
- A-01: Orthanc's documented behaviour is accurate for the pinned version. Specific behaviours are flagged for verification in [TECHNOLOGY_ASSESSMENT](../feasibility/TECHNOLOGY_ASSESSMENT.md).
- A-02: Synthetic DICOM generated with pydicom can be made valid enough for Orthanc ingestion and OHIF rendering. This is verified in Phase 4.
- A-03: A single developer at about 10 h/week, using AI assistance. The owner confirmed this on 2026-12-02.
- A-04: The demonstration has at most about 3 concurrent users on one machine.

### 2.6 Dependencies
Orthanc with the DICOMweb plugin, OHIF v3, PostgreSQL, Java 21 / Spring Boot 3.x, HAPI FHIR (Release B), Python 3 with pydicom and pynetdicom, and Docker Engine. Versions are pinned in Phase 2 or 3.

---

## 3. Functional requirements

Conventions:
- **Rel** = release (A = v0.1.0 MVP, B = extension).
- **Pri** = MoSCoW priority: M = Must, S = Should, C = Could.
- Each requirement has one acceptance criterion, **AC-<id>**.
- Test case mapping is in [REQUIREMENTS_TRACEABILITY](../quality/REQUIREMENTS_TRACEABILITY.md).

### 3.1 Modality simulator (FR-SIM)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-SIM-001 | The simulator shall send all DICOM files of a selected dataset to a configured AE (host, port, called AET, calling AET) using C-STORE over one association per job. | A | M | AC-SIM-001: Sending a 3-series dataset results in each file being presented in exactly one C-STORE request. The job log lists one result per file. |
| FR-SIM-002 | The simulator shall provide an `echo` command that performs C-ECHO and reports success or the failure reason. | A | M | AC-SIM-002: Echo against a running, configured Orthanc returns success. Echo against a stopped server or a rejected AET returns a non-zero exit code and a reason. |
| FR-SIM-003 | Before transmission, the simulator shall validate each file: it must be readable DICOM Part 10, and SOP Class UID, SOP Instance UID, Study Instance UID, Series Instance UID and Modality must be present. If any file fails validation, the job is rejected and nothing is sent. | A | M | AC-SIM-003: A dataset containing one non-DICOM file and one file missing (0008,0018) is rejected with both reasons listed. No association is opened. |
| FR-SIM-004 | The simulator shall apply job identity values to a defined tag set only: (0010,0010), (0010,0020), (0010,0021), (0010,0030), (0010,0040), (0008,0050), (0008,1030), (0008,0090). All other tags are left unchanged. | A | M | AC-SIM-004: A tag-diff of input versus output shows changes only in the defined set, plus the UID tags changed by FR-SIM-005. |
| FR-SIM-005 | The simulator shall remap Study, Series, SOP Instance and Frame of Reference UIDs with a consistent one-to-one mapping per job. It shall also update UID references inside the dataset (for example Referenced SOP sequences) to the new values. New UIDs use the `2.25.<uuid-integer>` form. | A | M | AC-SIM-005: After remapping, all instances of one source series share one new Series UID. All SOP UIDs are unique. FoR UIDs map consistently. No reference points to an old UID. |
| FR-SIM-006 | The simulator shall not modify Pixel Data, geometry attributes (Image Position/Orientation (Patient), Pixel Spacing, Slice Thickness, Rows, Columns) or transfer syntax. If no accepted presentation context exists for the file's SOP class and transfer syntax, that instance fails. The simulator does not transcode silently. | A | M | AC-SIM-006: The SHA-256 of Pixel Data and the values of the geometry tags are identical before and after preparation. An unsupported transfer syntax produces a per-instance failure. |
| FR-SIM-007 | The simulator shall record, for each instance, the C-STORE outcome (Success, Warning, Failure, or No response/aborted) and the DIMSE status code where one was received. | A | M | AC-SIM-007: The job result file contains one entry per instance with an outcome and status code (or "none" if no response). |
| FR-SIM-008 | The simulator shall report job success only if every instance returned status 0x0000. Exit codes: 0 = all success; 1 = one or more warnings, failures or not-sent instances; 2 = association could not be established; 3 = validation error. | A | M | AC-SIM-008: Simulated runs that produce each outcome class return the specified exit code and summary counts. |
| FR-SIM-009 | *(Amended in Phase 2, D-030.)* Before sending, the simulator shall announce the expected instances to the manifest API, and shall not send if the announcement fails (unless `--no-manifest` is given). After transmission, including partial or failed transmission, it shall submit the per-instance result, retrying up to 3 times with backoff. Both documents are written locally. The schemas are in DICOM_INTEGRATION_DESIGN §5. | A | M | AC-SIM-009: The announcement is accepted before the first C-STORE. The result is accepted (200, idempotent on resubmit). If the API is unavailable at announcement, no association is opened (exit 4). If it is unavailable at result time, the local result remains and the exit code is 1. |
| FR-SIM-010 | The simulator shall support (a) retransmitting a previous job with identical UIDs and (b) test-only fault-injection options: abort the association after N instances, and skip N instances. | A | M | AC-SIM-010: `--abort-after 5` sends 5 instances and then aborts. The manifest reports the remainder as not sent. Retransmission reuses the job's UID map. |
| FR-SIM-011 | The simulator shall require a modality profile (CT, MR or DX) and reject a dataset whose Modality (0008,0060) values do not match the profile. | A | M | AC-SIM-011: Selecting the CT profile for an MR dataset is rejected before any network activity. |
| FR-SIM-012 | The simulator shall provide a dry-run mode that produces the prepared-object tag diff and the manifest without opening an association. | A | S | AC-SIM-012: A dry run produces the diff and manifest. A network capture or Orthanc logs show no association. |

### 3.2 Patient management (FR-PAT)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-PAT-001 | The system shall register a fictional patient with the following fields, all mandatory: identifier value, identifier issuer (default `IMAGEFLOW-DEMO`), family name, given name, birth date and administrative sex (M/F/O/U). | A | M | AC-PAT-001: A registration that omits any mandatory field is rejected with field-level errors. A valid registration returns the created record. |
| FR-PAT-002 | The system shall reject registration of an (identifier value, issuer) pair that already exists. | A | M | AC-PAT-002: A second registration of `NH10025` / `IMAGEFLOW-DEMO` returns HTTP 409 and creates no record. |
| FR-PAT-003 | The system shall let authorized users search patients by exact identifier or by name prefix. | A | M | AC-PAT-003: Searching `NH10025` returns exactly that patient. Searching the name prefix `Rav` returns matching patients only. |
| FR-PAT-004 | The system shall display patient detail, including that patient's orders and linked studies with their identity and completeness states. | A | M | AC-PAT-004: The patient detail for Ravi Kumar lists ORD-5001 and its linked study state. |
| FR-PAT-005 | Only Administrators shall edit patient demographics. Each edit requires a reason and is audited. Edits shall not automatically link or unlink studies. | A | M | AC-PAT-005: An edit by a non-admin returns 403. An admin edit without a reason returns 400. A successful edit creates an audit event with old and new values (field names only for name and DOB). |

### 3.3 Imaging orders (FR-ORD)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-ORD-001 | The system shall create an imaging order with these fields: patient, order ID (unique), accession number, examination (from a seeded catalogue: CT Chest, MR Brain, DX Chest), modality (derived from the examination), requesting practitioner (a Referring-doctor user), and initial status SCHEDULED. | A | M | AC-ORD-001: Creating ORD-5001 / ACC-5001 / CT Chest for NH10025 stores the order with modality CT and status SCHEDULED. |
| FR-ORD-002 | The system shall enforce uniqueness of accession numbers within the ImageFlow issuer. | A | M | AC-ORD-002: Creating a second order with ACC-5001 returns 409. |
| FR-ORD-003 | Order status shall change only through the transitions defined in STUDY_LIFECYCLE §6. Invalid transitions are rejected. | A | M | AC-ORD-003: Attempting to move REPORTED to SCHEDULED is rejected. All valid transitions succeed in tests. |
| FR-ORD-004 | Authorized users may cancel an order only while no study is linked to it. Cancellation requires a reason. | A | M | AC-ORD-004: Cancelling an order with a linked study returns 409. Cancelling a SCHEDULED unlinked order succeeds and is audited. |
| FR-ORD-005 | The system shall provide a technician worklist of SCHEDULED and IN_PROGRESS orders, filterable by modality. The worklist shows patient ID, issuer, accession, examination and a downloadable simulator job file with those values. | A | M | AC-ORD-005: The CT filter shows ORD-5001. The downloaded job file contains exactly the order's identity values. |

### 3.4 PACS integration, ingestion and completeness (FR-PACS)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-PACS-001 | The backend shall poll the Orthanc `/changes` API at a configurable interval (default 5 s), starting from the persisted checkpoint. | A | M | AC-PACS-001: A new instance stored in Orthanc is processed within one polling interval plus processing time (see NFR-PERF-004). |
| FR-PACS-002 | The backend shall persist the change checkpoint in the same database transaction as the effects of the processed changes. | A | M | AC-PACS-002: A fault injected after effects are written but before commit results in neither the effects nor the checkpoint being persisted. Reprocessing produces one copy of the effects. |
| FR-PACS-003 | Processing a change shall be idempotent. Reprocessing any change, or any sequence of changes, shall not create duplicate study, series or instance references or duplicate audit events of type STUDY_DETECTED. | A | M | AC-PACS-003: Replaying the full change log twice yields database state identical to a single pass (row-count and content comparison). |
| FR-PACS-004 | For each new instance, the backend shall retrieve and store the reference attributes listed in DATA_OWNERSHIP §3. It shall not store Pixel Data. | A | M | AC-PACS-004: The stored attributes equal the Orthanc tag values for a sample instance. No pixel or bulk data columns exist. |
| FR-PACS-005 | The backend shall maintain, per study and per series, the received instance count and the first and last receipt timestamps. | A | M | AC-PACS-005: After transmission of 64+20 instances the counts are 64 and 20. |
| FR-PACS-006 | The backend shall expose an authenticated manifest API (announcement and result, D-030) for the `simulator` service principal. It validates both schemas and is idempotent by job ID. | A | M | AC-PACS-006: Invalid JSON returns 400. A wrong principal returns 401 or 403. Resubmitting the same job ID returns 200 without duplication. |
| FR-PACS-007 | A study shall become COMPLETE only when a manifest exists for it and every manifest SOP Instance UID is present in Orthanc under that study. | A | M | AC-PACS-007: With a manifest of 64 instances and 64 received, the state is COMPLETE. With 63 received, the state is not COMPLETE. |
| FR-PACS-008 | A study without a manifest shall move from RECEIVING to AWAITING_VERIFICATION when Orthanc reports StableStudy. It shall never become COMPLETE automatically. A Radiology technician may confirm completeness manually, with a reason, and this is audited. | A | M | AC-PACS-008: A study sent without a manifest stays in AWAITING_VERIFICATION indefinitely until a technician confirms it. The confirmation creates an audit event. |
| FR-PACS-009 | *(Amended in Phase 2, D-029/D-030.)* If expected instances are still missing from Orthanc after a configurable grace period (default 10 min), the study shall become INCOMPLETE. The reason is TRANSMISSION_FAILED if the result reported failures, TRANSMISSION_ABANDONED if no result arrived, and otherwise MISSING_INSTANCES or MISSING_SERIES. Reported failures for instances that did arrive only set the flag TRANSMISSION_STATUS_MISMATCH. | A | M | AC-PACS-009: An aborted transmission leads to INCOMPLETE (TRANSMISSION_FAILED). An announcement with no result leads to INCOMPLETE (TRANSMISSION_ABANDONED). All instances received despite a reported failure leads to COMPLETE plus the flag. |
| FR-PACS-010 | An INCOMPLETE study shall return to evaluation when new instances arrive. It shall become COMPLETE once all manifest instances are present (retransmission recovery). | A | M | AC-PACS-010: Retransmitting the missing instances changes INCOMPLETE to COMPLETE without manual action. |
| FR-PACS-011 | Receiving the same SOP Instance in the same patient/study/series hierarchy again shall not change instance counts or create duplicate references. An instance that arrives after COMPLETE and is not in the manifest moves the study back to AWAITING_VERIFICATION with the flag UNEXPECTED_INSTANCE. | A | M | AC-PACS-011: Retransmitting a complete job leaves the counts unchanged. Sending one extra instance flags the study. |
| FR-PACS-012 | A SOP Instance UID that appears in more than one Orthanc instance resource (a different patient, study or series hierarchy) shall put all affected studies into identity state CONFLICT (reason SOP_UID_COLLISION). | A | M | AC-PACS-012: Sending one SOP UID under two Study UIDs flags both studies CONFLICT. Neither study is AVAILABLE. |
| FR-PACS-013 | A Study Instance UID that appears in more than one Orthanc study resource (for example under different Patient IDs) shall put all affected studies into CONFLICT (reason STUDY_UID_COLLISION). | A | M | AC-PACS-013: Sending one Study UID with two Patient IDs flags both studies CONFLICT. |
| FR-PACS-014 | At startup and at a configurable interval (default 15 min), the backend shall run a reconciliation sweep that compares Orthanc studies with database references. It ingests studies unknown to the database and marks database studies absent from Orthanc as MISSING_IN_PACS. | A | M | AC-PACS-014: A study deleted directly in Orthanc becomes MISSING_IN_PACS after the sweep. A study stored while the backend was down is ingested after restart. |
| FR-PACS-015 | When Orthanc is unreachable, ingestion shall retry with exponential backoff (maximum 60 s), the health status shall report DEGRADED, and no checkpoint shall advance. | A | M | AC-PACS-015: While Orthanc is stopped, health shows DEGRADED and the checkpoint is unchanged. After restart, ingestion resumes and all instances are processed. |

### 3.5 Matching and reconciliation (FR-REC)
The detailed rules and decision table are in [PATIENT_IDENTITY_RULES](../requirements/PATIENT_IDENTITY_RULES.md).

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-REC-001 | The backend shall evaluate identity when a study is first detected. It shall re-evaluate on every newly detected instance whose identity attributes differ from those already recorded for the study. | A | M | AC-REC-001: A new study gets an identity decision record. A later instance with a different Patient ID triggers re-evaluation (see FR-REC-011). |
| FR-REC-002 | A patient match shall require exact equality of Patient ID (0010,0020) and Issuer of Patient ID (0010,0021) with a registered identifier. Comparison is case-sensitive, after removing DICOM trailing space padding only. | A | M | AC-REC-002: `NH10025` / `IMAGEFLOW-DEMO` matches. `nh10025` does not. `NH10025 ` (padded) matches. |
| FR-REC-003 | A study with a missing or empty Issuer of Patient ID shall be UNMATCHED (reason MISSING_ISSUER). No default issuer is applied. | A | M | AC-REC-003: A study with a correct Patient ID and no issuer is UNMATCHED / MISSING_ISSUER. |
| FR-REC-004 | A study whose Patient ID and issuer pair is not registered shall be UNMATCHED (reason UNKNOWN_PATIENT). | A | M | AC-REC-004: Patient ID `NH99999` leads to UNMATCHED / UNKNOWN_PATIENT. |
| FR-REC-005 | Accession Number (0008,0050) shall resolve to exactly one order. The order's patient must be the patient matched by FR-REC-002; otherwise the study is CONFLICT (reason ACCESSION_PATIENT_MISMATCH). | A | M | AC-REC-005: A study for NH10025 with the accession of another patient's order leads to CONFLICT / ACCESSION_PATIENT_MISMATCH. |
| FR-REC-006 | A study with a matched patient but a missing accession number shall be UNMATCHED (reason MISSING_ACCESSION). The candidate patient is recorded. | A | M | AC-REC-006: No accession leads to UNMATCHED / MISSING_ACCESSION with the candidate patient shown. |
| FR-REC-007 | A study whose accession number matches no order shall be UNMATCHED (reason UNKNOWN_ACCESSION). | A | M | AC-REC-007: Accession `ACC-9999` leads to UNMATCHED / UNKNOWN_ACCESSION. |
| FR-REC-008 | When present in DICOM, normalized family name, given name, birth date and sex shall be compared with the matched patient. Any mismatch makes the study CONFLICT (reason DEMOGRAPHIC_MISMATCH). Values absent from DICOM are recorded as warnings and are not treated as mismatches. | A | M | AC-REC-008: DICOM name `KUMAR^RAVI` matches. `KUMAR^RAJ` leads to CONFLICT. A missing birth date leads to MATCHED with a warning recorded. |
| FR-REC-009 | The study modality shall equal the order modality, otherwise the study is CONFLICT (reason MODALITY_MISMATCH). | A | M | AC-REC-009: An MR study with the accession of a CT order leads to CONFLICT / MODALITY_MISMATCH. |
| FR-REC-010 | A study referring to a CANCELLED order, or to an order already linked to a different study, shall be CONFLICT (reason ORDER_CANCELLED or ORDER_ALREADY_LINKED). | A | M | AC-REC-010: A second, different study with ACC-5001 leads to CONFLICT / ORDER_ALREADY_LINKED. |
| FR-REC-011 | Instances within one study whose Patient ID, issuer or accession number differ from each other shall make the study CONFLICT (reason INTRA_STUDY_INCONSISTENCY). If the study was MATCHED, it is unlinked and the change is audited. | A | M | AC-REC-011: After 10 consistent instances, an 11th with a different Patient ID turns the study CONFLICT and makes it unavailable. |
| FR-REC-012 | Studies that are not MATCHED shall not appear in clinical worklists, the viewer or FHIR. They are visible only in the reconciliation queue, as metadata. | A | M | AC-REC-012: An UNMATCHED study is absent from the radiologist worklist, and gateway requests for it return 404. |
| FR-REC-013 | The system shall provide a reconciliation queue that lists UNMATCHED and CONFLICT studies with their reasons, the received DICOM identity values, and candidate records found by exact identifiers only. | A | M | AC-REC-013: The queue shows a MISSING_ISSUER study with its DICOM Patient ID and the exact-ID candidate patient. |
| FR-REC-014 | An Administrator may link a queued study to a patient and order, with a mandatory reason. The system re-validates that the order belongs to the patient, the modality matches, and the order is not already linked or cancelled. The original DICOM headers are not modified, and the study shows a "reconciled — DICOM identifiers differ" indicator. | A | M | AC-REC-014: A link with a mismatched order and patient is rejected. A valid link sets MATCHED (method MANUAL), shows the indicator and audits the action. |
| FR-REC-015 | An Administrator may reject (quarantine) a queued study with a reason, or unlink a MATCHED study with a reason. Unlinking is blocked if a FINAL report exists for the study. | A | M | AC-REC-015: Unlinking a reported study returns 409. Rejecting sets REJECTED and audits the action. |
| FR-REC-016 | Every automatic and manual identity decision shall be stored with the rule ID, input values, result, reason code, actor and timestamp. Previous decisions are retained. | A | M | AC-REC-016: A study's decision history shows all decisions in order. Nothing is overwritten. |
| FR-REC-017 | An Administrator may manually trigger re-evaluation of an UNMATCHED study (for example after registering the patient). The system applies the same rules as automatic matching. Re-evaluation is not automatic in the MVP. | A | S | AC-REC-017: After NH99999 is registered, the study stays UNMATCHED until re-evaluation is triggered, and then becomes MATCHED. |

### 3.6 Medical image viewer (FR-VIEW)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-VIEW-001 | Authorized users shall open a study from an ImageFlow worklist in OHIF. The study is selected by Study Instance UID. | A | M | AC-VIEW-001: Clicking "View" for ACC-5001 opens OHIF and displays that study's series. |
| FR-VIEW-002 | OHIF's DICOMweb data source shall point only to the ImageFlow imaging gateway. Orthanc shall not be directly reachable from the browser. | A | M | AC-VIEW-002: The browser network log shows only same-origin `/dicomweb/...` requests. Direct requests to the Orthanc port from the host fail (FR-SEC-012). |
| FR-VIEW-003 | The gateway shall authorize every request. The user must be authenticated, the role must be permitted to view images, the study must be in a viewable state for that role (see the role matrix), and the user must be permitted for that specific study. | A | M | AC-VIEW-003: A referring doctor requesting a study of another doctor's order receives 404. A radiologist requesting an AVAILABLE study receives 200. |
| FR-VIEW-004 | The gateway shall forward only an allow-listed set of read endpoints scoped to `/studies/{StudyUID}/...` (QIDO-RS and WADO-RS GET). It shall also allow study-level QIDO only with a `StudyInstanceUID` filter equal to an authorized study. Everything else is denied: STOW-RS, DELETE, WADO-URI, Orthanc REST paths, and unscoped QIDO. | A | M | AC-VIEW-004: `GET /dicomweb/studies` with no filter returns 403. `POST /dicomweb/studies` returns 405. `/dicomweb/../instances` returns 400 or 404. |
| FR-VIEW-005 | Denials shall return 401 (unauthenticated), 403 (role not permitted or operation not allowed) or 404 (study not visible to the user, or nonexistent). This avoids revealing whether a UID exists. | A | M | AC-VIEW-005: Requests for an existing-but-unauthorized UID and a nonexistent UID return identical 404 responses. |
| FR-VIEW-006 | The gateway shall rewrite BulkDataURI and other URLs in DICOMweb responses so that they point to gateway paths and never expose internal Orthanc hostnames or ports. | A | M | AC-VIEW-006: The metadata JSON for a study contains no occurrence of the internal Orthanc host or port. |
| FR-VIEW-007 | The viewer page shall display the persistent notice "Fictional data — not for diagnostic use". | A | M | AC-VIEW-007: An E2E check finds the notice on the viewer route. |
| FR-VIEW-008 | Viewer launch shall record one STUDY_VIEWED audit event per study open. Individual frame requests are not audited. | A | M | AC-VIEW-008: Opening a study once creates exactly one STUDY_VIEWED event. |

### 3.7 Radiology reports (FR-RPT)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-RPT-001 | A Radiologist may create a draft report for an AVAILABLE study. A study has at most one non-final report. | A | M | AC-RPT-001: Creating a report for a non-AVAILABLE study returns 409. A second draft for the same study returns 409. |
| FR-RPT-002 | A report contains findings (text), impression (text), status, author, created, updated and finalized timestamps, and the fixed disclaimer "Demonstration report — not a clinical diagnosis". | A | M | AC-RPT-002: A stored report has all fields. The rendered report shows the disclaimer. |
| FR-RPT-003 | Only the author may edit a DRAFT report. | A | M | AC-RPT-003: Another radiologist's edit attempt returns 403. |
| FR-RPT-004 | The author may finalize a draft only when findings and impression are non-empty. Finalization sets FINAL, the finalizer and the time, and moves the order to REPORTED. | A | M | AC-RPT-004: Finalizing an empty impression returns 400. A valid finalization sets FINAL and the order becomes REPORTED. |
| FR-RPT-005 | A FINAL report is immutable. Any modification attempt is rejected. | A | M | AC-RPT-005: A PUT on a final report returns 409, and the content is unchanged in the database. |
| FR-RPT-006 | A Referring doctor may view FINAL reports for their own orders only. DRAFT reports are never visible to Referring doctors. | A | M | AC-RPT-006: A referrer requesting a draft receives 404. A referrer requesting another doctor's final report receives 404. |
| FR-RPT-007 | Release B: a Radiologist may amend a FINAL report. This creates a new version with a reason, keeps all previous versions read-only, and sets status AMENDED. | B | S | AC-RPT-007: After amendment, versions 1 and 2 are retrievable and version 1 is unchanged. |
| FR-RPT-008 | Draft saves shall use optimistic locking to prevent lost updates. | A | S | AC-RPT-008: Two concurrent saves with the same version: one succeeds and the other returns 409. |

### 3.8 Security (FR-SEC)
Detail, rationale and the role matrix are in [SECURITY_REQUIREMENTS](../security/SECURITY_REQUIREMENTS.md).

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-SEC-001 | Users shall authenticate with username and password. Sessions are server-side, using a cookie set with HttpOnly and SameSite=Strict, plus Secure when TLS is enabled. | A | M | AC-SEC-001: Unauthenticated API calls return 401. The session cookie has the required flags. |
| FR-SEC-002 | Passwords shall be stored only as adaptive hashes (bcrypt or Argon2 through Spring Security's DelegatingPasswordEncoder). | A | M | AC-SEC-002: The database inspection shows only `{bcrypt}`- or `{argon2}`-prefixed hashes. |
| FR-SEC-003 | Authorization shall be role-based, using the roles and permissions in the role matrix. Access is denied by default. | A | M | AC-SEC-003: A parameterized test of every endpoint × role matches the matrix exactly. |
| FR-SEC-004 | Object-level authorization (patient, order, study, report) shall be enforced in the backend service layer, independently of the UI. | A | M | AC-SEC-004: Direct API calls with another user's object IDs return 404 or 403. Hiding UI elements is not relied on. |
| FR-SEC-005 | After 5 consecutive failed logins for one account, further attempts shall be blocked for 15 minutes. Each failure is audited. | A | M | AC-SEC-005: The 6th attempt within the window is refused even with the correct password. |
| FR-SEC-006 | Sessions shall expire after 30 minutes idle. Logout shall invalidate the server-side session. | A | M | AC-SEC-006: A request with a cookie after logout returns 401. |
| FR-SEC-007 | No default or hard-coded credentials shall exist. The initial administrator is created from a secret supplied by the environment, and the password must be changed on first login. | A | M | AC-SEC-007: A repo secret scan finds no credentials. The first admin login forces a password change. |
| FR-SEC-008 | Administrators shall create, disable and assign a role to users. A user has exactly one role in the MVP. | A | M | AC-SEC-008: A disabled user cannot log in. A role change takes effect on the next request. |
| FR-SEC-009 | State-changing API requests shall require a valid CSRF token. | A | M | AC-SEC-009: A POST without the token returns 403. |
| FR-SEC-010 | Responses shall include security headers: Content-Security-Policy (with documented allowances needed by OHIF, for example WASM), X-Content-Type-Options, Referrer-Policy and frame-ancestors 'none'. | A | S | AC-SEC-010: A header check on the UI and API routes shows all headers present. |
| FR-SEC-011 | All API input shall be validated (Bean Validation). Database access shall use parameterized queries only. The UI shall not render user content as raw HTML. | A | M | AC-SEC-011: SQL-injection and XSS payloads in search and report fields are stored and displayed inertly. |
| FR-SEC-012 | The Orthanc HTTP port shall not be published to the host. It is reachable only on the internal container network by the backend. | A | M | AC-SEC-012: A host request to the Orthanc HTTP port fails. A request from the backend container succeeds. |
| FR-SEC-013 | The Orthanc DICOM port shall be published on 127.0.0.1 only. Orthanc shall accept associations only from configured AEs (`DicomAlwaysAllowStore` false; called AET checked). | A | M | AC-SEC-013: An association from an unknown calling AET is rejected. A wrong called AET is rejected. The port is not reachable on the LAN interface. |
| FR-SEC-014 | The Orthanc REST API shall require authentication even on the internal network. Credentials come from secrets. | A | M | AC-SEC-014: An unauthenticated request from inside the network returns 401. |
| FR-SEC-015 | Secrets shall be supplied through an untracked environment file or Docker secrets. An `.env.example` file with placeholders is committed. | A | M | AC-SEC-015: The secret scan on the repo history is clean. Startup fails clearly if a required secret is missing. |
| FR-SEC-016 | All published ports (UI/API and DICOM) shall bind to 127.0.0.1 only. | A | M | AC-SEC-016: Port inspection shows no 0.0.0.0 bindings. |
| FR-SEC-017 | CI shall run dependency vulnerability scanning for Java, Python and JavaScript dependencies and container images. High or critical findings are triaged before release. | A | M | AC-SEC-017: CI reports scan results. Triage is recorded in the known-issues register. |
| FR-SEC-018 | Orthanc shall have a configured maximum storage size and shall reject new data when full rather than deleting existing data. | A | M | AC-SEC-018: When the cap is reached, further C-STORE requests fail and existing studies remain. |

### 3.9 Audit (FR-AUD)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-AUD-001 | The system shall record the audit events listed in SECURITY_REQUIREMENTS §6. These include login success and failure, logout, user management, patient and order changes, manifest receipt, study detection, identity decisions, reconciliation, completeness confirmation, study views, access denials, report create and finalize, FHIR reads (Release B) and health degradation. | A | M | AC-AUD-001: Each catalogued action produces exactly one event of the right type in tests. |
| FR-AUD-002 | Each audit event shall contain: event ID, UTC timestamp, actor (user or service), actor role, action, object type and ID, outcome, reason code, correlation ID and source IP. It shall not contain passwords, session tokens, pixel data or full demographic values. | A | M | AC-AUD-002: Schema inspection shows the fields. A log and audit scan finds no secrets or names. |
| FR-AUD-003 | The application database role shall have INSERT and SELECT privileges only on the audit table (no UPDATE or DELETE). | A | M | AC-AUD-003: UPDATE or DELETE as the application role fails with a permission error. |
| FR-AUD-004 | Administrators shall query audit events by time range, actor, action and object, with pagination. | A | M | AC-AUD-004: The filters return the correct subsets. Non-admins receive 403. |
| FR-AUD-005 | Audit events for state-changing operations shall be written in the same transaction as the change. If the audit write fails, the operation fails. | A | M | AC-AUD-005: With an audit write fault injected, the business change is rolled back. |

### 3.10 Administration and health (FR-ADM)

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-ADM-001 | The backend shall expose a health endpoint reporting backend, database and Orthanc reachability, ingestion lag (the latest Orthanc change sequence minus the checkpoint), Orthanc storage usage against its cap, and overall UP, DEGRADED or DOWN. Detail is visible to Administrators only. | A | M | AC-ADM-001: Stopping Orthanc changes the status to DEGRADED, with Orthanc DOWN in the details. |
| FR-ADM-002 | The Administrator UI shall show health, ingestion status and reconciliation queue counts. | A | S | AC-ADM-002: The dashboard values equal the API values. |
| FR-ADM-003 | The examination catalogue (code, display, modality) shall be seeded through database migration and readable through the API. | A | M | AC-ADM-003: A fresh database contains CT Chest, MR Brain and DX Chest. |

### 3.11 FHIR interoperability (FR-FHIR) — Release B
Detail is in [FHIR_SCOPE](../requirements/FHIR_SCOPE.md).

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| FR-FHIR-001 | The system shall support `GET [base]/Patient/[id]`. | B | M | AC-FHIR-001: A known ID returns a valid Patient. An unknown ID returns 404 with an OperationOutcome. |
| FR-FHIR-002 | The system shall support `GET [base]/Patient?identifier=[system]\|[value]`. | B | M | AC-FHIR-002: The search returns a Bundle (searchset) containing exactly the matching patient. |
| FR-FHIR-003 | The system shall support read of ImagingStudy and search by `patient` and by `identifier` (Study Instance UID as `urn:dicom:uid` / `urn:oid:`). | B | M | AC-FHIR-003: Searching by study UID returns one ImagingStudy whose series and instance counts equal Orthanc's. |
| FR-FHIR-004 | The system shall support read of DiagnosticReport and search by `patient`. Only FINAL (and, from FR-RPT-007, AMENDED) reports are exposed. | B | M | AC-FHIR-004: Draft reports are absent from search results and return 404 on read. |
| FR-FHIR-005 | Resource content and references shall follow the mapping in FHIR_SCOPE §3, and all references shall resolve within the server. | B | M | AC-FHIR-005: A reference-resolution test passes for all returned resources. |
| FR-FHIR-006 | Every resource type produced shall validate against the base FHIR R4 specification using the HAPI FHIR validator in automated tests, including negative tests with deliberately invalid resources. | B | M | AC-FHIR-006: Validation reports no errors for generated resources. A deliberately invalid resource produces errors. |
| FR-FHIR-007 | Unsupported interactions (create, update, delete, other types) shall return 405 or 404 with an OperationOutcome. The CapabilityStatement at `/metadata` shall list only the supported interactions. | B | M | AC-FHIR-007: POST /Patient returns 405. The CapabilityStatement matches the implemented interactions exactly. |
| FR-FHIR-008 | FHIR access shall require the `fhir-client` service principal, which is read-only. Only MATCHED and AVAILABLE studies, and patients and reports linked to them, are exposed. | B | M | AC-FHIR-008: Unauthenticated access returns 401. Data for an UNMATCHED study is never returned. |
| FR-FHIR-009 | FHIR errors shall be returned as OperationOutcome with appropriate HTTP status. Internal details (stack traces, SQL) are never returned. | B | M | AC-FHIR-009: Malformed search parameters return 400 with an OperationOutcome and no stack trace. |

---

## 4. Non-functional requirements

All performance targets are **targets on the 8 GB reference machine under the "demo" profile** (see [HARDWARE_RESOURCE_PLAN](../feasibility/HARDWARE_RESOURCE_PLAN.md)). They are not measured yet. Measurement procedures are defined in TEST_STRATEGY (TC-RES-*).

| ID | Requirement | Rel | Pri | Acceptance criterion |
|---|---|---|---|---|
| NFR-PERF-001 | A synthetic CT study of up to 128 instances (≤ 70 MB) shall reach COMPLETE within 60 s after the simulator finishes transmission and manifest submission. | A | S | AC-PERF-001: The median of 5 runs is ≤ 60 s, measured by timestamps. |
| NFR-PERF-002 | The first image of the reference CT series shall render in OHIF within 10 s of opening the study. | A | S | AC-PERF-002: The median of 5 cold-cache runs is ≤ 10 s (browser performance timing). |
| NFR-PERF-003 | Worklist and search API calls shall have p95 latency ≤ 500 ms with ≤ 1,000 orders and ≤ 1,000 studies seeded. | A | S | AC-PERF-003: A scripted load of 200 sequential requests gives p95 ≤ 500 ms. |
| NFR-PERF-004 | A newly stored instance shall be reflected in ImageFlow within 15 s (polling interval plus processing). | A | M | AC-PERF-004: The median lag over 20 instances is ≤ 15 s. |
| NFR-REL-001 | Repeated ingestion of identical events or data shall never create duplicate records (see FR-PACS-003). | A | M | AC-REL-001: 3 replays leave row counts identical. |
| NFR-REL-002 | A backend restart during ingestion shall lead to a consistent final state with no lost or duplicated instances. | A | M | AC-REL-002: Killing the backend at 50% of a 64-instance transmission and restarting gives a final count of 64 and the correct state. |
| NFR-REL-003 | An Orthanc restart shall not require manual database repair. Ingestion resumes automatically. | A | M | AC-REL-003: After an Orthanc restart mid-transmission, the study ends COMPLETE or INCOMPLETE correctly with no manual SQL. |
| NFR-REL-004 | When PostgreSQL is unavailable, the backend shall report DOWN, refuse state-changing requests with 503, pause ingestion without advancing the checkpoint, and recover automatically. | A | M | AC-REL-004: Stopping and starting PostgreSQL results in recovery, with all Orthanc changes processed. |
| NFR-REL-005 | The scripted end-to-end demo shall succeed 5 consecutive times from a clean start. | A | M | AC-REL-005: Five consecutive run logs show success. |
| NFR-PRIV-001 | Only datasets approved in DATASET_AND_LICENSE_REGISTER shall be used. No real patient data is permitted anywhere. | A | M | AC-PRIV-001: Every dataset in use has register status "Approved". The audit checklist is signed by the owner. |
| NFR-PRIV-002 | The repository shall exclude DICOM files, dataset archives, database dumps and secrets through ignore rules and a CI check that fails on DICOM content (files with the `DICM` preamble magic or a `.dcm` extension). The rules are specified in DATASET_SAFETY_POLICY §7 and created in Phase 2 or 3 after approval. | A | M | AC-PRIV-002: A test commit containing a `.dcm` file is blocked by CI. |
| NFR-PRIV-003 | Application logs shall not contain patient names, birth dates, passwords or session tokens. Internal IDs and fictional identifiers are permitted. | A | M | AC-PRIV-003: An automated log scan after the E2E run finds no seeded name or birth date strings. |
| NFR-PRIV-004 | Every UI page shall display "Fictional data — non-clinical demonstration". | A | M | AC-PRIV-004: The E2E test asserts the banner on all routes. |
| NFR-PRIV-005 | Synthetic datasets shall carry identification as synthetic: Patient Identity Removed (0012,0062) = YES, and an Image Comments (0020,4000) marker of `IMAGEFLOW SYNTHETIC`. | A | M | AC-PRIV-005: A tag check of all synthetic files confirms both. |
| NFR-MAIN-001 | The backend shall be a modular monolith with packages per module (patient, order, ingestion, matching, imaging gateway, report, audit, security, FHIR). Disallowed dependencies are enforced by architecture tests. | A | M | AC-MAIN-001: The architecture test fails when a forbidden dependency is introduced. |
| NFR-MAIN-002 | Line coverage shall be ≥ 80% for the matching, ingestion, gateway-authorization and simulator UID/tag modules. Overall coverage is reported. | A | M | AC-MAIN-002: The coverage report meets the threshold for the listed modules. |
| NFR-MAIN-003 | Linters and formatters (Java, Python, TypeScript) shall run in CI with zero errors. | A | M | AC-MAIN-003: The CI lint job passes. |
| NFR-MAIN-004 | Schema changes shall occur only through versioned Flyway migrations. | A | M | AC-MAIN-004: A fresh database built from migrations equals the expected schema. No manual DDL appears in the docs. |
| NFR-MAIN-005 | Every phase shall update the traceability matrix, known-issues register and phase report per AI_VERIFICATION_POLICY. | A | M | AC-MAIN-005: The phase exit review checklist is complete. |
| NFR-DEP-001 | The runtime stack shall start with Docker Compose using documented profiles (`core`, `viewer`, `demo`). | A | M | AC-DEP-001: `docker compose --profile demo up` brings all services healthy. |
| NFR-DEP-002 | Each container shall have a memory limit consistent with HARDWARE_RESOURCE_PLAN. | A | M | AC-DEP-002: `docker inspect` shows the limits. |
| NFR-DEP-003 | A fresh clone on a clean machine shall reach a working demo using only the README steps (excluding download time) within 30 minutes of active effort. | A | M | AC-DEP-003: A recorded clean-environment walkthrough succeeds. |
| NFR-DEP-004 | Container images shall be pinned by version (digest preferred), and language dependencies shall be locked (Maven/Gradle lock, pip lock with hashes, npm lockfile). | A | M | AC-DEP-004: No `latest` tags. Lockfiles are present and used in CI. |
| NFR-DEP-005 | Scripted backup and restore shall cover PostgreSQL and Orthanc storage together. After restore, the reconciliation sweep reports no inconsistencies. | A | M | AC-DEP-005: Backup, wipe and restore are followed by a sweep with zero MISSING_IN_PACS findings and zero unknown studies. |
| NFR-DEP-006 | A documented demo-reset procedure shall return the system to a known seeded state. | A | S | AC-DEP-006: Running the reset then the E2E demo succeeds. |
| NFR-COMP-001 | The UI and viewer shall support the current stable Chrome and Edge on Windows 11. | A | M | AC-COMP-001: The E2E suite passes on Chromium. The manual check on Edge is recorded. |

---

## 5. External interface requirements

| Interface | Description | Requirements |
|---|---|---|
| DICOM DIMSE (simulator → Orthanc) | C-ECHO and C-STORE. Simulator AET `IFSIM_CT`, `IFSIM_MR` or `IFSIM_DX`; Orthanc AET `IMAGEFLOW_PACS`; port published on 127.0.0.1. Proposed values, finalized in Phase 2. | FR-SIM-001, 002; FR-SEC-013 |
| Orthanc REST (backend → Orthanc) | `/changes`, `/studies`, `/instances/{id}/simplified-tags` (or equivalent), authenticated, on the internal network | FR-PACS-001…015; FR-SEC-014 |
| DICOMweb (OHIF → gateway → Orthanc) | QIDO-RS and WADO-RS read only, same-origin `/dicomweb` | FR-VIEW-002…006 |
| Manifest API (simulator → backend) | `POST /api/v1/transmissions` (JSON), service principal | FR-PACS-006, FR-SIM-009 |
| Application REST API (UI → backend) | JSON, OpenAPI-documented, session and CSRF | FR-PAT, FR-ORD, FR-REC, FR-RPT, FR-AUD, FR-ADM |
| FHIR R4 (client → backend) | `/fhir/r4`, read-only, JSON | FR-FHIR-001…009 |
| User interface | React SPA and OHIF, same origin through nginx | FR-VIEW-001, 007; NFR-PRIV-004 |

## 6. Data requirements
- Data ownership and the reference attributes are defined in [DATA_OWNERSHIP](../requirements/DATA_OWNERSHIP.md).
- Pixel data is never stored in PostgreSQL (FR-PACS-004).
- All timestamps are stored in UTC.
- All identifiers in the demo are fictional (NFR-PRIV-001).

## 7. Error handling
- API errors use RFC 9457 problem-details JSON, except FHIR, which uses OperationOutcome. Responses carry a correlation ID and no stack traces.
- Simulator errors are reported as per-instance outcomes and documented exit codes (FR-SIM-007, 008).
- Ingestion errors on a single change are logged with the change sequence. The change is retried up to 5 times. After that it is recorded in an ingestion error table and surfaced on the admin dashboard, and the checkpoint advances past it only after it has been recorded. This is proposed in D-009 and detailed in STUDY_LIFECYCLE §3.

## 8. Recovery requirements
Recovery is covered by:
- FR-PACS-002, 014, 015
- NFR-REL-002, 003, 004
- NFR-DEP-005

The procedures are in [STUDY_LIFECYCLE](../requirements/STUDY_LIFECYCLE.md) §7 and [DATA_OWNERSHIP](../requirements/DATA_OWNERSHIP.md) §5.

## 9. Requirement counts
Counts are computed from the tables above:
- **Functional: 105**
  - FR-SIM 12, FR-PAT 5, FR-ORD 5, FR-PACS 15, FR-REC 17, FR-VIEW 8, FR-RPT 8, FR-SEC 18, FR-AUD 5, FR-ADM 3, FR-FHIR 9
  - Release A: 95 (FR-RPT-007 and all 9 FR-FHIR are Release B)
- **Non-functional: 26**
  - PERF 4, REL 5, PRIV 5, MAIN 5, DEP 6, COMP 1
- **Acceptance criteria:** 131, one per requirement.
