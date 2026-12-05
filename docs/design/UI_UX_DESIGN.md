# UI/UX Design

Status: **design.** An interactive prototype with mock data is in [`/prototype`](../../prototype/README.md). The visual language is in [DESIGN_SYSTEM](DESIGN_SYSTEM.md), and breakpoint behaviour is in [RESPONSIVE_DESIGN_PLAN](RESPONSIVE_DESIGN_PLAN.md).

## 1. Design direction
- **Reference qualities (inspiration only, nothing copied):**
  - Linear: speed, restraint, keyboard-first, quiet chrome.
  - Figma: clear panels and inspector patterns.
  - OHIF: dark imaging canvas.
  - Curated galleries (godly.website): confident typography and whitespace.
- **ImageFlow's identity:**
  - a light, quiet workspace with one teal accent
  - mono identifiers
  - status pills that carry the workflow
  - a dark, focused imaging environment
- **What makes it look like a product rather than a template:**
  - real workflow states, not vanity charts
  - consistent row anatomy
  - inspector-style detail panels
  - honest empty and error states
  - role-aware home screens

## 2. Screen inventory (18 requested screens → 13 build units)
"Build" follows Release A-minimal (D-025). "B" means the screen is designed now and built later.

| # | Screen | Build unit | Users | Build |
|---|---|---|---|---|
| 1 | Login | U1 Login (+ forced password change step) | all | A |
| 2 | Main dashboard | U2 Home (role-aware) | all | A |
| 3 | Patient directory | U3 Patients | Admin, Tech, Rad, RefDoc (own patients) | A |
| 4 | Patient registration | U3 (sheet on the directory) | Admin, Tech | A |
| 5 | Patient profile and imaging history | U4 Patient profile | as U3 | A |
| 6 | Imaging order list | U5 Orders (incl. technician worklist view) | Admin, Tech, RefDoc (own) | A |
| 7 | Create imaging order | U5 (sheet) | RefDoc, Admin | A |
| 8 | Radiology worklist | U6 Worklist | Rad (Tech: technician view) | A |
| 9 | Study details | U7 Study | per role matrix | A |
| 10 | OHIF viewer | U8 Viewer (OHIF; ImageFlow only launches it) | Rad, RefDoc, Tech (QA) | A |
| 11 | Reconciliation queue | U9 Reconciliation | Admin, Tech (read) | A |
| 12 | Reconciliation details | U7 in reconciliation mode (+ link/reject panel) | Admin | A |
| 13 | Report editor | U10 Report (state-dependent) | Rad | A |
| 14 | Finalized report view | U10 (FINAL state; read view) | Rad, RefDoc | A |
| 15 | User management | U11 Users | Admin | A (simple table and sheet) |
| 16 | Audit log viewer | U12 Audit | Admin | **B** (the API exists in A) |
| 17 | System health and integration status | U13 System (in A: a status strip on the dashboard) | Admin, Tech | Strip **A**, full page **B** |
| 18 | Application settings | U13 Settings: Account (profile, password) in A; system settings (read-only config view) in B | all / Admin | Account **A**, system **B** |

## 3. Dashboard (role-aware home)
Every tile has a purpose (a decision or action it supports) and a named data source. Every tile links to the filtered list. The data comes from `GET /api/v1/dashboard/summary`, `/activity` and `/system/status`. **In the prototype every number is mock data and is labelled as such.**

| Tile / panel | Admin | Tech | Rad | RefDoc | Purpose | Data source |
|---|---|---|---|---|---|---|
| Needs reconciliation | ● | ● | | | Unmatched or conflicting studies block the workflow | `study` where `identity_state in (UNMATCHED, CONFLICT)` |
| Awaiting verification | ● | ● | | | Studies without manifest proof | `completeness_state = AWAITING_VERIFICATION` |
| Incomplete / failed transmissions (7 d) | ● | ● | | | Retransmission needed | `completeness_state = INCOMPLETE` + `transmission` |
| Receiving now | | ● | | | Live progress | `completeness_state = RECEIVING` |
| Scheduled orders (my modality) | | ● | | | What to "scan" next | `imaging_order.status = SCHEDULED` |
| Ready to report | | | ● | | Primary radiologist queue | `study.available AND no FINAL report` |
| My drafts | | | ● | | Unfinished work | `report.status = DRAFT AND author = me` |
| Finalized today (mine) | | | ● | | Progress | `report.finalized_at` |
| My orders: scheduled / images available / reported | | | | ● | Results tracking | `imaging_order` where `requesting_user = me` |
| Registered patients | ● | | | | Context only (a small figure, not a hero) | `count(patient)` |
| Finalized reports (7 d) | ● | | | | Throughput | `report.finalized_at` |
| System status strip (PACS reachable, ingestion lag, last poll, storage) | ● | ● (summary) | | | Trust in the data before a demo | `/system/status` |
| Recent activity | ● (audit) | ● (studies and transmissions) | ● (my reports) | ● (my orders) | Orientation | audit (admin) / domain timestamps (others) |

