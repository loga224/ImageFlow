# Study Detection, Completeness, Duplicate Handling and Lifecycles

| Field | Value |
|---|---|
| Work package | WP-06 (plus state diagrams) |
| Status | Draft — proposed design, **pending owner approval** (D-008, D-009, D-010, D-011) |
| Governing requirements | FR-PACS-001 … FR-PACS-015, FR-REC-001, FR-REC-011, FR-ORD-003, FR-RPT-001 … 007, NFR-REL-001 … 004 |

> Orthanc behaviours cited here come from Orthanc documentation as the author understands it. They have **not** been verified against a running instance. Items marked **(V-xx)** are verification tasks listed in [TECHNOLOGY_ASSESSMENT](../feasibility/TECHNOLOGY_ASSESSMENT.md) §4.

## 1. Detection mechanisms compared

| Option | How it works | Pros | Cons | Verdict |
|---|---|---|---|---|
| A. Poll Orthanc `/changes?since=N&limit=M` | The backend reads the change log (NewInstance, NewSeries, NewStudy, StableStudy, …) from a persisted sequence number | Simple. Pull-based: nothing is lost while the backend is down. Easy to test and replay. The checkpoint gives exactly-once *effects* when combined with idempotency. | Polling latency (5 s). Change-log retention and limits must be checked **(V-04)**. | **Recommended for the MVP** |
| B. Orthanc Lua / Python plugin callbacks → HTTP webhook | Orthanc pushes events to the backend | Low latency | Events are lost if the backend is down, unless retry and outbox logic is built inside Orthanc scripts. Adds code inside the PACS, so there are two places to test. | Rejected for the MVP |
| C. Periodic full scan of `/studies` | Lists all studies and diffs them against the database | Robust, self-healing | O(n) cost. Coarse. Slow to detect individual instances. | **Used as a complement** (reconciliation sweep, FR-PACS-014) |
| D. Orthanc forwards to a backend DICOM SCP | The backend receives a C-STORE copy | Exact per-instance events | Duplicates pixel traffic and storage logic, and is complex | Rejected |
| E. Rely on StableStudy alone | Treat the study as done after `StableAge` seconds of inactivity | Trivial | **Inactivity is not proof of completeness** (brief, Step 6) | Used only as a *hint* that leads to AWAITING_VERIFICATION |

**Decision (D-008):** use A for incremental detection, plus C as a startup and periodic safety net.

## 2. Ingestion processing model
1. **Poll:** fetch `GET /changes?since={checkpoint}&limit=100`.
2. **Process each change in sequence order:**
   - `NewInstance` → fetch the instance tags. Upsert the patient-study-series-instance references using natural keys:
     - instance: (Orthanc instance ID) unique, plus an index on SOP Instance UID
     - study: (Orthanc study ID) unique, plus an index on Study Instance UID
   - Update counts (FR-PACS-005).
   - Run collision checks (FR-PACS-012/013) and identity evaluation (FR-REC-001).
   - Run completeness evaluation (§5).
   - `StableStudy` → completeness evaluation (§5).
   - Other change types are ignored but advance the checkpoint.
3. **Commit atomically:** for each change (or small batch), the effects and the new checkpoint value are committed in **one transaction** (FR-PACS-002). The result is at-least-once delivery with idempotent effects, which gives exactly-once outcomes.
4. **Idempotency (FR-PACS-003):**
   - All writes are upserts on unique keys.
   - Events with exactly-once semantics, such as STUDY_DETECTED, are guarded by a unique constraint (event type + object ID).
   - Counters are **recomputed** from instance rows, not incremented. Replay therefore cannot inflate them.
5. **Errors (D-009):**
   - A change that fails processing is retried up to 5 times with backoff.
   - After that it is written to an `ingestion_error` record, and the checkpoint advances past it in the same transaction.
   - The error is surfaced on the health endpoint and the admin dashboard.
   - The periodic sweep re-attempts affected studies.
   - Rationale: one poison change must not block all ingestion, and it must not be lost silently either.
6. **Unavailability:**
   - Orthanc down → backoff, DEGRADED status, checkpoint unchanged (FR-PACS-015).
   - PostgreSQL down → the poller stops and the backend is DOWN (NFR-REL-004).

## 3. Duplicate and conflict handling

| Case | Orthanc behaviour (expected, **V-02/V-03**) | ImageFlow behaviour |
|---|---|---|
| Same SOP UID, same Patient/Study/Series (identical retransmission) | With `OverwriteInstances=false` (default), the existing instance is kept and the new one discarded. The C-STORE response status for this case must be verified **(V-02)**. A new NewInstance change is not expected to be logged. | No count change. If a NewInstance does appear, the upsert makes it a no-op (FR-PACS-011). The simulator records the status it received, whatever it is. |
| Same SOP UID, different content, same hierarchy | Same as above; the new content is dropped | **Not detectable in the MVP** (residual risk R-11). In Release B, compare the manifest hash with the Orthanc MD5. |
| Same SOP UID, different Study/Series/Patient | Orthanc derives resource IDs from the hierarchy, so it creates a separate instance resource **(V-03)** | SOP_UID_COLLISION → CONFLICT on both studies (FR-PACS-012) |
| Same Study UID, different Patient ID | A separate Orthanc study resource **(V-03)** | STUDY_UID_COLLISION → CONFLICT on both (FR-PACS-013) |
| Second distinct study for the same accession | Stored normally | ORDER_ALREADY_LINKED → CONFLICT (FR-REC-010) |
| Duplicate change events (replay, restart) | — | Idempotent upserts (FR-PACS-003) |
| Duplicate manifest submission | — | Idempotent by `jobId` (FR-PACS-006) |

