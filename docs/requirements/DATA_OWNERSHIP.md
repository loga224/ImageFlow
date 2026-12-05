# Data Ownership and Consistency Model (Conceptual)

| Field | Value |
|---|---|
| Work package | WP-10 |
| Status | Draft — conceptual model only. This is **not** a physical schema; that is designed in Phase 2. |
| Related requirements | FR-PACS-002 … 005, 014; NFR-REL-001 … 004; NFR-DEP-005 |

## 1. Authoritative systems

| Data category | System of record | Copy elsewhere? | Notes |
|---|---|---|---|
| DICOM objects (pixel data, full headers) | **Orthanc** | No. PostgreSQL never stores pixel or bulk data (FR-PACS-004). | |
| DICOM hierarchy (patient/study/series/instance) | **Orthanc** | PostgreSQL holds *references* plus selected attributes | References can be rebuilt from Orthanc by the sweep |
| Orthanc internal index | Orthanc (SQLite, D-013) | — | Not shared with ImageFlow PostgreSQL |
| Application patients and identifiers | **PostgreSQL** | Read-only exposure through FHIR (Release B) | |
| Imaging orders, accession numbers | **PostgreSQL** | Copied into DICOM by the simulator from the job file | The DICOM copy is not authoritative |
| Study references, completeness and identity state | **PostgreSQL** | — | Derived from Orthanc plus rules |
| Identity decisions, reconciliation records | **PostgreSQL** | — | Append-only history |
| Transmission manifests | **PostgreSQL** (as received) | Local JSON file on the simulator side | The manifest is a claim, verified against Orthanc |
| Users, roles, sessions | **PostgreSQL** | — | |
| Reports (and versions in Release B) | **PostgreSQL** | FHIR DiagnosticReport is a view | Reports are not written back to DICOM (no DICOM SR) |
| Audit events | **PostgreSQL** (append-only grants) | — | |
| Ingestion checkpoint, ingestion errors | **PostgreSQL** | — | |
| Secrets | Untracked env file or Docker secrets | — | FR-SEC-015 |

## 2. Conceptual entities
```
Patient(id, identifierValue, issuer, family, given, birthDate, sex)       UNIQUE(identifierValue, issuer)
ImagingOrder(id, orderId, accession, patient→, exam→, modality, requester→User, status)   UNIQUE(orderId), UNIQUE(accession)
ExamCatalogue(code, display, modality)
StudyRef(id, orthancStudyId, studyInstanceUid, completenessState, identityState, identityReason,
         patient→?, order→?, firstReceived, lastReceived, flags)          UNIQUE(orthancStudyId); INDEX(studyInstanceUid)
SeriesRef(id, study→, orthancSeriesId, seriesInstanceUid, modality, receivedCount)
InstanceRef(id, series→, orthancInstanceId, sopInstanceUid, sopClassUid, receivedAt)   UNIQUE(orthancInstanceId); INDEX(sopInstanceUid)
DicomIdentitySnapshot(study→, patientId, issuer, accession, name, birthDate, sex)    -- as received
Manifest(jobId, study UID, payload, receivedAt)                           UNIQUE(jobId)
IdentityDecision(id, study→, ruleResults, outcome, reason, method AUTO|MANUAL, actor, reasonText, at)   append-only
Report(id, study→, status, findings, impression, author→, version, finalizedAt)
User(id, username, passwordHash, role, enabled, failedAttempts, lockedUntil)
AuditEvent(id, at, actor, role, action, objectType, objectId, outcome, reason, correlationId, sourceIp)  append-only
IngestionCheckpoint(singleton lastSeq, updatedAt)
IngestionError(changeSeq, resource, error, attempts, at)
```

## 3. Reference attributes stored per instance or study (FR-PACS-004)
- **Instance:** SOP Instance UID, SOP Class UID, Instance Number, Orthanc instance ID.
- **Series:** Series Instance UID, Modality, Series Number, Series Description, Orthanc series ID.
- **Study:** Study Instance UID, Study Date/Time, Study Description, Accession Number, Orthanc study ID.
- **Identity snapshot:** Patient ID, Issuer of Patient ID, Patient Name, Birth Date, Sex. These are stored because matching and conflict display need them; the values are fictional.

## 4. Stable identifiers

| Key | Used for | Stability |
|---|---|---|
| Orthanc resource IDs | Joining PostgreSQL references to Orthanc | Deterministic hash of DICOM identifiers. Stable across Orthanc restarts and restores of the same data **(V-03)**. |
| DICOM UIDs | Cross-system identity, FHIR mapping | Stable unless DICOM is modified (not done in the MVP) |
| ImageFlow surrogate IDs (UUID) | API and FHIR resource IDs | Stable. Internal database sequence IDs are never exposed. |

## 5. Consistency and recovery requirements

| Situation | Requirement | Ref |
|---|---|---|
| Data synchronization | Orthanc → PostgreSQL only, one way, through the change feed plus the sweep. ImageFlow never writes DICOM to Orthanc. | FR-PACS-001, 014 |
| Duplicate prevention | Unique constraints on natural keys. Counts recomputed, not incremented. | FR-PACS-003 |
| Failed synchronization | Retry, then ingestion_error. Surfaced on health. The sweep re-attempts. | D-009 |
| Missing PACS study | MISSING_IN_PACS. Not viewable. Admin is alerted through health. | FR-PACS-014 |
| Database restart | Checkpoint-based resume | NFR-REL-004 |
| Orthanc restart | Backoff and resume. Sequence-regression detection. | NFR-REL-003, STUDY_LIFECYCLE §7 |
| Backup | PostgreSQL dump plus a copy of the Orthanc storage folder and index, taken as a pair with containers stopped (cold backup, MVP). Backup files are kept out of Git and stored only on the local disk. | NFR-DEP-005 |
| Restore / recovery reconciliation | Restore the pair, start, then the sweep reports any drift. The target is zero drift. | NFR-DEP-005, TC-BKP-01 |
