# Third-party software and notices

ImageFlow's own source code is MIT-licensed ([LICENSE](LICENSE)). The MIT licence does **not** apply to the third-party
software below, which keeps its own licence. Nothing in this table is a legal opinion; check each project's licence text.

## Not included in this repository (downloaded by the user)

| Component | Version used | Licence | How ImageFlow uses it |
|---|---|---|---|
| [Orthanc](https://www.orthanc-server.com/) | 1.13.1 (Windows installer 26.11.1) | GPL-3.0 | Separate process; ImageFlow talks to it over DICOM and HTTP. Not redistributed. |
| Orthanc DICOMweb plugin | 1.24 | AGPL-3.0 | Loaded by Orthanc. Not redistributed. |
| Orthanc OHIF plugin (bundles the [OHIF Viewer](https://ohif.org/) v3, MIT) | 1.8 | AGPL-3.0 (plugin), MIT (OHIF) | Viewer assets are served by the user's Orthanc and passed through ImageFlow's authenticated gateway, with ImageFlow's own configuration and a small CSS/notice injection. Not redistributed. |
| [PostgreSQL](https://www.postgresql.org/) | 16.16 | PostgreSQL Licence | Separate process. Binaries are fetched by `scripts/setup-postgres.ps1` from the `io.zonky.test.postgres` Maven Central artifact (Apache-2.0 packaging). |
| [innoextract](https://constexpr.org/innoextract/) | 1.9 | zlib | Optional, used to extract the Orthanc installer without running it. |
| [Apache Maven](https://maven.apache.org/) | 3.9.16 | Apache-2.0 | Build tool. |

## Build and runtime dependencies (resolved by Maven, npm, pip)

| Area | Main components | Licences |
|---|---|---|
| Backend | Spring Boot / Spring Framework / Spring Security, Flyway Community, PostgreSQL JDBC, Jackson, HAPI FHIR structures (R4) and validator (tests), embedded-postgres (tests) | Apache-2.0; PostgreSQL JDBC: BSD-2-Clause |
| Simulator | pydicom, pynetdicom, pytest | MIT (pydicom also includes other permissive notices) |
| Frontend | React, React DOM, React Router, lucide-react, Vite, Tailwind CSS, TypeScript, Vitest, Testing Library, jsdom | MIT; lucide-react: ISC; TypeScript: Apache-2.0 |

The exact versions are pinned in `backend/pom.xml`, `frontend/package.json` / `package-lock.json` and `simulator/pyproject.toml`.

## Trademarks

HL7®, FHIR® and the FHIR flame design are registered trademarks of Health Level Seven International. DICOM® is the registered
trademark of the National Electrical Manufacturers Association. Orthanc and OHIF are the names of their respective projects.
Using these names describes interoperability only and implies no endorsement.

## Data

All patients, orders, reports and images in ImageFlow are fictional or synthetic. The synthetic DICOM phantoms are generated
locally by the simulator (`python -m imageflow_sim generate`) and are not distributed.