**No charts in the MVP.** A trend chart could be added only if it supports a decision.

## 4. Screen specifications
Abbreviations: D = desktop (≥ 1280), T = tablet (768–1279), M = mobile (< 768). Loading means skeletons matching the layout. Errors use the standard error state with retry and a correlation ID.

### U1 Login
- **Purpose:** authenticate; forced password change on first login.
- **Components:** product mark, a short non-clinical notice, username and password fields, show-password toggle, submit, error alert. No "remember me" and no self-registration.
- **Actions:** sign in; change password (step 2).
- **Data:** `/auth/csrf`, `/auth/login`, `/auth/me`.
- **States:**
  - loading: the button shows a spinner
  - errors: generic "Username or password is incorrect", "Account temporarily locked (try again in 15 min)", "Service unavailable"
- **Layouts:**
  - D: two-panel layout, form on the left (420 px) and a quiet product panel on the right (the workflow line "Modality → PACS → Worklist → Report" in muted graphics, no fake data)
  - T: single centred card
  - M: full-width form with 16 px gutters

### U2 Home (dashboard)
- **Components:** greeting plus date, role tiles (§3), a "Work queue" preview table (5 rows, role-specific), recent activity, status strip (Admin and Tech).
- **Empty state:** "No studies yet. Send a study from the simulator to see it here." (Tech), shown with the CLI command.
- **Error state:** tiles show `—` and an inline "Couldn't load summary · Retry".
- **Layouts:**
  - D: 4-column tile grid, then a 2:1 row (work queue | activity)
  - T: 2-column tiles, stacked panels
  - M: a 2-column compact tile grid (label and value), then the queue as cards, then activity collapsed

### U3 Patients (directory + registration)
- **Components:** search (name prefix or exact identifier), table (Patient, Identifier · issuer, DOB/age, Sex, Orders, Last study), "Register patient" button, and a registration sheet.
- **Registration form fields:** Identifier, Issuer (prefilled `IMAGEFLOW-DEMO`, editable for test scenarios), Family name, Given name, Birth date, Sex.
- **Validation:** inline errors as in API_DESIGN §4. A duplicate identifier shows "NH10025 is already registered → Open patient".
- **Empty states:** "No patients registered" plus a Register action. "No match for 'xyz'" plus a "Clear search" option.
- **Layouts:**
  - D: table, with the sheet as a right-side drawer (480 px)
  - T: table with the DOB and Orders columns hidden
  - M: cards (name, ID line, chips for orders and last study); the sheet is full-screen

### U4 Patient profile
- **Components:**
  - header (name, ID · issuer, DOB/age, sex, a "Fictional" tag)
  - tabs: Overview | Orders | Studies | History
  - Overview: summary cards (open orders, studies, last report)
  - Studies: a list with identity and completeness badges and View / Report actions
  - Edit demographics (Admin): a sheet with a mandatory reason
- **Layouts:**
  - D: header plus tabs over a two-column overview
  - T: single column
  - M: compact header, then tabs as a horizontally scrollable segmented control

### U5 Orders (+ technician worklist view + create order)
- **Components:**
  - filter chips (status, modality, "Mine")
  - table (Order, Accession, Patient, Exam, Requester, Status, Created)
  - "New order" sheet: patient combobox (search), exam select (modality derived and displayed), requester (Admin only), optional note
  - **Technician view** (toggle or role default): SCHEDULED and IN_PROGRESS orders by modality, with a "Download job file" action and a copyable CLI snippet
- **Empty state:** "No scheduled CT orders."
- **Layouts:** M uses cards with a primary action; the sheet is full-screen.

