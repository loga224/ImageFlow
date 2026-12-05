# Phase 2 Evidence — Prototype Checks

These checks cover the **design prototype only** (`/prototype`, mock data). They are not evidence for any production component. There is no backend, PACS or OHIF yet.

| Item | Value |
|---|---|
| Date | 2026-12-02 / 03 |
| Machine | Owner's Windows 11 PC (the project workspace) |
| Browser | Google Chrome 158.0.8127.89, headless (already installed; nothing was installed for this) |
| Runtime for the scripts | Node.js v24.19.0 (already installed). The scripts use only built-in modules, `fetch` and `WebSocket`. |
| Method | Chrome DevTools Protocol. `Emulation.setDeviceMetricsOverride` sets **exact** viewport widths. Under 1024 px, touch emulation and `pointer: coarse` are enabled. |

## 1. Responsive self-check (`responsive-audit.json`)
- **Command:** `node scripts/cdp-check.mjs "<chrome.exe>" "<temp-profile>" "D:/Image Flow/prototype" "D:/Image Flow/docs/evidence/phase2"`
- **Coverage:**
  - Widths 320, 360, 375, 390, 414, 768, 820, 1024, 1280, 1366, 1440, 1920 and 2560 at a height of 900.
  - Landscape 667×375, 844×390 and 1024×768.
  - At each size, 25 route and role combinations, including open sheets and the viewer placeholder.
- **Per route, it measures:**
  - (a) page-level horizontal overflow (`scrollWidth − clientWidth`)
  - (b) visible elements extending beyond the viewport that are not inside an intentional `[data-scroll-x]` container
  - (c) buttons, chips or badges whose content is clipped
- **Result (final run, 2026-12-03):** 0 issues across 16 sizes × 25 routes = 400 checks.
  - The reported `innerWidth` matched the target width in every case.
- **History (kept for honesty):**
  - **First attempt:** used `--window-size`. Headless Chrome clamped the window to 500 px, so phone widths were *not* really tested. That run was discarded, and the CDP method replaced it.
  - **Defects found by reviewing screenshots and fixed before the final run** (all three passed the automated metric, which shows its limits):
    - mobile-only lists and tabs appeared on desktop (a CSS specificity problem)
    - hidden validation errors were visible because `[hidden]` was overridden
    - identifiers wrapped at hyphens in tables

## 2. Screenshots (`screenshots/`)
- 33 PNGs: 14 screens at 375×812 and 1440×900, and 5 screens at 820×1180.
- Full-page captures, except the viewer and sheet, which are viewport captures.
- **Artifact of full-page capture on phones:** the fixed bottom tab bar appears mid-image at the 812 px viewport boundary. On a real device it stays pinned to the bottom.
- The screenshots were reviewed visually by the engineering assistant. This is not a human usability review.

## 3. Interaction checks (`interaction-checks.json`)
- **Command:** `node scripts/cdp-flows.mjs "<chrome.exe>" "<temp-profile>" "D:/Image Flow/prototype"`
- **Result:** 13 of 13 passed, with 0 JavaScript exceptions or console errors.
- **Flows covered:**
  - the reconciliation Link button stays disabled until the patient, order and reason are valid
  - linking works, and the study shows Linked plus the manual-link banner
  - an order that is already linked is blocked for a conflicting study
  - a technician sees the queue read-only
  - report validation and finalization end in a read-only view
  - a duplicate patient identifier is rejected and a valid registration succeeds
  - role checks: a referring doctor can't see an unrelated study or the Users page; an administrator is denied images; the radiologist worklist shows only available studies
  - the mobile drawer opens from the tab bar and closes with Escape

## Not performed
- No real-device testing (phones or tablets).
- No Safari or WebKit, and no Firefox.
- No 200% browser-zoom pass (only covered indirectly: 640 CSS px falls within the tested range).
- No screen reader, axe-core or keyboard-only audit.
- No performance measurement.
- **WCAG compliance is not claimed.**
