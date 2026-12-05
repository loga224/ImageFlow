# Diagrams — System Context and Workflow

Status: proposed architecture (Phase 1). It will be refined in Phase 2. The state diagrams are in [STUDY_LIFECYCLE §6](../requirements/STUDY_LIFECYCLE.md#6-state-diagrams). The diagrams use Mermaid.

## 1. System context and containers
```mermaid
flowchart LR
    subgraph Host["Windows 11 host (8 GB) — local only"]
        Browser["Browser<br/>(ImageFlow UI + OHIF)"]
        Sim["ImageFlow Modality Simulator<br/>(Python CLI)"]
        subgraph WSL["WSL2 · Docker Engine"]
            Nginx["nginx<br/>127.0.0.1:8080<br/>static UI + OHIF, reverse proxy"]
            Backend["Spring Boot backend<br/>API · imaging gateway · ingestion · matching · audit · FHIR(B)"]
            Orthanc["Orthanc + DICOMweb<br/>(SQLite index)<br/>HTTP: internal only"]
            PG[("PostgreSQL<br/>internal only")]
        end
    end
    FhirClient["External FHIR client<br/>(Release B, local)"]

    Browser -- "HTTPS/HTTP same origin<br/>/ · /viewer · /api · /dicomweb" --> Nginx
    Nginx -- "/api, /dicomweb, /fhir" --> Backend
    Backend -- "REST /changes, /studies, tags<br/>DICOMweb (authenticated)" --> Orthanc
    Backend -- JDBC --> PG
    Sim -- "DICOM C-ECHO / C-STORE<br/>127.0.0.1:4242" --> Orthanc
    Sim -- "POST /api/v1/transmissions (manifest)" --> Nginx
    FhirClient -- "/fhir/r4 (read-only)" --> Nginx
```
Trust boundaries:
- The browser and the external client reach **only** nginx.
- Orthanc HTTP and PostgreSQL are never published.
- The DICOM port is bound to loopback.

## 2. Primary demonstration workflow (Ravi Kumar, CT Chest)
```mermaid
sequenceDiagram
    actor Admin as Administrator
    actor Doc as Referring doctor
    actor Tech as Technician
    participant UI as ImageFlow UI
    participant BE as Backend
    participant Sim as Simulator
    participant OR as Orthanc
    actor Rad as Radiologist

    Admin->>UI: Register patient NH10025 / IMAGEFLOW-DEMO
    UI->>BE: POST /patients → audit PATIENT_REGISTERED
    Doc->>UI: Create order ORD-5001 / ACC-5001 (CT Chest)
    Tech->>UI: Worklist → download job file
    Tech->>Sim: echo; send --profile CT --job ORD-5001.json
    Sim->>OR: C-ECHO, then C-STORE ×64 (per-instance status)
    Sim->>BE: POST manifest (64 instances, all 0x0000)
    loop every 5 s
        BE->>OR: GET /changes?since=checkpoint
        BE->>BE: upsert refs · match (R0–R11) · completeness · commit+checkpoint
    end
    BE-->>UI: Study MATCHED + COMPLETE ⇒ AVAILABLE; order IMAGES_AVAILABLE
    Rad->>UI: Open study
    UI->>BE: /dicomweb/studies/{uid}/... (session cookie)
    BE->>BE: authorize user × study
    BE->>OR: proxied WADO-RS / QIDO-RS
    Rad->>UI: Draft → Finalize report → order REPORTED
    Doc->>UI: View own order: images + FINAL report
    Note over BE: Audit events at each step; unmatched/conflicting studies → reconciliation queue instead
```

## 3. Exception path: unmatched study
```mermaid
flowchart TD
    A[Study detected] --> B{R0–R11}
    B -- pass --> M[MATCHED]
    B -- missing/unknown id --> U[UNMATCHED]
    B -- conflict --> C[CONFLICT]
    U --> Q[Reconciliation queue<br/>metadata only]
    C --> Q
    Q -- admin link + reason<br/>(re-validated) --> M
    Q -- admin reject + reason --> R[REJECTED / hidden]
    M --> AV{COMPLETE?}
    AV -- yes --> AVAIL[AVAILABLE]
```
