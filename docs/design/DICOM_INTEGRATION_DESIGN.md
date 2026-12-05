# DICOM Integration Design

Status: **design.** It builds on [DICOM_REQUIREMENTS](../requirements/DICOM_REQUIREMENTS.md), [STUDY_LIFECYCLE](../requirements/STUDY_LIFECYCLE.md) and [PATIENT_IDENTITY_RULES](../requirements/PATIENT_IDENTITY_RULES.md), and does not repeat them.

> Nothing in this document has been executed. Orthanc behaviours marked **(V-xx)** are unverified until Phase 4.

## 1. Simulator CLI (`imageflow-sim`)
```
imageflow-sim echo     --pacs 127.0.0.1:4242 --called-aet IMAGEFLOW_PACS --calling-aet IFSIM_CT
imageflow-sim validate --dataset D:\ImageFlowData\approved\SYN-CT-01 --profile CT
imageflow-sim send     --dataset ... --profile CT --job ORD-5001.json [--dry-run] [--abort-after N] [--skip N]
imageflow-sim resend   --run runs\<jobId>            # same UID map, same jobId (duplicate test)
imageflow-sim generate --profile CT --out ...         # synthetic generator (Phase 4)
```
- The API endpoint and key come from the environment (`IMAGEFLOW_API_URL`, `IMAGEFLOW_API_KEY`), never from CLI arguments, so they don't end up in shell history.
- Each run writes to `runs/<jobId>/`, which is outside the repository:
  - `uid-map.json`
  - `announcement.json`
  - `result.json`
  - `sim.log`
- Prepared files are written to a temporary directory and deleted after sending.
- Exit codes are as specified in FR-SIM-008.

### 1.1 Send pipeline
```mermaid
flowchart LR
  V[validate files<br/>FR-SIM-003/011] --> P[prepare in temp dir<br/>tags + UID remap MC-1..10] --> A[announce manifest<br/>POST /transmissions] --> S[associate + C-STORE loop<br/>record each status] --> R[release/abort] --> M[PUT result<br/>retry ×3] --> X[exit code]
```
- **If the announcement fails** (API down), the simulator stops before sending (exit 4, "manifest API unavailable"). Sending without an announcement would create a study that cannot become COMPLETE. The alternative is `--no-manifest`, which deliberately creates a study whose completeness must be verified manually (used to demonstrate FR-PACS-008).
- **If the result submission fails** after 3 retries: `result.json` is kept, `imageflow-sim report --run …` can resubmit it later, and the exit code is 1.

## 2. DICOM association
- **Presentation contexts.** For each distinct SOP Class in the job, propose:
  - Explicit VR Little Endian (preferred)
  - Implicit VR Little Endian (fallback)
  - plus the file's own transfer syntax if it differs (for example a compressed syntax in a public dataset)
- pynetdicom allows at most 128 presentation contexts. Release A uses only 3 SOP classes.
- **Choosing the context per file:**
  - Send with an accepted context whose transfer syntax equals the file's syntax.
  - If the file is Explicit VR LE and only Implicit was accepted, pynetdicom's conversion between the two uncompressed little-endian syntaxes is acceptable. It is lossless, and it is logged as `TS_CONVERTED`.
  - Any other mismatch makes that instance FAILURE (`NO_ACCEPTED_CONTEXT`). No compression or decompression is performed.
- **Timeouts:** ACSE 10 s, DIMSE 30 s, network 30 s. A timeout causes an abort; the remaining instances are recorded as NOT_SENT.
- **One association per job.** If the association drops mid-job, the run does **not** reconnect automatically. The run ends as partial and the technician uses `resend`. This keeps the outcome unambiguous.

