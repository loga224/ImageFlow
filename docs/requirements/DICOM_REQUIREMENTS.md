# DICOM Requirements and Metadata Consistency

| Field | Value |
|---|---|
| Status | Draft — Phase 1 |
| Related requirements | FR-SIM-001 … 012, FR-PACS-004, FR-SEC-013, NFR-PRIV-005 |

This document gives the DICOM-specific detail behind the simulator and ingestion requirements. A formal DICOM Conformance Statement is **not** produced. ImageFlow makes no conformance claims (constraint 13).

## 1. Network roles (proposed, finalized in Phase 2)

| Entity | Role | AET | Port |
|---|---|---|---|
| Simulator | Storage SCU, Verification SCU | `IFSIM_CT`, `IFSIM_MR`, `IFSIM_DX` | ephemeral |
| Orthanc | Storage SCP, Verification SCP | `IMAGEFLOW_PACS` | 4242, published on 127.0.0.1 only |

Orthanc is configured with a `DicomModalities` entry per simulator AET. `DicomAlwaysAllowStore=false` and `DicomCheckCalledAet=true`. Host checking (`DicomCheckModalityHost`) may not work behind Docker NAT, so it is verified in Phase 4 **(V-06)**.

## 2. SOP classes and transfer syntaxes (Release A)

| Modality | SOP Class | UID |
|---|---|---|
| CT | CT Image Storage | 1.2.840.10008.5.1.4.1.1.2 |
| MR | MR Image Storage | 1.2.840.10008.5.1.4.1.1.4 |
| DX | Digital X-Ray Image Storage – For Presentation | 1.2.840.10008.5.1.4.1.1.1.1 |
| (all) | Verification | 1.2.840.10008.1.1 |

- **Transfer syntaxes:** Explicit VR Little Endian (1.2.840.10008.1.2.1), plus Implicit VR Little Endian (1.2.840.10008.1.2) offered as a fallback.
- **Synthetic datasets** are generated uncompressed.
- **Compressed syntaxes** are out of scope for Release A. This avoids codec issues in OHIF and in the simulator.
- **Secondary Capture** objects are excluded from Release A datasets, because they carry a higher risk of burned-in PHI (see DATASET_SAFETY_POLICY).

## 3. Metadata consistency rules (simulator preparation)
These rules apply to FR-SIM-004 … 006.

| Rule | Description |
|---|---|
| MC-1 | Within one job, all instances share one Study Instance UID and one set of patient and accession values |
| MC-2 | All instances of a source series map to one new Series UID. Series Number and Modality are unchanged. |
| MC-3 | All SOP Instance UIDs are new and unique, and (0002,0003) Media Storage SOP Instance UID equals (0008,0018) |
| MC-4 | Frame of Reference UID is remapped consistently. Instances that shared a FoR still share one. |
| MC-5 | Geometry is unchanged: Image Position/Orientation (Patient), Pixel Spacing, Slice Thickness, Slice Location, Rows/Columns, Bits Allocated/Stored, Rescale Slope/Intercept, Photometric Interpretation |
| MC-6 | Pixel Data is byte-identical (verified by SHA-256) |
| MC-7 | References inside the dataset that point to remapped UIDs are updated (for example Referenced Image Sequence, Source Image Sequence). References to UIDs outside the dataset are left unchanged and logged as a warning. |
| MC-8 | Patient Name in PN format `FAMILY^GIVEN`, for example `KUMAR^RAVI`. Patient Birth Date in DA format. Sex M/F/O. |
| MC-9 | Study Date and Time are set to the job time (optional flag); otherwise unchanged |
| MC-10 | Private tags in the source dataset are **removed** by default, unless the dataset's register entry explicitly allows them (dataset safety) |

## 4. Reference attributes extracted at ingestion
See DATA_OWNERSHIP §3 for the list stored in PostgreSQL.

## 5. Validation tools (planned, not installed)
- **dciodvfy** (dicom3tools, free): IOD validation of synthetic output. Used in Phase 4 to check that generated objects are valid enough. Availability on Windows or WSL is verified in Phase 3.
- **pydicom-based tag diff script:** covers MC-1 … MC-10, in the simulator test suite.

## 6. Malformed objects
- The simulator rejects unreadable files before sending (FR-SIM-003).
- To test how Orthanc handles malformed objects that bypass simulator validation (TC-DCM-07), the test sends a deliberately corrupted object using a raw pynetdicom test client. The expected Orthanc rejection behaviour is recorded as observed, not assumed.
