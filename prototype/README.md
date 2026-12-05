# ImageFlow — Design Prototype (Phase 2)

> **PROTOTYPE · MOCK DATA · NON-CLINICAL.**
> - This is a standalone HTML, CSS and JavaScript design prototype for reviewing the ImageFlow UI/UX.
> - It is **not** connected to any backend, database, PACS, DICOM network or OHIF. Nothing is sent anywhere.
> - All people and identifiers are fictional, and every number shown is sample data.
> - The "viewer" is a canvas drawing of a synthetic phantom, not DICOM and not OHIF.

This prototype is throwaway design material. The production frontend (`/frontend`, Phase 9) will be built in React + TypeScript + Tailwind and will not import anything from this folder.

## Open it
Double-click `index.html`, or open `file:///D:/Image%20Flow/prototype/index.html` in Chrome or Edge. No server, build step or dependencies are needed.

Useful URL options:

| Option | Effect |
|---|---|
| `?role=ADMIN` · `TECHNICIAN` · `RADIOLOGIST` · `REFERRING_DOCTOR` | Pick the role. You can also switch it in the dark banner. |
| `?state=loading` · `empty` · `error` | Preview the state designs. Also available as "State" in the banner. |
| `#/home`, `#/worklist`, `#/patients`, `#/patient/p1`, `#/orders`, `#/study/s1`, `#/reconciliation/s4`, `#/report/s1`, `#/viewer/s1`, `#/users`, `#/audit`, `#/system`, `#/settings`, `#/login` | Jump to a screen |
| `?audit=1` | Runs the built-in responsive self-check and prints JSON. This is used by automated checks. |

Example: `index.html?role=ADMIN#/reconciliation/s4`.

## Suggested review path
1. **Radiologist:** Home → Worklist → Report (`ACC-5001`). Try *Finalize* with an empty impression to see validation, then fill it in and finalize to reach the read-only view. Then View images (placeholder).
2. **Administrator:** Home → Reconciliation.
   - "Missing issuer" (`ACC-5008`): the exact-ID candidate is preselected. Choose the order, type a reason, then Link.
   - "Demographic conflict": the order is blocked because it is already linked, so the only option is Reject.
3. **Technician:** Orders (technician worklist, job-file download) → Studies → a receiving study (`ACC-5004`). Notice the Expected / Transmitted / Received counters.
4. **Referring doctor:** My orders → the final report for `ACC-5002`. Try `#/study/s1` as this role; it is visible because the order is theirs.
5. Resize the window or use DevTools device mode, from 320 px to 2560 px.

## Files
| File | Purpose |
|---|---|
| `index.html` | Entry point |
| `styles.css` | Design tokens and components (see docs/design/DESIGN_SYSTEM.md) |
| `icons.js` | Simple line icons drawn for the prototype (production uses lucide-react) |
| `mock-data.js` | Fictional mock data |
| `app.js` | Hash router, screens, interactions and the responsive self-check |

## Known prototype limitations
- Both table and card markup are rendered and swapped with CSS. Production will render only one.
- Pagination, global search and most "design only" buttons are not functional.
- Inter is used only if it is installed locally; otherwise the system UI font is used (Segoe UI on Windows).
- Accessibility features are implemented as designed (labels, focus, live regions, keyboard), but **no accessibility audit has been performed.**