## 3. Orthanc configuration (applied in Phase 4)
```jsonc
{
  "Name": "IMAGEFLOW_PACS",
  "DicomAet": "IMAGEFLOW_PACS",
  "DicomPort": 4242,
  "DicomCheckCalledAet": true,
  "DicomAlwaysAllowStore": false,            // only DicomModalities may store (V-06)
  "DicomAlwaysAllowEcho": false,
  "DicomModalities": {
    "IFSIM_CT": ["IFSIM_CT", "0.0.0.0", 0],  // host check behaviour behind Docker NAT: V-06
    "IFSIM_MR": ["IFSIM_MR", "0.0.0.0", 0],
    "IFSIM_DX": ["IFSIM_DX", "0.0.0.0", 0]
  },
  "RemoteAccessAllowed": true,               // needed for the backend container; port 8042 is NOT published
  "AuthenticationEnabled": true,
  "RegisteredUsers": { "imageflow-backend": "${ORTHANC_BACKEND_PASSWORD}" },
  "OverwriteInstances": false,
  "StableAge": 60,
  "MaximumStorageSize": 2048,                // MB
  "MaximumStorageMode": "Reject",            // V-05
  "IngestTranscoding": "",                   // no transcoding on ingest
  "DicomWeb": { "Enable": true, "Root": "/dicom-web/", "EnableWado": false, "StudiesMetadata": "Full", "SeriesMetadata": "Full" }
}
```
- Secrets are injected through environment variables in the orthancteam image (Phase 4 confirms the mechanism).
- WADO-URI is disabled (`EnableWado: false`).
- Orthanc Explorer is unreachable because port 8042 is not published.

## 4. Ingestion engine
**Poll loop** (single thread, `@Scheduled(fixedDelay=5s)`):
```
seq = checkpoint.last_seq
resp = orthanc.GET /changes?since=seq&limit=100
if resp.Last < seq: raise CHECKPOINT_REGRESSION → audit, reset to 0 (idempotency makes replay safe)
for change in resp.Changes (ascending):
   tx {
     handle(change)                      # NewInstance | StableStudy | others → no-op
     checkpoint.last_seq = change.Seq
   } on error → retry ≤5 with backoff, then tx{ ingestion_error insert; checkpoint.last_seq = change.Seq }
```

`handle(NewInstance)`:
1. `GET /instances/{id}` (parent IDs) and `GET /instances/{id}/simplified-tags`, or `?short`, chosen in Phase 4 (V-04).
2. Upsert `study` by `orthanc_study_id`, `series` by `orthanc_series_id`, `instance` by `orthanc_instance_id` (`INSERT … ON CONFLICT DO NOTHING`).
3. If the instance row was **newly inserted**:
   - recompute counts with `SELECT count(*)`
   - run collision checks:
     - another `instance` with the same `sop_instance_uid` but a different `orthanc_instance_id` leads to SOP_UID_COLLISION
     - another `study` with the same `study_instance_uid` leads to STUDY_UID_COLLISION
4. If the study was newly created, or the instance's identity tuple differs from the study snapshot, run the matching engine (pure function), write `identity_decision`, and update the state.
5. Run completeness evaluation (§6).
6. Record audit events. `STUDY_DETECTED` is written only when the study row was inserted, never on replay.

`handle(StableStudy)`: set `stable_at` and run completeness evaluation.

**Sweep** (at startup, every 15 min, and on demand by an admin later):
- List `GET /studies`. Ingest any Orthanc study unknown to the database through the same handler path, iterating its instances.
- Mark database studies absent from Orthanc as `MISSING_IN_PACS`.
- Re-evaluate ANNOUNCED transmissions whose grace period has expired.
- Retry unresolved `ingestion_error` rows.

## 5. Transmission manifest v1
D-029 and D-030 refine FR-SIM-009 and FR-PACS-006: the manifest is now two-step, and completeness is based on receipt.

**Step 1 — announcement** (before any C-STORE):
```json
{
  "schema": "imageflow.transmission/v1",
  "jobId": "0193f5c2-…", "simulatorVersion": "0.1.0",
  "modalityProfile": "CT", "callingAet": "IFSIM_CT", "calledAet": "IMAGEFLOW_PACS",
  "studyInstanceUid": "2.25.…", "patientId": "NH10025", "issuerOfPatientId": "IMAGEFLOW-DEMO",
  "accessionNumber": "ACC-5001", "datasetId": "SYN-CT-01",
  "expected": { "count": 64, "series": [
     { "seriesInstanceUid": "2.25.…", "modality": "CT", "count": 64,
       "instances": [ { "sopInstanceUid": "2.25.…", "sha256": "…" } ] } ] }
}
```

**Step 2 — result** (after release or abort, including partial):
```json
{
  "schema": "imageflow.transmission-result/v1", "jobId": "0193f5c2-…",
  "startedAt": "…Z", "completedAt": "…Z", "association": "RELEASED | ABORTED | REJECTED | FAILED",
  "instances": [ { "sopInstanceUid": "2.25.…", "outcome": "SUCCESS", "dimseStatus": 0 } ],
  "summary": { "expected": 64, "success": 64, "warning": 0, "failure": 0, "notSent": 0 }
}
```

