# Business Requirements Document (BRD) and Project Charter — ImageFlow

| Field | Value |
|---|---|
| Document ID | IF-BRD |
| Version | 0.1 (Phase 1 draft) |
| Date | 2026-12-02 |
| Sponsor / Owner | Project owner (junior software engineer) |
| Status | Draft — pending owner approval and independent PM review |

## 1. Executive summary
ImageFlow is a **non-clinical, independently demonstrable** medical imaging workflow built for a professional portfolio. It covers:
- a Python modality simulator that sends real DICOM over C-STORE
- Orthanc as the PACS
- OHIF for viewing, through an authorization gateway
- a Spring Boot and React application for fictional patients, orders, deterministic identity matching and reconciliation, reporting and audit

The initial proposal scored 52/100 in independent review ("Requires major revision"), mainly because of scope, hardware, schedule and integrity concerns. This revision addresses those concerns in four ways:
- It reduces v0.1.0 to an imaging-workflow MVP (Release A).
- It moves FHIR to Release B.
- It specifies identity, completeness and security rules with testable acceptance criteria.
- It replaces the timeline with effort ranges based on the owner's confirmed capacity of about 10 h/week.

## 2. Background
The owner is moving from hospital IT support into healthcare software engineering. Employers such as GE HealthCare, Philips and Siemens Healthineers value demonstrated competence in:
- DICOM networking
- PACS integration
- patient-identity integrity
- interoperability
- secure, tested software

A portfolio project is credible only if it uses real protocols, handles the hard failure cases, and is honest about its verification status.

## 3. Business problem
Many imaging portfolio projects show only a viewer pointed at a public server, or CRUD screens. They don't show:
- how studies actually reach a PACS
- what happens when identifiers are wrong or missing
- how a system detects incomplete studies or duplicates
- how image access is authorized

These are the real engineering problems of imaging IT, and they are what ImageFlow must demonstrate, within an 8 GB laptop, with no access to real equipment or data.

## 4. Objectives

| ID | Objective | Measure |
|---|---|---|
| OBJ-1 | Demonstrate a real DICOM C-STORE workflow, end to end | The scripted demo passes 5 times in a row (NFR-REL-005) |
| OBJ-2 | Demonstrate patient-identity integrity | All decision-table rows (D1–D24) pass as automated tests; zero silent mis-associations in negative tests |
| OBJ-3 | Demonstrate secure image access | All unauthorized-access tests pass (TC-SEC-03 … 06) |
| OBJ-4 | Demonstrate engineering discipline | Traceability matrix complete; phase reports with real evidence; CI green |
| OBJ-5 | Stay feasible on the available hardware and time | Measured resource use within the plan; Release A completed within the agreed effort budget |
| OBJ-6 (Release B) | Demonstrate scoped standards-based interoperability | FHIR resources pass HAPI validation |

## 5. Intended users and stakeholders

| Stakeholder | Interest | Role in project |
|---|---|---|
| Project owner | Career outcome, learning | Decision-maker, developer, human reviewer |
| ChatGPT (technical architect / lead) | Architecture quality | Advisory review of design and critical code |
| Grok (independent PM / QA) | Scope, quality, honesty | Phase gate reviews |
| Claude (engineering execution) | Documentation, implementation, verification | Produces artifacts and evidence |
| Prospective employers / interviewers | Evidence of competence | Audience for the demo and repository |
| Fictional end-user roles | Administrator, technician, radiologist, referring doctor | Personas for requirements |

## 6. Business requirements

| ID | Business requirement | Release |
|---|---|---|
| BR-001 | Demonstrate a complete imaging workflow: order → modality transmission → PACS storage → detection → viewing → report → referrer review | A |
| BR-002 | Simulate CT, MR and DX modality transmission using real DICOM networking and permitted data, without imaging hardware | A |
| BR-003 | Allow registration of fictional patients and creation of imaging orders with accession numbers | A |
| BR-004 | Automatically detect received studies and track their completeness and availability reliably | A |
| BR-005 | Associate studies to patients and orders only by deterministic rules; never associate a study with a patient silently or incorrectly | A |
| BR-006 | Provide reconciliation of unmatched or conflicting studies by authorized users, with full history | A |
| BR-007 | Provide web-based image viewing for authorized users only | A |
| BR-008 | Allow radiologists to create and finalize demonstration reports | A |
| BR-009 | Allow referring doctors to review images and final reports for their own orders | A |
| BR-010 | Enforce role-based and study-level access control on the server side | A |
| BR-011 | Record an audit trail of key access and workflow events | A |
| BR-012 | Provide basic health monitoring of system components and ingestion | A |
| BR-013 | Expose scoped, validated, read-only FHIR R4 resources for interoperability | B |
| BR-014 | Run reproducibly on the owner's 8 GB Windows machine | A |
| BR-015 | Use only synthetic or properly licensed, de-identified data; prevent any real PHI in the project | A |
| BR-016 | Present the system clearly as non-clinical, with no regulatory or production-readiness claims | A |
| BR-017 | Produce verifiable engineering evidence: automated tests, traceability, documented AI-assisted verification | A |
| BR-018 | Be demonstrable independently of any hospital system, network or equipment | A |

## 7. Value
- **For the owner:** a portfolio artifact that holds up to technical questioning in interviews, covering DICOM, HL7 FHIR, security and data integrity.
- **Learning value:** real protocol and integration failure modes.
- **No clinical or commercial value is claimed.**

## 8. Constraints, assumptions and dependencies
- **Constraints:** the 16 constraints of the project brief §4 are adopted unchanged. The ones with the most influence on the design are 8 GB RAM, no real data, no hospital systems, no paid software, non-clinical status, and personally owned hardware (confirmed by the owner, 2026-12-02).
- **Assumptions:**
  - AS-1: about 10 working hours per week (owner, 2026-12-02).
  - AS-2: the free and open-source tools remain available.
  - AS-3: synthetic DICOM is acceptable as demonstration data (Q-03).
  - AS-4: AI assistance is available throughout.
- **Dependencies:** Orthanc, OHIF, Spring Boot, PostgreSQL, pydicom and pynetdicom, Docker Engine on WSL2, GitHub (repository and CI).

## 9. Scope
In scope, out of scope, MVP boundaries and future enhancements are maintained in **[SCOPE_AND_MVP_MATRIX](SCOPE_AND_MVP_MATRIX.md)**, the single source for scope.

## 10. Success criteria (Release A)
1. All Release A "Must" requirements are verified with recorded evidence (traceability status "Verified").
2. All 16 critical negative scenarios pass (TEST_STRATEGY §4).
3. The demo profile runs within the measured memory budget with no out-of-memory events across 5 runs.
4. No P0 or P1 PM finding remains open.
5. An independent PM review of Release A is passed. That is the reviewer's decision, not this document's.

## 11. Business risks (summary; full register in [RISK_REGISTER](../management/RISK_REGISTER.md))
- Schedule overrun at 10 h/week (R-09)
- Scope creep (R-02)
- Credibility damage from overclaiming or fabricated evidence (R-07, R-21)
- Hardware insufficiency (R-01)
- Privacy incident from data mishandling (R-04)

## 12. Approval criteria for this BRD
- The owner approves the BR list and the Release A/B/C split (Q-01).
- The owner answers the essential questions in [OPEN_QUESTIONS](../management/OPEN_QUESTIONS.md).
- The independent PM reviews the Phase 1 package. That is the PM's decision, not this document's.
