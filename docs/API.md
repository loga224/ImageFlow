# ImageFlow API (concise reference)

Base URL `http://127.0.0.1:8080`. Every endpoint below is implemented and covered by tests. JSON throughout; errors are
RFC 9457 `application/problem+json` (`/fhir` returns FHIR `OperationOutcome`). Objects a caller may not see return
**404**, the same as missing objects.

## Authentication

Browser-style session: `GET /api/v1/auth/csrf` → `POST /api/v1/auth/login {username,password}` → session cookie
`IFSESSION` (HttpOnly, SameSite=Strict). Every state-changing request must send the `XSRF-TOKEN` cookie value in the
`X-XSRF-TOKEN` header.

| Endpoint | Purpose | Roles |
|---|---|---|
| `GET /api/v1/auth/csrf` | issues the CSRF cookie | public |
| `POST /api/v1/auth/login` | sign in. Failures return 401 with one generic message; 429 after 20 failures from one client in 10 min; accounts lock for 15 min after 5 failures | public |
| `POST /api/v1/auth/logout` | invalidates the session | any |
| `GET /api/v1/auth/me` | current user | any |

## Application API (`/api/v1`)

| Endpoint | Purpose | Roles (A admin, T technician, R radiologist, D referring doctor) |
|---|---|---|
| `GET /patients?q=&page=&size=` · `GET /patients/{id}` | registry search and detail | A T R D (D: own patients only) |
| `POST /patients` · `PATCH /patients/{id}` | register or correct a fictional patient (`reason` required on PATCH) | A T |
| `GET /exam-types` · `GET /referring-doctors` | reference data | any · A T D |
| `GET /orders?status=&modality=&patientId=&q=` · `GET /orders/{id}` | orders | A T D (D: own) |
| `POST /orders` · `POST /orders/{id}/cancel` | create (order and accession numbers are generated) and cancel | A T D (D: only for patients already visible to them) |
| `GET /orders/{id}/simulator-job` | job file for the modality simulator | A T |
| `GET /studies?view=ready\|drafts\|reported\|available\|attention\|receiving\|awaiting\|incomplete\|reconciliation\|all&q=&patientId=` | worklists | all, filtered by role |
| `GET /studies/{id}` | detail: completeness counters, identity comparison, series, timeline | per study visibility |
| `POST /studies/{id}/viewer-launch` | audited viewer URL | users allowed to view images |
| `POST /studies/{id}/reconciliation/link {patientId,orderNumber,reason}` · `.../reject {reason}` | resolve a mismatched study | A T |
| `GET/POST /studies/{id}/report` · `PUT /reports/{id} {findings,impression,version}` · `POST /reports/{id}/finalize {version}` | reporting (optimistic versioning; final reports are immutable) | R write; D reads final |
| `GET /dashboard` · `GET /activity` | role-specific figures and activity | any |
| `GET /system/status` | PACS, ingestion and database status | A T |
| `GET /users` · `POST /users` · `PATCH /users/{id}` | accounts | A |
| `GET /audit?limit=` | append-only audit log | A |
| `POST /transmissions` · `PUT /transmissions/{jobId}/result` | simulator manifest (header `X-ImageFlow-Api-Key`) | simulator service only |

## Imaging gateway

- `GET /dicom-web/studies?StudyInstanceUID=<uid>` (exactly one value).
- `GET /dicom-web/studies/{study}[/series/{series}[/instances/{sop}]]/(metadata|rendered|thumbnail|frames/{n}|bulk/...)`.

Read-only. Every study, series and SOP UID is checked against ImageFlow's records and the caller's rights.
Writes, `PatientID` queries, repeated parameters and unknown paths are refused. `/ohif/*` serves the OHIF viewer through
the same session.

## FHIR R4 (`/fhir`, read-only, JSON)

| Endpoint | Search parameters |
|---|---|
| `GET /fhir/metadata` | CapabilityStatement (implemented scope only) |
| `GET /fhir/Patient/{id}` · `GET /fhir/Patient` | `_id`, `identifier` (`urn:imageflow:patient-id:<issuer>\|<value>`), `family`, `name` |
| `GET /fhir/ImagingStudy/{id}` · `GET /fhir/ImagingStudy` | `_id`, `patient`, `subject` (`Patient/<id>`), `identifier` (`urn:dicom:uid\|urn:oid:<uid>` or `urn:imageflow:accession\|<acc>`) |
| `GET /fhir/DiagnosticReport/{id}` · `GET /fhir/DiagnosticReport` | `_id`, `patient`, `subject`, `status` (only `final` exists) |

Paging: `_count` (1–100, default 20) and `_offset`. Bundles are `searchset` with `self`, `next` and `previous` links,
built only from validated parameters; following a link applies authorization again. Unknown or repeated parameters return
400 and non-JSON `_format` returns 406. A Postman collection is in [api/ImageFlow-FHIR.postman_collection.json](api/ImageFlow-FHIR.postman_collection.json).

Example (abridged, real output shape):

```json
{ "resourceType": "ImagingStudy", "id": "986dd9bf-5c903852-19480fab-6e7cc48e-6d6bf238", "status": "available",
  "identifier": [ { "system": "urn:dicom:uid", "value": "urn:oid:2.25.9477…" },
                  { "type": { "coding": [ { "system": "http://terminology.hl7.org/CodeSystem/v2-0203", "code": "ACSN" } ] },
                    "system": "urn:imageflow:accession", "value": "ACC-5001" } ],
  "subject": { "reference": "Patient/…", "display": "Kumar, Ravi" },
  "modality": [ { "system": "http://dicom.nema.org/resources/ontology/DCM", "code": "CT" } ],
  "numberOfSeries": 1, "numberOfInstances": 64,
  "series": [ { "uid": "2.25.1801…", "modality": { "code": "CT" }, "numberOfInstances": 64,
                "instance": [ { "uid": "2.25.…", "sopClass": { "system": "urn:ietf:rfc:3986", "code": "urn:oid:1.2.840.10008.5.1.4.1.1.2" } } ] } ] }
```
