# Patient Identity Matching and Reconciliation Specification

| Field | Value |
|---|---|
| Work package | WP-04 |
| Status | Draft — proposed rules, **pending owner approval** (D-004, D-005, D-006, D-007) |
| Governing requirements | FR-REC-001 … FR-REC-017, FR-PACS-012, FR-PACS-013, FR-PAT-002 |
| Criticality | **Critical.** Mis-association of images to a patient is the highest-impact defect class in this project (R-03). |

> These rules are a design specification. They are not implemented or tested yet. Before they can be marked "Verified", the matching implementation needs independent review per [AI_VERIFICATION_POLICY](../quality/AI_VERIFICATION_POLICY.md) §4.

## 1. Principles
1. **Deterministic exact matching only.**
   - Names, age, birth date and sex are never used to create a match.
   - They are used only to detect conflicts.
2. **Fail safe.**
   - If any rule cannot be satisfied with certainty, the study is **not** linked. It goes to the reconciliation queue.
   - A study that is not linked is never shown clinically (FR-REC-012).
3. **Explainable.**
   - Every decision records the rule that fired, the inputs and the reason code (FR-REC-016).
4. **No silent changes.**
   - Links change only by an automatic rule evaluation or an audited, authorized human action with a reason.
5. **DICOM is not rewritten in the MVP.**
   - Manual reconciliation is a logical link in ImageFlow (D-006).
   - The original headers in Orthanc stay as received, and the UI shows the discrepancy.

## 2. Identifiers: purpose and limitations

| Identifier | Tag | Purpose in ImageFlow | Limitations |
|---|---|---|---|
| Patient ID | (0010,0020) | Primary patient key, paired with its issuer | Unique only within an issuer. Free text up to 64 chars (LO). Can be mistyped at the modality. |
| Issuer of Patient ID | (0010,0021) | Namespace for Patient ID (`IMAGEFLOW-DEMO`) | Type 3 (optional) in many IODs and often absent in real data. Free text, so there is no guarantee of consistent spelling. |
| Issuer of Patient ID Qualifiers Sequence | (0010,0024) | *Not used in the MVP.* Recorded if present. | Richer issuer typing (Universal Entity ID). Candidate for a future version. |
| Other Patient IDs Sequence | (0010,1002) | *Not used for matching.* Recorded if present. | Matching on alternative IDs increases ambiguity. |
| Accession Number | (0008,0050) | Links the study to the imaging order | Uniqueness is scoped to the issuing system. It may be empty. One accession can, in real practice, span several studies; the MVP rule is one accession = one study (FR-REC-010). |
| Issuer of Accession Number Sequence | (0008,0051) | *Not used in the MVP.* Recorded if present. | All MVP accessions are issued by ImageFlow. |
| Study Instance UID | (0020,000D) | Globally unique study key; links ImageFlow study references to Orthanc | Globally unique by design, but collisions occur in practice (bad UID generation, copying). Orthanc keys studies by Patient ID + Study UID, so the same UID under two patients becomes two Orthanc studies (verified in Phase 4, see TECHNOLOGY_ASSESSMENT V-03). |
| Series Instance UID | (0020,000E) | Series key, used for completeness per series | Same caveats as Study UID |
| SOP Instance UID | (0008,0018) | Instance key, used for duplicate detection and manifest completeness | The same UID with different content can't be detected once Orthanc ignores the duplicate (see §6, residual risk) |
| Patient's Name / Birth Date / Sex | (0010,0010) / (0010,0030) / (0010,0040) | **Conflict detection only** | Not unique. Formatting varies (PN component order, case). Can be empty. |
| Modality | (0008,0060) | Consistency check against the order's modality | Series-level attribute. A study may contain several modalities (for example a CT study with an SR series). In the MVP, the rule uses the image series modality: any series whose modality is in the order's modality set. |

## 3. Normalization rules (applied before comparison)
- N-1 **Patient ID, issuer and accession:** remove trailing spaces, which are DICOM padding.
  - Leading spaces and internal characters are preserved.
  - Comparison is case-sensitive.
  - No other transformation (no stripping of dashes, no zero-padding).
