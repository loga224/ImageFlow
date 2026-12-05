# ImageFlow Design System

Status: **design v0.1.** It is implemented as CSS custom properties in `prototype/styles.css` today. In Phase 9 it becomes Tailwind theme tokens plus `frontend/src/ui/*` components. Accessibility target: WCAG 2.2 AA. **Compliance is not claimed.** The contrast values below are calculated, not audited.

## 1. Principles
1. **Calm, precise and dense where needed.** The look is a modern clinical-technology product, not a hospital form or a template dashboard.
2. **One accent colour.** Colour carries meaning (status), not decoration.
3. **Status is never shown by colour alone.** It always uses an icon or a dot plus a text label.
4. **Mono type for machine identifiers** (UIDs, accession and patient IDs), so they read as data.
5. **The light application UI and the dark viewing environment are separate.** Dark is reserved for images.

## 2. Colour tokens
| Token | Hex | Use |
|---|---|---|
| `--n-0` | #FFFFFF | Surfaces |
| `--n-25` | #FAFBFC | App background |
| `--n-50` | #F4F6F8 | Subtle fills, table header |
| `--n-100` | #E9EDF1 | Hover fill, dividers (strong) |
| `--n-200` | #DCE2E8 | Borders |
| `--n-300` | #C2CBD4 | Disabled borders |
| `--n-500` | #687482 | Secondary text (4.8:1 on white) |
| `--n-700` | #36404B | Body text |
| `--n-900` | #131A21 | Headings, primary text |
| `--accent-50` | #EDF8F7 | Selected row, focus background |
| `--accent-100` | #D3EFEC | Accent subtle fill |
| `--accent-500` | #14958C | Focus ring, icons |
| `--accent-600` | #0D7C75 | Primary button, links (5.0:1 on white) |
| `--accent-700` | #0A635D | Primary hover |
| `--focus` | #14958C, 2 px ring + 2 px offset | All focusable elements |

**Semantic status colours** (foreground on tint; all foregrounds ≥ 4.5:1 on their tint, by calculation):

| Status family | Foreground | Tint | Used for |
|---|---|---|---|
| success | #18794E | #E7F5EE | COMPLETE, AVAILABLE, MATCHED, FINAL, UP |
| info | #1F5FBF | #EAF1FC | RECEIVING, IN_PROGRESS, SCHEDULED |
| warning | #8A5A00 | #FFF4D6 | AWAITING_VERIFICATION, DRAFT, DEGRADED |
| attention | #A4430A | #FDEEE4 | UNMATCHED |
| danger | #B42318 | #FDECEA | CONFLICT, INCOMPLETE, failed transmission, DOWN, MISSING_IN_PACS |
| neutral | #4B5563 | #EEF1F4 | CANCELLED, REJECTED, unknown |

**Viewer environment** (OHIF and dark preview panels): `--v-bg` #0B0F14, `--v-surface` #121820, `--v-border` #232C37, `--v-text` #E6EAF0, `--v-muted` #93A0AE.

Application-wide dark mode is **optional and deferred**. The tokens are named so a dark theme could be added later.

## 3. Typography
- **UI font:** Inter, self-hosted through `@fontsource-variable/inter` (OFL) in production. The prototype uses the system stack with Inter if installed.
- **Mono font:** `ui-monospace, "JetBrains Mono", "Cascadia Mono", Consolas, monospace`.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `display` | 28/36 | 600 | Page titles on dashboard and login only |
| `h1` | 22/30 | 600 | Page titles |
| `h2` | 17/24 | 600 | Section titles |
| `h3` | 15/22 | 600 | Card titles |
| `body` | 14/21 (desktop) · 15/22 (≤ 767 px) | 400 | Default |
| `body-strong` | as body | 500 | Table primary cells |
| `small` | 13/18 | 400 | Secondary text |
| `caption` | 12/16 | 500, +0.02 em | Labels, badges. **12 px is the minimum anywhere.** |
| `mono` | 13/18 | 400 | Identifiers |

Inputs use 16 px font on touch and phone breakpoints, which prevents iOS zoom on focus. Numbers use `font-variant-numeric: tabular-nums`.

## 4. Space, radius, elevation, motion
- **Spacing scale (4 px base):** 2, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.
  - Card padding: 16 (mobile) and 20 (desktop).
  - Page gutter: 16 / 24 / 32.
- **Radius:** 6 (controls), 8 (cards, inputs), 12 (dialogs, sheets), 999 (badges and pills).
- **Elevation:**
  - `--shadow-1`: `0 1px 2px rgba(16,24,40,.06)` for cards
  - `--shadow-2`: `0 4px 12px rgba(16,24,40,.08)` for popovers
  - `--shadow-3`: `0 12px 32px rgba(16,24,40,.14)` for dialogs
  - Borders do most of the separation work; shadows are subtle.