### U6 Radiology worklist
- **Components:**
  - saved views: Ready to report · My drafts · Reported (7 d) · All available
  - columns: Priority marker (none in the MVP), Patient, Accession, Exam, Modality, Study date, Images (received/expected), Report status, Actions (View, Report)
  - keyboard shortcuts on desktop: `j`/`k` move, `Enter` opens, `v` view, `r` report
- **Layouts:**
  - D: full table plus an optional right preview inspector (≥ 1440)
  - T: table with fewer columns
  - M: cards with two buttons (View, Report)

### U7 Study details (normal mode and reconciliation mode)
- **Components:**
  - header: description, accession, patient link or "Not linked", identity and completeness badges, flags, primary actions (View images, Open report)
  - **completeness panel:** Expected / Transmitted / Received counters per series, a progress bar, and a plain explanation of the state, for example "Received 63 of 64 expected — waiting 10 min before marking incomplete"
  - **identity panel:** DICOM values as received vs the registered record, field by field, with mismatches highlighted (icon plus text, not colour only)
  - series list (number, modality, description, received count)
  - timeline (detected, matched, completeness changes, viewed, reported)
  - transmissions (job, AETs, outcome summary)
- **Reconciliation mode (Admin):**
  - a right panel "Resolve" with steps:
    1. Choose patient (exact-ID candidates first, then search)
    2. Choose order (filtered to that patient, modality-checked)
    3. Reason (min 10 chars)
    4. Confirm
  - or "Reject study" with a reason
  - server validation errors are shown inline
  - collision studies offer Reject only, with an explanation
- **States:** while RECEIVING, the page auto-refreshes every 5 s and shows "live" text. MISSING_IN_PACS shows a danger banner.
- **Layouts:**
  - D: 2/3 main plus a 1/3 inspector (identity, completeness)
  - T: stacked, with the inspector below
  - M: header, then tabs: Summary · Identity · Series · Timeline. Sticky bottom bar with the primary action.

### U8 Viewer (OHIF)
- Launched from U6, U7 or U4, then opened at `/viewer/…`. ImageFlow does not re-implement viewing.
- **Viewer limitations (stated in the UI and the README):**
  - optimized for desktop and tablet
  - on phones only basic stack scrolling, window/level and zoom are expected to be usable; advanced tools, multi-viewport layouts and measurements may not be practical
  - landscape is recommended
  - non-diagnostic, fictional data
- **Before opening on a phone width, ImageFlow shows a notice:** "The viewer works best on a larger screen. Continue?"
- **Errors:**
  - 404 shows "You don't have access to this study, or it doesn't exist."
  - 502 shows "PACS unavailable."

### U9 Reconciliation queue
- **Components:** reason filter chips with counts (Missing issuer, Unknown patient, Accession mismatch, Demographic conflict, Modality mismatch, UID collision…), and a table (Detected, Reason badge, DICOM Patient ID · issuer, Accession, Name as received, Modality, Instances, Candidate).
- **Row action:** "Review" opens U7 in reconciliation mode.
- **Empty state (positive):** "Queue is clear — all received studies are linked."
- **Layouts:** M uses cards with the reason badge first.

### U10 Report (editor and final view)
- **Editor (DRAFT, author):**
  - left context column: patient, exam, accession, a link to "Open images", prior studies (Release B)
  - main: Findings and Impression textareas with a character count
  - autosave every 10 s and on blur, with an "All changes saved · 14:05" indicator and a 412 conflict banner
  - **Finalize** button: a confirmation dialog listing what becomes immutable
- **Final view:**
  - document layout (A4-like width ~760 px)
  - status FINAL, finalized by and at
  - disclaimer block "Demonstration report — not a clinical diagnosis"
  - print stylesheet (optional)
- **Layouts:**
  - D: 320 px context column plus editor
  - T: context as a collapsible top panel
  - M: single column; context collapsed into a summary chip; sticky Save/Finalize bar

### U11 Users (Admin)
- **Components:** table (Name, Username, Role, Status, Last login), "Add user" sheet (temporary password), row menu (Change role, Disable or Enable, Reset password). Guard: "You can't disable your own account."

### U12 Audit log (Release B UI)
- **Components:** time range (required, max 31 days), filters (actor, action, object), dense table (time, actor, role, action, object, outcome, reason), and a detail drawer with JSON details. No edit actions exist.