- N-2 **Patient's Name:**
  - Split the PN value on `^` into family and given components, using the alphabetic representation only.
  - Trim each component, uppercase it, and collapse internal whitespace.
  - The registered patient is normalized the same way.
  - Ideographic and phonetic representations are ignored.
- N-3 **Birth date:**
  - Compare a DICOM DA value `YYYYMMDD` to the registered ISO date.
  - A malformed DA value is treated as *present-but-invalid*, which results in CONFLICT (DEMOGRAPHIC_MISMATCH, sub-reason INVALID_DATE).
- N-4 **Sex:**
  - DICOM `M`/`F`/`O` is compared to the registered M/F/O/U.
  - If the registered value is U, DICOM values are not checked and a warning is recorded.
- N-5 **Empty or absent values:**
  - A zero-length value is treated as absent.

## 4. Evaluation algorithm
The algorithm runs at study detection, on any instance whose identity attributes differ from those recorded, and on manual re-evaluation (FR-REC-001, FR-REC-017).

```
R0  Collision checks (FR-PACS-012/013): Study UID or SOP UID collision        → CONFLICT (STUDY_UID_COLLISION | SOP_UID_COLLISION)
R1  Intra-study consistency: all instances share PatientID/Issuer/Accession  → else CONFLICT (INTRA_STUDY_INCONSISTENCY)
R2  Patient ID present                                                       → else UNMATCHED (MISSING_PATIENT_ID)
R3  Issuer present                                                           → else UNMATCHED (MISSING_ISSUER)
R4  (PatientID, Issuer) resolves to exactly 1 registered patient             → 0: UNMATCHED (UNKNOWN_PATIENT); >1: CONFLICT (DUPLICATE_PATIENT_IDENTIFIER)*
R5  Demographic conflict check (name, DOB, sex where present)                → mismatch: CONFLICT (DEMOGRAPHIC_MISMATCH)
R6  Accession present                                                        → else UNMATCHED (MISSING_ACCESSION), candidate patient recorded
R7  Accession resolves to exactly 1 order                                    → 0: UNMATCHED (UNKNOWN_ACCESSION)
R8  Order.patient == patient from R4                                         → else CONFLICT (ACCESSION_PATIENT_MISMATCH)
R9  Order status not CANCELLED and order not linked to another study         → else CONFLICT (ORDER_CANCELLED | ORDER_ALREADY_LINKED)
R10 Study modality matches order modality                                    → else CONFLICT (MODALITY_MISMATCH)
R11 All pass                                                                 → MATCHED (method AUTO); order → IN_PROGRESS or IMAGES_AVAILABLE
```
\* R4 with more than one result should be impossible because of FR-PAT-002, which enforces a unique (ID, issuer) pair in the database. The rule exists as a defensive check, and a hit raises a high-severity audit event.

Rules are evaluated in order, and the first failing rule decides the outcome. The decision record stores the outcome of **all** rules that were evaluated, which helps diagnosis.

## 5. Decision table
This table is the source for the parameterized test TC-MAT-12. Abbreviations: "Reg" = registered patient, "Ord" = order.