Setting `OverwriteInstances=true` was considered and **rejected**: it lets a later bad send silently replace good data.

## 4. Simulator manifest: a demonstration completeness mechanism

### 4.1 Why it is needed
A DICOM C-STORE stream has no "end of study" marker. Physical modalities in real departments may signal completion in two ways:
- **Modality Performed Procedure Step (MPPS)**: N-CREATE/N-SET with status COMPLETED, listing the performed series and the referenced instances.
- **Storage Commitment** (N-ACTION/N-EVENT-REPORT): asks the archive to confirm that it holds a listed set of instances.

Many sites rely on neither, and instead use technologist QA and the PACS's own stability heuristics.

Status in ImageFlow:
- **MPPS is out of scope.** It would need an MPPS SCP, and Orthanc is not expected to provide one natively (to be confirmed in V-04b).
- **Storage Commitment is out of scope for Release A.** Orthanc documents storage-commitment SCP support; it is a Release C candidate.

> **Phase 2 refinement (D-029, D-030):** the manifest is now two-step (announce before sending, report the result after), and completeness depends only on which instances were received. The authoritative schema and algorithm are in [DICOM_INTEGRATION_DESIGN §5–6](../design/DICOM_INTEGRATION_DESIGN.md). The single-document example below is kept for history.

### 4.2 The ImageFlow mechanism (simulator-specific, labelled as such in the UI and docs)
After transmitting, the simulator `POST`s a manifest to `/api/v1/transmissions` (FR-SIM-009, FR-PACS-006):

```json
{
  "jobId": "uuid",
  "simulatorVersion": "0.1.0",
  "modalityProfile": "CT",
  "callingAet": "IFSIM_CT",
  "calledAet": "IMAGEFLOW_PACS",
  "startedAt": "2026-…Z",
  "completedAt": "2026-…Z",
  "studyInstanceUid": "2.25.…",
  "patientId": "NH10025",
  "issuerOfPatientId": "IMAGEFLOW-DEMO",
  "accessionNumber": "ACC-5001",
  "series": [
    {
      "seriesInstanceUid": "2.25.…",
      "modality": "CT",
      "expectedInstances": 64,
      "instances": [
        { "sopInstanceUid": "2.25.…", "sha256": "…", "outcome": "SUCCESS", "status": "0x0000" }
      ]
    }
  ],
  "summary": { "total": 64, "success": 64, "warning": 0, "failure": 0, "notSent": 0 }
}
```

The manifest is the simulator's **claim**. ImageFlow does not trust it blindly. COMPLETE requires that every listed SOP UID is actually present in Orthanc under the stated study (FR-PACS-007).

## 5. Completeness rules
Completeness is evaluated on NewInstance, on StableStudy, on manifest receipt, on grace-period expiry and during the sweep.

| Condition | Completeness state |
|---|---|
| Instances arriving, no manifest yet, not stable | RECEIVING |
| No manifest, Orthanc StableStudy received | AWAITING_VERIFICATION (never auto-COMPLETE; FR-PACS-008) |
| Manifest received and every manifest SOP UID is present in the study | **COMPLETE** |
| Manifest received with failure or notSent > 0, and the instances are still missing when the grace period expires | INCOMPLETE (TRANSMISSION_FAILED) |
| Manifest received, all claimed success, but some SOP UIDs are missing after the grace period (default 10 min) | INCOMPLETE (MISSING_INSTANCES) |
| An instance not in the manifest arrives after COMPLETE | AWAITING_VERIFICATION + flag UNEXPECTED_INSTANCE |
| A series in the manifest has zero instances in Orthanc after the grace period | INCOMPLETE (MISSING_SERIES) |
| Technician confirms an AWAITING_VERIFICATION study (reason required) | COMPLETE (method MANUAL_CONFIRMATION, audited) |
| Sweep finds no Orthanc study for a database reference | MISSING_IN_PACS |

Delayed instances: an instance arriving during the grace period keeps the study in RECEIVING or AWAITING_VERIFICATION. An instance arriving after INCOMPLETE triggers re-evaluation (FR-PACS-010).

## 6. State diagrams