**Three numbers, never conflated:**

| Term | Source | Meaning |
|---|---|---|
| **Expected** | Announcement | Instances the simulator intended to send |
| **Transmitted** | Result (SUCCESS or WARNING outcomes) | Instances for which Orthanc returned a non-failure C-STORE status. **This is a claim.** |
| **Received** | Orthanc, through ingestion (`instance` rows in this study whose SOP UID ∈ expected) | Instances actually present in the PACS. **This is the only basis for completeness.** |

The UI shows all three, for example "Expected 64 · Transmitted 64 · Received 64".

## 6. Completeness algorithm
Evaluated on NewInstance, StableStudy, announcement, result, grace expiry and sweep.

```
T = latest transmission for study_instance_uid (by announced_at), or none
if T is none:
    state = RECEIVING; if stable_at: AWAITING_VERIFICATION          # never COMPLETE automatically
elif received ⊇ expected(T):
    state = COMPLETE
    if T.status==REPORTED and T has FAILURE/NOT_SENT outcomes: flag TRANSMISSION_STATUS_MISMATCH  # present anyway
elif T.status==REPORTED and (failure+notSent>0) and now > T.reported_at + grace:
    state = INCOMPLETE (TRANSMISSION_FAILED)
elif now > (T.reported_at or T.announced_at) + grace:
    state = INCOMPLETE (T.status==ANNOUNCED ? TRANSMISSION_ABANDONED : MISSING_INSTANCES | MISSING_SERIES)
else:
    state = RECEIVING (or AWAITING_VERIFICATION if stable)
received_extra = received − expected(T)  → if state was COMPLETE: AWAITING_VERIFICATION + UNEXPECTED_INSTANCE
```
- The default grace period is 10 minutes. It is configurable, and set to 30 s in tests.
- **StableStudy alone never yields COMPLETE.**
- A manual technician confirmation is the only other path to COMPLETE (audited, `method=MANUAL`).

## 7. Duplicates and failure recovery (summary)
| Situation | Behaviour |
|---|---|
| Same job resent (`resend`) | Same UIDs. Orthanc keeps the originals (V-02). Upserts are no-ops. Counts are unchanged. The result PUT for the same `jobId` is idempotent. |
| Partial send, then `resend` | Missing instances arrive. Evaluation changes INCOMPLETE to COMPLETE (FR-PACS-010). |
| Backend down during send | Orthanc stores the data. On restart, the poller resumes from the checkpoint. If the announcement was rejected, the simulator never sent (§1.1). |
| Orthanc down during send | The association fails, the result reports the outcome and the backend shows DEGRADED. After Orthanc restarts, the technician uses `resend`. |
| Same SOP UID in another study, or the same Study UID with another patient | CONFLICT (collision); reject only (Release A) |

## 8. OHIF launch and configuration
- **OHIF** is a pinned v3 release build, served by nginx at `/viewer/` (with `routerBasename: '/viewer'`).
- **Data source** (`app-config.js`, Phase 8; V-08):
  ```js
  dataSources: [{ namespace: '@ohif/extension-default.dataSourcesModule.dicomweb', sourceName: 'imageflow',
    configuration: { friendlyName: 'ImageFlow (authorized gateway)', name: 'imageflow',
      qidoRoot: '/dicomweb', wadoRoot: '/dicomweb', wadoUriRoot: '/dicomweb',
      qidoSupportsIncludeField: false, imageRendering: 'wadors', thumbnailRendering: 'wadors',
      enableStudyLazyLoad: true, supportsFuzzyMatching: false, supportsWildcard: false,
      bulkDataURI: { enabled: true, relativeResolution: 'studies' }, omitQuotationForMultipartRequest: true } }],
  showStudyList: false,   // no study browser: studies are opened only through ImageFlow launch
  ```
- **Launch:** `/viewer/viewer?StudyInstanceUIDs=<uid>`. The study list route is disabled, because OHIF's study list would otherwise issue unscoped QIDO requests, which the gateway rejects anyway.
- **Gateway rewriting:** the gateway buffers JSON responses (≤ 20 MB cap), replaces the internal prefix `http://orthanc:8042/dicom-web` with `/dicomweb`, and streams all non-JSON responses (frames, bulk) without buffering.
- **Viewer limitations** are documented in [UI_UX_DESIGN §2.10](UI_UX_DESIGN.md).