### U13 System and Settings
- **Release A:**
  - the dashboard status strip shows Orthanc reachable, ingestion lag, last poll and storage used against the cap
  - **Account settings:** display name, change password, session info
- **Release B:**
  - a full system page with components, open ingestion errors (with retry) and recent sweeps
  - a read-only configuration view (AE titles, grace period, poll interval)

## 5. Status label dictionary
| State | Label | Family |
|---|---|---|
| RECEIVING | Receiving | info |
| AWAITING_VERIFICATION | Awaiting verification | warning |
| COMPLETE | Complete | success |
| INCOMPLETE | Incomplete | danger |
| MISSING_IN_PACS | Missing in PACS | danger |
| PENDING | Matching… | neutral |
| MATCHED | Linked | success |
| UNMATCHED | Unmatched | attention |
| CONFLICT | Conflict | danger |
| REJECTED | Rejected | neutral |
| AVAILABLE (derived) | Available | success |
| Order SCHEDULED / IN_PROGRESS / IMAGES_AVAILABLE / REPORTED / CANCELLED | Scheduled / In progress / Images available / Reported / Cancelled | info / info / success / success / neutral |
| Report DRAFT / FINAL | Draft / Final | warning / success |

## 6. Wireframes (desktop and mobile, key screens)
```
DESKTOP ≥1280 — Study details (reconciliation mode)
┌────────┬──────────────────────────────────────────────────────────────────────┐
│ ▣ Image│ Reconciliation / CT Chest · ACC-5001                     [Reject] [?]│
│  Flow  ├──────────────────────────────────────────────┬───────────────────────┤
│ Home   │ CT Chest   ⚠ Unmatched · Missing issuer       │ RESOLVE               │
│ Patient│ ● Complete  64 / 64 received                  │ 1 Patient  [NH10025 ▾]│
│ Orders │ ┌ Identity: DICOM vs registered ────────────┐ │   ✓ exact ID match    │
│ Workl. │ │ Patient ID  NH10025        NH10025      ✓ │ │ 2 Order   [ORD-5001 ▾]│
│ Recon ●│ │ Issuer      (missing)      IMAGEFLOW-DEMO ✕│ │   ✓ CT = CT           │
│ ─────  │ │ Accession   ACC-5001       ACC-5001     ✓ │ │ 3 Reason  [_________] │
│ Users  │ │ Name        KUMAR^RAVI     KUMAR, Ravi  ✓ │ │ [ Link study ]        │
│        │ └───────────────────────────────────────────┘ │ Audited · reversible  │
│        │ Series (1)  ·  Timeline  ·  Transmissions      │ only before final rpt │
└────────┴──────────────────────────────────────────────┴───────────────────────┘

MOBILE 375 — Radiology worklist
┌───────────────────────────┐
│ ☰  Worklist          🔍   │
│ [Ready 3][Drafts 1][All]  │
│ ┌───────────────────────┐ │
│ │ KUMAR, Ravi    ● Avail│ │
│ │ CT Chest · ACC-5001   │ │
│ │ NH10025  64/64 images │ │
│ │ [ View ]   [ Report ] │ │
│ └───────────────────────┘ │
│ ...                       │
├───────────────────────────┤
│ Home Worklist Patients ⋯  │
└───────────────────────────┘
```
The other screens are shown directly in the interactive prototype.

## 7. Accessibility (target WCAG 2.2 AA; not verified)
- Skip link. Landmarks (`header`, `nav`, `main`). One `h1` per page.
- Visible focus on everything. Logical tab order. Dialogs trap focus and restore it on close.
- Colour contrast as calculated in DESIGN_SYSTEM. Status always has text.
- Target size ≥ 24 px (2.5.8), and 44 px on touch layouts.
- Reflow at 320 CSS px and at 200% zoom (1.4.10, 1.4.4).
- Forms: programmatic labels, errors linked with `aria-describedby`, an error summary at the top on submit.
- `prefers-reduced-motion` respected.
- Live regions for async status ("Study received 12 of 64").
- **Verification plan:**
  - Phase 9: automated axe-core checks in Playwright
  - manual keyboard pass
  - screen-reader smoke test with NVDA (free)

None has been performed yet.
