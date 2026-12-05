# Responsive Design Plan

Status: **plan.** The prototype implements it. Checks actually performed are listed in [PHASE_2_FINAL_REPORT](../management/PHASE_2_FINAL_REPORT.md) §9. Production responsive testing (Playwright, Phase 9–10) has **not** been performed.

## 1. Breakpoints (mobile-first, CSS min-width)
| Name | Range | Representative test widths | Navigation | Lists | Detail pages | Dialogs |
|---|---|---|---|---|---|---|
| `xs` | 320–479 | 320, 360, 375, 390, 414 | Top bar + bottom tab bar (4 items + More → drawer) | Cards | Single column, tabs, sticky action bar | Full-screen sheet |
| `sm` | 480–767 | (landscape phones) | as xs | Cards (2-line denser) | as xs | Bottom sheet (90% height) |
| `md` | 768–1023 | 768, 820 | Collapsed rail (64 px), expand as overlay | Table with priority columns, horizontal scroll inside the table container only | Stacked inspector | Centred dialog (max 560) |
| `lg` | 1024–1279 | 1024 | Rail by default; user can pin expanded (persisted) | Full table | 2 columns where space allows | Dialog |
| `xl` | 1280–1919 | 1280, 1366, 1440 | Expanded sidebar (248 px), collapsible | Full table; preview inspector ≥ 1440 | 2/3 + 1/3 inspector | Dialog / side sheet (480) |
| `2xl` | ≥ 1920 | 1920, 2560 | Expanded sidebar | Table capped at 1680 px content width; extra space becomes margin | Content max 1680 px, centred | as xl |

**Ultrawide (≥ 2560):** page content stays capped (1680 px), so line lengths and tables remain readable. The viewer, which runs in OHIF, uses the full width.

## 2. Rules
1. **No horizontal page scroll at any width.** Only table containers (marked `data-scroll-x`) may scroll horizontally, and they show an edge fade.
2. **Layout:** CSS grid and flex with `minmax(0, 1fr)`, so no fixed widths cause overflow. Long identifiers (UIDs) use `overflow-wrap: anywhere` and truncate with a copy button in tables.
3. **Tables:**
   - At md and above, columns carry a priority (`p1` always shown, `p2` hidden below lg, `p3` hidden below xl).
   - Below md, each row renders as a card. The **same data and actions** are kept; nothing becomes unreachable.
4. **Touch:** under `(pointer: coarse)` the minimum control size is 44 px and hover-only affordances become visible. No information is available on hover only.
5. **Type:** body is 15 px and inputs 16 px below md. There is no text below 12 px anywhere.
6. **Orientation:**
   - Portrait and landscape both work.
   - Landscape phones (`sm`, short height under 500 px) hide the bottom tab bar into the drawer to save height, and sticky bars reduce to 48 px.
7. **Zoom:** at 200% browser zoom on a 1280 px window (640 CSS px) the `sm` layout applies, so content reflows instead of scrolling (WCAG 1.4.10).
8. **Sheets and dialogs** never exceed the viewport. Their content scrolls internally. They use `dvh` units with a `vh` fallback for mobile browser chrome.
9. **Safe areas:** `env(safe-area-inset-*)` padding on the bottom tab bar and sticky bars (iPhone).
10. **Performance on small devices:**
    - lazy routes
    - paginated lists (25)
    - no large images in the app shell
    - skeletons instead of spinners for content areas

## 3. Per-screen notes
| Screen | xs/sm | md/lg | xl+ |
|---|---|---|---|
| Home | 2-column tiles, queue as cards, activity collapsed | 2-column tiles, stacked panels | 4 tiles, queue and activity side by side |
| Patients / Orders / Worklist / Queue / Users | Cards; filters in a "Filters" sheet; search full-width | Table with priority columns; filter chips scroll horizontally | Full table, optional inspector |
| Patient profile | Compact header, segmented tabs | Single column | Two-column overview |
| Study details | Tabs (Summary · Identity · Series · Timeline), sticky primary action | Stacked panels | Main + inspector |
| Report editor | Context collapsed, sticky Save/Finalize | Collapsible context on top | Context column + editor |
| Viewer (OHIF) | Notice before opening; basic interactions only (OHIF-dependent, unverified) | Supported target | Supported target |

## 4. Test matrix (to execute in Phase 9–10; none executed yet)
- **Widths:** 320, 360, 375, 390, 414, 768, 820, 1024, 1280, 1366, 1440, 1920, 2560, each at height 800 (landscape spot checks: 667×375, 844×390, 1024×768).
- **Automated checks (Playwright, Chromium):**
  1. `scrollWidth <= clientWidth` on `<html>` (no page-level horizontal scroll)
  2. no element's bounding box extends beyond the viewport unless it is inside a `[data-scroll-x]` container
  3. primary actions are visible and clickable
  4. axe-core violations = 0 (serious or critical)
  5. screenshot diffing (optional)
- **Manual:**
  - keyboard-only pass per screen at 1280
  - 200% zoom pass
  - a real phone check if available, recorded as such
  - an emulator check is **not** a real-device result
- **WebKit (Safari):** the Playwright WebKit build would need to be installed. That requires approval, so it is deferred and recorded as untested.