- **Motion:** 120 ms for hover and press, 180 ms for drawers and sheets (`cubic-bezier(.2,.8,.2,1)`). Skeleton shimmer is 1.2 s. **All motion is disabled under `prefers-reduced-motion`.**

## 5. Iconography
- Lucide (ISC) in production, at 16 px in tables and buttons, 18 px in navigation and 20 px in empty states. Stroke 1.75.
- The prototype uses simple hand-drawn inline SVG in the same style (not copied assets).
- Icons are always paired with a text label, or carry an `aria-label` plus a tooltip when icon-only.

## 6. Components
| Component | Specification |
|---|---|
| **Button** | Variants: primary (accent fill), secondary (white, border), ghost, danger (red fill, only for destructive confirmations). Sizes: sm 32 px, md 36 px, lg 44 px. **Touch: minimum 44 px.** States: hover, active, focus-visible ring, disabled (40% opacity plus `aria-disabled`), loading (spinner, label kept, width locked). |
| **Icon button** | 36×36 desktop and 44×44 touch, with tooltip and `aria-label` |
| **Input / textarea** | 36 px desktop and 44 px touch. Label above (never placeholder-only), helper text below, error text in red with an icon, plus `aria-invalid` and `aria-describedby`. Required fields are marked "Required" in text, not with an asterisk only. |
| **Select** | Native `<select>` for simple lists (best on mobile). Radix Select or Combobox for searchable lists such as patients. |
| **Search** | Leading icon, clear button, 250 ms debounce, `/` keyboard shortcut on desktop, results count announced through `aria-live=polite`. |
| **Table** | 44 px rows (compact 36 px as an option), sticky header, left-aligned text, right-aligned numbers, mono identifiers, row hover, the whole row clickable plus an explicit link in the primary cell for keyboard users, sortable headers with `aria-sort`, server-side pagination. **Below 768 px it becomes a card list** (see RESPONSIVE_DESIGN_PLAN). |
| **Card** | White, 1 px `--n-200` border, radius 8, `--shadow-1`, title row with an optional action. No oversized hero cards. |
| **Metric tile** | Label (caption), value (24/600, tabular), context line ("3 need action"), whole tile is a link to the filtered list. **It shows `—` with a "no data source yet" tooltip if the API is unavailable, never a made-up number.** |
| **Status badge** | Pill: 6 px dot (or 12 px icon for danger and warning) plus label, family colours from §2. A fixed dictionary maps each state to a label and family (UI_UX_DESIGN §5). |
| **Navigation** | Sidebar 248 px expanded, 64 px rail collapsed. Items 36 px (44 px touch). The active item has an accent bar and accent-50 fill. Grouped sections: Workspace / Imaging / Administration. |
| **Top bar** | 56 px: breadcrumb or title, global search (desktop), user menu. On mobile: menu button, title, primary action. |
| **Dialog** | Desktop: centred, max-width 560, radius 12, focus trapped, Esc closes (except destructive confirms in progress), returns focus. **Below 768 px it becomes a bottom sheet** that is full height for forms. |
| **Toast** | Bottom-right on desktop, bottom-centre above the tab bar on mobile. Auto-dismisses after 5 s (success); errors persist until dismissed. `role=status` or `role=alert`. |
| **Inline alert / banner** | Used for persistent conditions (PACS degraded, study in conflict). Contains icon, title and action. |
| **Skeleton** | Matches the final layout (rows and tiles). Shown after 150 ms to avoid flicker. |
| **Empty state** | Icon, one-line title, one-line explanation, and a primary action where it makes sense ("Register patient"). No illustrations. |
| **Error state** | What happened, what the user can do, a retry button, and the correlation ID in small mono text for support. |
| **Tooltip** | Radix Tooltip. Opens on hover and focus, never holds essential information, and works on touch through long-press or a visible info button. |
| **Tabs** | Underline style. Scroll horizontally on narrow widths with fade edges. |
| **Timeline** | Vertical event list for study and order history: time (mono), actor, event and reason. |

## 7. Content style
- Sentence case. Short labels: "Register patient", not "Click here to register a new patient".
- Patient display format: `KUMAR, Ravi`, then `NH10025 · IMAGEFLOW-DEMO` in mono below it.
- Dates: `2 Dec 2026, 14:05` (locale-aware via `Intl`). Relative times ("4 min ago") carry the absolute value in a tooltip.
- **Non-clinical labelling:**
  - a persistent thin banner: "Fictional data · Non-clinical demonstration"
  - the report disclaimer
  - viewer notice
