# User Stories and Given–When–Then Acceptance Criteria

Status: Draft, Phase 1. The stories reference SRS requirements. Given–When–Then (GWT) criteria are provided for the critical requirements: identity, completeness, duplicates, authorization, report integrity and recovery.

| ID | Story | Requirements | Release |
|---|---|---|---|
| US-01 | As an **administrator**, I want to register a fictional patient with an identifier and issuer, so that incoming studies can be matched exactly. | FR-PAT-001, 002 | A |
| US-02 | As a **referring doctor**, I want to create an imaging order with an accession number, so that the resulting study is linked to my request. | FR-ORD-001, 002 | A |
| US-03 | As a **technician**, I want a modality-filtered worklist with a downloadable job file, so that I can enter identical identifiers into the simulator without retyping them. | FR-ORD-005 | A |
| US-04 | As a **technician**, I want to verify DICOM connectivity before sending, so that I can find configuration problems early. | FR-SIM-002 | A |
| US-05 | As a **technician**, I want the simulator to report per-instance C-STORE results truthfully, so that I never believe a failed transmission succeeded. | FR-SIM-007, 008 | A |
| US-06 | As a **technician**, I want prepared objects to keep their geometry and UID relationships, so that the images remain valid and viewable. | FR-SIM-004 … 006 | A |
| US-07 | As a **system operator**, I want ingestion to be idempotent and restart-safe, so that replays and crashes never create duplicates or lose instances. | FR-PACS-002, 003, 014; NFR-REL-001, 002 | A |
| US-08 | As a **radiologist**, I want only complete studies to appear as available, so that I never read a partial study. | FR-PACS-007 … 010 | A |
| US-09 | As a **technician**, I want to confirm completeness manually for studies without a manifest, so that real-world-like studies can still become available, with accountability. | FR-PACS-008 | A |
| US-10 | As a **data steward (administrator)**, I want studies to link to patients only by exact identifier rules, so that images are never attached to the wrong patient. | FR-REC-002 … 011 | A |
| US-11 | As an **administrator**, I want a reconciliation queue with reasons and decision history, so that I can resolve unmatched or conflicting studies safely. | FR-REC-013 … 016 | A |
| US-12 | As a **radiologist**, I want to open available studies in a web viewer, so that I can review images. | FR-VIEW-001 | A |
| US-13 | As a **security reviewer**, I want every image request authorized per study, so that users cannot reach studies outside their permissions by editing URLs. | FR-VIEW-003 … 006 | A |
| US-14 | As a **radiologist**, I want to draft and finalize a report, so that the referring doctor receives a result. | FR-RPT-001 … 004 | A |
| US-15 | As a **referring doctor**, I want to see only my own orders' images and final reports, so that I get my results without seeing other patients. | FR-RPT-006, FR-VIEW-003 | A |
| US-16 | As an **administrator**, I want an append-only audit trail I can search, so that I can see who accessed or changed what. | FR-AUD-001 … 005 | A |
| US-17 | As an **administrator**, I want a health view showing component and ingestion status, so that I notice failures before a demo. | FR-ADM-001, 002 | A |
| US-18 | As an **owner**, I want one-command, memory-limited deployment, so that the demo is reproducible on my 8 GB machine. | NFR-DEP-001 … 003 | A |
| US-19 | As an **owner**, I want the repository to block DICOM files and secrets, so that patient data or credentials are never published. | NFR-PRIV-002, FR-SEC-015 | A |
| US-20 | As an **external application developer**, I want to read Patient, ImagingStudy and DiagnosticReport as validated FHIR R4, so that I can integrate in a standard way. | FR-FHIR-001 … 009 | B |
| US-21 | As a **radiologist**, I want to amend a final report with the history preserved, so that corrections are traceable. | FR-RPT-007 | B |
| US-22 | As an **owner**, I want backup and restore with consistency checks, so that I can recover a broken demo environment. | NFR-DEP-005 | A |

