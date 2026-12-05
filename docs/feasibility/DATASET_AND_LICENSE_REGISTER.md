# Dataset Inventory and Third-Party License Register

| Field | Value |
|---|---|
| Status | Template plus candidates. **No dataset has been downloaded, inspected or approved.** **No license has been verified against its current text.** |
| Policy | [DATASET_SAFETY_POLICY](../security/DATASET_SAFETY_POLICY.md) |

## Part 1 — Dataset inventory

### 1.1 Template (one row per dataset)

| Field | Description |
|---|---|
| Dataset ID | `SYN-<MOD>-nn` for synthetic, `PUB-<source>-nn` for public |
| Source | Organization or project |
| Source URL | The exact page the terms were read from |
| License | Name, version and date the terms were read |
| Modality | CT / MR / DX |
| Study / Series / Instance count | Measured after download |
| File size | Measured |
| Transfer syntax(es) | Measured |
| SOP classes present | Measured |
| De-identification evidence | Source documentation, tag (0012,0062/0063) values |
| Private tags present / removed | Measured |
| Pixel-data review status | Not started / Passed (reviewer, date) / Failed |
| Redistribution permission | Yes / No / Unclear → treat as No |
| SHA-256 manifest | Path to the checksum file (stored outside Git or as a text file only) |
| Approval status | Candidate / Approved for download / Approved for use / Rejected |
| Residual risks | Text |

### 1.2 Planned and candidate datasets

| Dataset ID | Source | Source URL | License | Modality | Counts | Size | TS | De-id evidence | Pixel review | Redistribution | Approval | Residual risks |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SYN-CT-01 | ImageFlow generator (Phase 4) | n/a (repo script) | Project license (generated data) | CT | 1 / 1 / 64 (planned) | ~8.5 MB (est.) | Explicit VR LE | Synthetic by construction; NFR-PRIV-005 markers | Required (sanity check) | Yes (but files still not committed) | **Proposed — pending owner approval (Q-03)** | Synthetic images are not clinically realistic |
| SYN-MR-01 | ImageFlow generator | n/a | as above | MR | 1 / 1 / 20 | ~2.7 MB (est.) | Explicit VR LE | Synthetic | Required | Yes | Proposed | as above |
| SYN-DX-01 | ImageFlow generator | n/a | as above | DX | 1 / 1 / 1 | 2–8 MB (est.) | Explicit VR LE | Synthetic | Required | Yes | Proposed | as above |
| SYN-CT-02 | ImageFlow generator (after Phase 3) | n/a | as above | CT | 1 / 1 / 128 | ~64 MB (est.) | Explicit VR LE | Synthetic | Required | Yes | Proposed (conditional on measurements) | Memory |
| PUB-PYD-01 | pydicom test data files (e.g., `CT_small.dcm`, `MR_small.dcm`) | github.com/pydicom/pydicom-data (to be confirmed) | **Varies per file; unverified** | CT, MR | Single files | Small | Mixed (some compressed) | Unknown per file | Not started | Unclear | Candidate (unit-test use only) | Single images are not full studies; license varies |
| PUB-TCIA-01 | The Cancer Imaging Archive, a chest CT collection (e.g., LIDC-IDRI or similar, to be chosen) | cancerimagingarchive.net (collection page to be recorded) | **Per collection; commonly CC BY 3.0/4.0; some collections restricted; unverified** | CT | Large; a subset is needed | Large (subset) | Varies | TCIA de-identification process documented by the source (to be verified) | Not started | Typically allowed with attribution under CC BY, but treat as **No** for the repo | Candidate (optional; needed only if realism is required) | Download size; burned-in annotations possible; citation obligations |
| PUB-OSX-01 | OsiriX/Horos sample datasets | — | **Restrictive terms understood; unverified** | various | — | — | — | — | — | Likely No | **Not recommended**; avoid unless the terms are verified | Licensing |

## Part 2 — Third-party software license register
These entries reflect the author's understanding of each project's license as of Phase 1. **Every entry needs verification against the pinned version's LICENSE file (V-13).**

| Component | Expected license | Use in ImageFlow | Obligations / notes | Verified? |
|---|---|---|---|---|
| Orthanc (core) | GPLv3+ | Unmodified official container | No obligation from network use alone; GPL obligations apply if modified binaries are redistributed | No |
| Orthanc DICOMweb plugin | AGPLv3+ | Unmodified, in the official container | AGPL network clause applies to modified versions; we do not modify it | No |
| OHIF Viewer v3 | MIT | Pinned release, configuration only | Keep the license notice | No |
| pydicom | MIT | Simulator | Notice | No |
| pynetdicom | MIT | Simulator | Notice | No |
| NumPy | BSD-3-Clause | Synthetic generator | Notice | No |
| PySide6 (Release B) | LGPLv3 / commercial | Simulator GUI | Dynamic linking; do not modify Qt | No |
| Spring Boot / Spring Security | Apache-2.0 | Backend | Notice | No |
| HAPI FHIR (Release B) | Apache-2.0 | FHIR | Notice | No |
| PostgreSQL | PostgreSQL License | Database | Notice | No |
| Flyway Community | Apache-2.0 (Redgate) | Migrations | Check edition limits (V-12) | No |
| React | MIT | UI | Notice | No |
| Tailwind CSS | MIT | UI (optional) | Notice | No |
| nginx | BSD-2-Clause | Reverse proxy | Notice | No |
| Testcontainers | MIT | Tests | — | No |
| Playwright | Apache-2.0 | E2E | — | No |
| Docker Engine (in WSL) | Apache-2.0 | Runtime | Docker Desktop is **not** used (D-012) | No |
| dicom3tools (dciodvfy) | BSD-style (to confirm) | Dev validation | — | No |

ImageFlow's own license is to be decided by the owner in Phase 2 (Q-09). MIT or Apache-2.0 are compatible with using GPL/AGPL Orthanc as a separate unmodified service.