### 6.1 Study completeness state
```mermaid
stateDiagram-v2
    [*] --> RECEIVING: first NewInstance
    RECEIVING --> COMPLETE: manifest ∧ all manifest SOP UIDs present
    RECEIVING --> AWAITING_VERIFICATION: StableStudy ∧ no manifest
    RECEIVING --> INCOMPLETE: grace expired ∧ manifest instances missing
    AWAITING_VERIFICATION --> COMPLETE: manifest satisfied OR technician confirms (audited)
    AWAITING_VERIFICATION --> RECEIVING: new instance
    INCOMPLETE --> RECEIVING: new instance (retransmission)
    COMPLETE --> AWAITING_VERIFICATION: unexpected instance (flag)
    RECEIVING --> MISSING_IN_PACS: sweep: absent in Orthanc
    AWAITING_VERIFICATION --> MISSING_IN_PACS: sweep
    COMPLETE --> MISSING_IN_PACS: sweep
    INCOMPLETE --> MISSING_IN_PACS: sweep
    MISSING_IN_PACS --> RECEIVING: reappears (e.g., restore)
```

### 6.2 Study identity state
```mermaid
stateDiagram-v2
    [*] --> PENDING: study detected
    PENDING --> MATCHED: rules R0–R11 pass
    PENDING --> UNMATCHED: missing/unknown identifier
    PENDING --> CONFLICT: conflict rule fired
    UNMATCHED --> MATCHED: admin link (reason) / re-evaluation passes
    CONFLICT --> MATCHED: admin link (reason; not for UID collisions)
    UNMATCHED --> REJECTED: admin reject
    CONFLICT --> REJECTED: admin reject
    MATCHED --> CONFLICT: intra-study inconsistency / collision detected
    MATCHED --> UNMATCHED: admin unlink (no FINAL report)
```
**Availability (derived):** `AVAILABLE ⇔ completeness = COMPLETE ∧ identity = MATCHED`. These are the six states the brief requires the system to distinguish:

| Brief term | ImageFlow representation |
|---|---|
| Receiving study | completeness RECEIVING |
| Awaiting verification | completeness AWAITING_VERIFICATION |
| Available for demonstration | AVAILABLE (derived) |
| Incomplete / failed transmission | completeness INCOMPLETE (TRANSMISSION_FAILED / MISSING_INSTANCES / MISSING_SERIES) |
| Unmatched study | identity UNMATCHED |
| Conflicting identity | identity CONFLICT |

Keeping the two dimensions separate (D-011) means a study can be, for example, COMPLETE but UNMATCHED. A single combined state machine would need roughly 25 combined states.

### 6.3 Order lifecycle
```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: order created
    SCHEDULED --> IN_PROGRESS: study MATCHED (not yet COMPLETE)
    SCHEDULED --> IMAGES_AVAILABLE: study MATCHED ∧ COMPLETE
    IN_PROGRESS --> IMAGES_AVAILABLE: study becomes COMPLETE
    IMAGES_AVAILABLE --> IN_PROGRESS: study loses COMPLETE (unexpected instance)
    IN_PROGRESS --> SCHEDULED: study unlinked
    IMAGES_AVAILABLE --> SCHEDULED: study unlinked (no FINAL report)
    IMAGES_AVAILABLE --> REPORTED: report finalized
    SCHEDULED --> CANCELLED: cancel (no study linked)
    REPORTED --> AMENDED: report amended (Release B)
```
All other transitions are invalid (FR-ORD-003).

### 6.4 Report lifecycle
```mermaid
stateDiagram-v2
    [*] --> DRAFT: radiologist creates (study AVAILABLE)
    DRAFT --> DRAFT: author edits (optimistic lock)
    DRAFT --> FINAL: author finalizes (findings+impression present)
    FINAL --> AMENDED: amendment with reason (Release B; new version)
```

## 7. Restart and recovery behaviour

| Event | Expected behaviour | Requirement / test |
|---|---|---|
| Backend crash mid-ingestion | Uncommitted change effects are rolled back and the checkpoint is not advanced. On restart, changes are reprocessed idempotently and the startup sweep runs. | FR-PACS-002, 014; NFR-REL-002; TC-ING-02, TC-ING-10 |
| Orthanc restart mid-transmission | The simulator association fails and the manifest records failures. The backend backs off. Afterwards the study is INCOMPLETE until retransmitted. | FR-PACS-009, 015; NFR-REL-003; TC-ING-11 |
| PostgreSQL restart | The backend reports DOWN and returns 503 for writes. The poller pauses and resumes from the last committed checkpoint. | NFR-REL-004; TC-ING-12 |
| Orthanc database reset or restored to an older state | The change sequence may restart or regress. The backend detects `Last < checkpoint`, logs a critical event, resets the checkpoint to 0 and relies on idempotency plus the sweep (**V-04**). | FR-PACS-014 |
| Restore from backup | Restore PostgreSQL and Orthanc as a pair, then run the sweep (NFR-DEP-005) | TC-BKP-01 |

## 8. Configuration parameters (proposed defaults)

| Parameter | Default | Note |
|---|---|---|
| Poll interval | 5 s | NFR-PERF-004 |
| Change batch limit | 100 | |
| Orthanc `StableAge` | 60 s | A hint only |
| Completeness grace period | 10 min | After the manifest or the last instance |
| Sweep interval | 15 min, plus at startup | |
| Error retry count | 5 | Then recorded as an ingestion error |