## Given–When–Then criteria (critical)

**GWT-01 (US-10, FR-REC-002) — Exact match**
- Given patient NH10025 / IMAGEFLOW-DEMO and order ACC-5001 (CT) exist,
- When a CT study arrives with exactly those identifiers and the same demographics,
- Then the study becomes MATCHED (AUTO), is linked to ORD-5001, and an IDENTITY_DECISION audit event records rule results R0–R10.

**GWT-02 (US-10, FR-REC-003) — Missing issuer**
- Given patient NH10025 is registered,
- When a study arrives with Patient ID NH10025 and no Issuer of Patient ID,
- Then the study is UNMATCHED with reason MISSING_ISSUER, is absent from all worklists, and the gateway returns 404 for it.

**GWT-03 (US-10, FR-REC-005) — Accession conflict**
- Given ACC-5002 belongs to another patient's order,
- When a study for NH10025 carries ACC-5002,
- Then the study is CONFLICT / ACCESSION_PATIENT_MISMATCH and neither order changes status.

**GWT-04 (US-10, FR-REC-004) — Wrong patient identifier**
- Given NH10052 is not registered,
- When a study arrives with Patient ID NH10052,
- Then the study is UNMATCHED / UNKNOWN_PATIENT and **no** patient is associated, even if the name equals a registered patient's name.

**GWT-05 (US-07, FR-PACS-003) — Duplicate replay**
- Given a COMPLETE study with 64 instance references,
- When the same job is retransmitted and the change log is replayed,
- Then the instance reference count is still 64, there is exactly one STUDY_DETECTED event, and the state is still COMPLETE.

**GWT-06 (US-08, FR-PACS-009) — Interrupted transmission**
- Given a manifest that declares 64 instances,
- When the association aborts after 20 instances and the grace period expires,
- Then the study is INCOMPLETE / TRANSMISSION_FAILED and is not on the radiologist worklist.

**GWT-07 (US-08, FR-PACS-008) — Stability is not completeness**
- Given a study was received without a manifest,
- When Orthanc reports StableStudy,
- Then the study is AWAITING_VERIFICATION and does not become COMPLETE without a technician's confirmation.

**GWT-08 (US-13, FR-VIEW-003) — Cross-patient access**
- Given referring doctor A owns ORD-5001 and doctor B owns ORD-5002,
- When doctor A requests `/dicomweb/studies/{UID of ORD-5002}/metadata`,
- Then the response is 404, no metadata is returned, and ACCESS_DENIED is audited.

**GWT-09 (US-13, FR-VIEW-004) — Unscoped DICOMweb query**
- Given an authenticated radiologist,
- When they call `GET /dicomweb/studies` without a StudyInstanceUID filter,
- Then the response is 403.

**GWT-10 (US-13, FR-SEC-012) — Direct Orthanc access**
- Given the demo profile is running,
- When a client on the host connects to the Orthanc HTTP port,
- Then the connection fails, because the port is not published.

**GWT-11 (US-14, FR-RPT-005) — Final report immutability**
- Given a FINAL report,
- When its author sends an update,
- Then the response is 409 and the stored content is unchanged.

**GWT-12 (US-07, NFR-REL-002) — Restart during ingestion**
- Given a 64-instance transmission is in progress,
- When the backend process is killed at about 50% and restarted,
- Then after completion the study has exactly 64 instance references, its correct state, and no duplicate events.

**GWT-13 (US-11, FR-REC-015) — Unlink blocked after reporting**
- Given a MATCHED study with a FINAL report,
- When an administrator requests unlink,
- Then the response is 409 and the link is unchanged.

**GWT-14 (US-20, FR-FHIR-008) — No FHIR exposure of unmatched studies (Release B)**
- Given an UNMATCHED study,
- When the FHIR client searches ImagingStudy by its UID,
- Then the Bundle is empty.

---
User story count: **22**. GWT criteria count: **14**.