| # | Scenario | PID | Issuer | Accession | Demographics | Modality | Result | Reason code | Test |
|---|---|---|---|---|---|---|---|---|---|
| D1 | Happy path (Ravi Kumar) | NH10025 = Reg | IMAGEFLOW-DEMO | ACC-5001 → Ord of NH10025 | all equal | CT = CT | **MATCHED** | — | TC-MAT-01 |
| D2 | Happy path, DICOM demographics absent | = Reg | = | → own Ord | absent | = | **MATCHED** + warnings | DEMOGRAPHICS_ABSENT (warning) | TC-MAT-01 |
| D3 | Wrong patient identifier | NH10052 (unregistered) | = | ACC-5001 | n/a | = | UNMATCHED | UNKNOWN_PATIENT | TC-MAT-02 |
| D4 | Wrong ID that belongs to another registered patient | NH10026 (= other Reg) | = | ACC-5001 (Ord of NH10025) | other patient's | = | CONFLICT | ACCESSION_PATIENT_MISMATCH | TC-MAT-05 |
| D5 | Missing issuer | NH10025 | absent | ACC-5001 | equal | = | UNMATCHED | MISSING_ISSUER | TC-MAT-03 |
| D6 | Different issuer | NH10025 | OTHER-HOSP | ACC-5001 | equal | = | UNMATCHED | UNKNOWN_PATIENT | TC-MAT-04 |
| D7 | Case difference in ID | nh10025 | = | ACC-5001 | equal | = | UNMATCHED | UNKNOWN_PATIENT | TC-MAT-11 |
| D8 | Trailing-space padding | `NH10025 ` | = | `ACC-5001 ` | equal | = | **MATCHED** | — | TC-MAT-11 |
| D9 | Missing Patient ID | absent | = | ACC-5001 | any | = | UNMATCHED | MISSING_PATIENT_ID | TC-MAT-12 |
| D10 | Accession missing | = Reg | = | absent | equal | = | UNMATCHED | MISSING_ACCESSION | TC-MAT-06 |
| D11 | Accession unknown | = Reg | = | ACC-9999 | equal | = | UNMATCHED | UNKNOWN_ACCESSION | TC-MAT-06 |
| D12 | Accession of another patient's order | = Reg | = | ACC-5002 (Ord of other) | equal | = | CONFLICT | ACCESSION_PATIENT_MISMATCH | TC-MAT-05 |
| D13 | Name conflict | = Reg | = | own | name KUMAR^RAJ | = | CONFLICT | DEMOGRAPHIC_MISMATCH | TC-MAT-07 |
| D14 | DOB conflict | = Reg | = | own | DOB differs | = | CONFLICT | DEMOGRAPHIC_MISMATCH | TC-MAT-07 |
| D15 | Sex conflict | = Reg | = | own | F vs M | = | CONFLICT | DEMOGRAPHIC_MISMATCH | TC-MAT-07 |
| D16 | Invalid DOB format | = Reg | = | own | DOB `1981-13-45` | = | CONFLICT | DEMOGRAPHIC_MISMATCH / INVALID_DATE | TC-MAT-07 |
| D17 | Modality mismatch | = Reg | = | own (CT order) | equal | MR | CONFLICT | MODALITY_MISMATCH | TC-MAT-08 |
| D18 | Order cancelled | = Reg | = | own (CANCELLED) | equal | = | CONFLICT | ORDER_CANCELLED | TC-MAT-09 |
| D19 | Order already linked to another study (duplicate study for one order) | = Reg | = | own (linked) | equal | = | CONFLICT | ORDER_ALREADY_LINKED | TC-MAT-09 |
| D20 | Instances disagree on PID within a study | mixed | = | own | — | = | CONFLICT | INTRA_STUDY_INCONSISTENCY | TC-MAT-10 |
| D21 | Same Study UID under two Patient IDs | — | — | — | — | — | CONFLICT (both studies) | STUDY_UID_COLLISION | TC-ING-09 |
| D22 | Same SOP UID in two studies | — | — | — | — | — | CONFLICT (both) | SOP_UID_COLLISION | TC-ING-08 |
| D23 | Duplicate (ID, issuer) in registry (defensive) | = 2 Reg | = | — | — | — | CONFLICT | DUPLICATE_PATIENT_IDENTIFIER | TC-MAT-12 |
| D24 | Retransmission of identical, already MATCHED study | = | = | own (linked to **this** study) | equal | = | MATCHED (unchanged) | — (no new decision) | TC-ING-01 |

**Multiple possible matches:**
- Only exact keys are used, and (ID, issuer) and accession are unique in the database. So "multiple candidates" can arise only through D23 (a defensive check) or D19 and D21.
- Each of these produces CONFLICT. None of them picks a candidate.

## 6. Scenario rules (WP-04 checklist)

