# FHIR R4 Interoperability Scope (Release B)

| Field | Value |
|---|---|
| Work package | WP-09 |
| Release | **B.** Not part of v0.1.0 (D-001). |
| Status | Draft — proposed. The resource list needs owner approval (Q-02). |
| Requirements | FR-FHIR-001 … 009 |

> ImageFlow does **not** claim FHIR server conformance or conformance to any implementation guide. The scope is deliberately small and read-only.

## 1. Decisions
- **Read-only.** No create, update, delete, transaction or batch. Clinical data is written only through ImageFlow's own workflows.
- **Three resources:** Patient, ImagingStudy, DiagnosticReport.
- **Implementation:** a HAPI FHIR plain server (`RestfulServer` with resource providers) mapping from PostgreSQL. The HAPI JPA server is rejected: it brings a second persistence layer, a larger memory footprint and data duplication (D-018).
- **Base URL:** `/fhir/r4`. JSON only.
- **Exposure filter:** only patients that have at least one MATCHED+AVAILABLE study, only those studies, and only FINAL or AMENDED reports.

## 2. Resources

### 2.1 Patient
- **Purpose:** demographics of the fictional patient, for an external consumer.
- **Elements:**
  - `id` (ImageFlow UUID)
  - `identifier[0]`: `system` = `urn:imageflow:issuer:IMAGEFLOW-DEMO` (proposed; final URI form decided in Phase 2), `value` = `NH10025`
  - `name.family`, `name.given`
  - `gender` (M→male, F→female, O→other, U→unknown)
  - `birthDate`
  - `meta.tag`: `fictional-demo-data`
- **Search:** `identifier` (token, `system|value` and `value`). `_id`.
- **Not provided:** `name` search, `_include`, `_revinclude`, paging beyond the default page size.

### 2.2 ImagingStudy
- **Purpose:** a pointer to the DICOM study, plus its structure.
- **Elements:**
  - `id`
  - `status` = `available` (only AVAILABLE studies are exposed)
  - `subject` → Patient
  - `identifier[0]`: `system` = `urn:dicom:uid`, `value` = `urn:oid:<StudyInstanceUID>`
  - `identifier[1]`: accession, `type` = ACSN (v2-0203), `value` = `ACC-5001`
  - `started`
  - `modality[]` (DICOM DCM coding)
  - `numberOfSeries`, `numberOfInstances`
  - `series[]`: `uid`, `number`, `modality`, `numberOfInstances`, and `instance[]` (`uid`, `sopClass`)
  - `basedOn` is **omitted**, because ServiceRequest is not exposed
  - `endpoint` is omitted. Exposing a DICOMweb endpoint would require resolving FHIR client imaging access, which is deferred to Release C (SMART).
- **Search:** `patient`, `identifier` (study UID or accession).

### 2.3 DiagnosticReport
- **Purpose:** the finalized demonstration report.
- **Elements:**
  - `id`
  - `status` (final / amended)
  - `category` = RAD (v2-0074)
  - `code`: exam catalogue code. Local system in the MVP; LOINC mapping is a future enhancement.
  - `subject` → Patient
  - `imagingStudy` → ImagingStudy
  - `issued`
  - `performer` (Practitioner as a display-only reference)
  - `conclusion` = impression
  - `presentedForm`: text/plain findings+impression, including the non-clinical disclaimer
- **Search:** `patient`, `subject`.

## 3. Mapping and reference consistency
- All references are relative (`Patient/{id}`) and must resolve on the same server (FR-FHIR-005, TC-FHIR-03).
- The Study UID mapping is `urn:oid:` + the UID, exactly as stored. No transformation.
- The resource `id` is the ImageFlow UUID, and it is stable (DATA_OWNERSHIP §4).

## 4. Validation
- Automated tests run the HAPI `FhirValidator` with the base R4 structure definitions on every produced resource type (FR-FHIR-006, TC-FHIR-01/02/03).
- Negative tests use deliberately invalid resources (TC-FHIR-06). This covers the brief's "invalid FHIR resource" scenario.
- Runtime validation is **not** enabled, to save memory. The validator's memory cost is to be checked **(V-09)**.

## 5. Authorization
- Uses the service principal `fhir-client` with an API credential from secrets. Its access is read-only (FR-FHIR-008).
- Human roles have no FHIR access in Release B.
- SMART on FHIR and OAuth scopes are Release C.
- Every FHIR read is audited (FHIR_READ).

## 6. Errors and unsupported operations
- 400 for malformed parameters
- 401 for unauthenticated requests
- 403 for the wrong principal
- 404 for unknown or not-exposed resources (no existence disclosure)
- 405 for unsupported interactions

All errors return an OperationOutcome with no internal details (FR-FHIR-007, 009). The CapabilityStatement lists exactly the implemented interactions.

## 7. Known limitations
- Not a general FHIR server: no history, versioning, subscriptions, `_include` or write support.
- No Practitioner, ServiceRequest or Endpoint resources.
- No terminology server. Codes are local or fixed.
- Not validated against any implementation guide (for example US Core or ABDM). Base R4 only.