| Topic | Rule |
|---|---|
| Exact ID + issuer | R2–R4 apply; normalization N-1 |
| Missing issuer | UNMATCHED / MISSING_ISSUER. There is no implicit default issuer, even though only one issuer exists in the demo (D-005, Q-04). Alternative considered: a per-AE default issuer. It was rejected for the MVP because it hides a data-quality defect. |
| Unknown patient | UNMATCHED / UNKNOWN_PATIENT. The study is held in the queue. Registering the patient later does **not** auto-link the study; an admin triggers re-evaluation (FR-REC-017, D-007). |
| Duplicate patient identifier | Prevented at registration (FR-PAT-002, 409). A defensive R4 check raises CONFLICT. |
| Accession mismatch | Accession belongs to a different patient → CONFLICT / ACCESSION_PATIENT_MISMATCH |
| Demographic conflict | CONFLICT / DEMOGRAPHIC_MISMATCH. Demographics are never used to "repair" a match. |
| Study UID conflict | CONFLICT on all affected studies (FR-PACS-013) |
| Duplicate study | (a) Identical retransmission is absorbed (FR-PACS-011, D24). (b) A different study with the same accession → ORDER_ALREADY_LINKED (D19). |
| Missing mandatory information | Missing Patient ID, issuer or accession → UNMATCHED with a specific reason. Missing Study, Series or SOP UIDs are rejected at the simulator (FR-SIM-003); Orthanc itself requires them. |
| Manual reconciliation | §7 |
| Authorized correction | Admin unlink or relink with a reason. Blocked if a FINAL report exists (FR-REC-015). Report amendment and relinking of reported studies come in Release B. |
| Audit history | Every decision is stored (FR-REC-016) and generates audit events (§8) |

**Residual risk (documented, not solved in the MVP):**
- Orthanc ignores a retransmitted instance with an identical hierarchy when `OverwriteInstances=false`.
- So a *different* object sent with a reused SOP UID in the same hierarchy is silently dropped by Orthanc. ImageFlow cannot detect this.
- Mitigations:
  - The simulator records the SHA-256 of each object in the manifest.
  - In Release B, the ingestion step may compare Orthanc's stored MD5 attachment against a manifest MD5.
- This risk is tracked as R-11.

## 7. Minimum reconciliation interface (Release A)
**Access:** Administrators perform actions. Technicians may view the queue (see the role matrix).

**Queue list (FR-REC-013) columns:**
- detected time
- identity state and reason code
- DICOM Patient ID / issuer / accession / name / DOB / sex, as received
- study description and modality
- instance count and completeness state
- candidate patient and order, found by **exact** identifier lookup only

**Detail view:**
- the decision history (all rules and their outcomes)
- the series list (metadata only)
- **no image viewing** of unmatched studies in Release A

  The trade-off: an admin cannot visually confirm the images. This is accepted to avoid exposing images that are not linked to a patient. An image preview restricted to the admin role is a Release B candidate (OPEN_QUESTIONS Q-06).

**Actions:**

| Action | Preconditions | Validation | Result |
|---|---|---|---|
| Link to patient + order | State UNMATCHED or CONFLICT (not a collision reason) | The order belongs to the patient, the modality matches, and the order is not cancelled or linked. The reason is mandatory (≥ 10 chars). | MATCHED (method MANUAL), "DICOM identifiers differ" indicator, audit RECONCILIATION_LINKED |
| Reject / quarantine | Any queued state | Reason mandatory | REJECTED. The study stays in Orthanc and is hidden. Audit RECONCILIATION_REJECTED. |
| Re-evaluate | UNMATCHED | — | The rules run again. Audit IDENTITY_REEVALUATED. |
| Unlink | MATCHED, no FINAL report | Reason mandatory | UNMATCHED (MANUAL_UNLINK), order reverted, audit RECONCILIATION_UNLINKED |

Studies with a collision reason (STUDY_UID_COLLISION or SOP_UID_COLLISION) can only be **rejected** in Release A. Resolving them properly requires modifying the DICOM data, which is out of scope.

## 8. Required audit events
- IDENTITY_DECISION (auto)
- IDENTITY_CONFLICT_RAISED
- RECONCILIATION_LINKED
- RECONCILIATION_REJECTED
- RECONCILIATION_UNLINKED
- IDENTITY_REEVALUATED
- PATIENT_DEMOGRAPHICS_EDITED
- DUPLICATE_IDENTIFIER_DETECTED (defensive, high severity)

The fields are defined in FR-AUD-002, and the full catalogue is in [SECURITY_REQUIREMENTS](../security/SECURITY_REQUIREMENTS.md) §6.

## 9. Open items
- Q-04: approval of the strict missing-issuer rule.
- Q-06: whether admins may preview images of unmatched studies (proposed answer: not in Release A).
- V-03: verify in Phase 4 how Orthanc behaves when the same Study UID arrives under different Patient IDs.
