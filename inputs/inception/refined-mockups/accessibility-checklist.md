# Accessibility Checklist — Meeting Room Booking System

> **Target**: WCAG 2.2 AA compliance
> **Scope**: Employee Portal + Admin Dashboard (React + Tailwind)
> **Testing**: Automated (axe-core), Manual (keyboard, screen reader), User Testing

---

## Perceivable

### 1.1 Non-text Content (Level A)
- [ ] **Images**: All informative images have `alt` text (icons use `aria-hidden`, labels on adjacent text)
- [ ] **Icons**: Decorative icons marked `aria-hidden="true"`; functional icons have accessible names
- [ ] **Charts/Graphs**: N/A for v1 (no analytics dashboards)
- [ ] **CAPTCHA**: N/A (no CAPTCHA in v1)

### 1.2 Time-based Media (Level A)
- [ ] **Audio/Video**: N/A (no media in v1)
- [ ] **Live Audio**: N/A

### 1.3 Adaptable (Level A)
- [ ] **Info & Relationships**: 
  - [ ] Semantic HTML: `<header>`, `<main>`, `<nav>`, `<section>`, `<article>`, `<aside>`, `<footer>`
  - [ ] Form labels: `<label for="id">` associated with inputs
  - [ ] Table headers: `<th scope="col|row">` for all data tables
  - [ ] Lists: `<ul>`, `<ol>`, `<dl>` for grouped content
  - [ ] Landmarks: `role="banner"`, `role="navigation"`, `role="main"`, `role="contentinfo"`
- [ ] **Meaningful Sequence**: Reading order matches visual order (CSS flex/grid order matches DOM)
- [ ] **Sensory Characteristics**: No instructions rely solely on shape, color, size, visual location, orientation, or sound

### 1.4 Distinguishable (Level A)
- [ ] **Use of Color**: Color not sole means of conveying information
  - [ ] Calendar cells: Green/red + text labels ("Free"/"Booked") + patterns
  - [ ] Status badges: Color + text + icon
  - [ ] Error states: Red border + error text + icon
  - [ ] Links: Underline + color difference
- [ ] **Audio Control**: N/A (no auto-play audio)
- [ ] **Contrast (Minimum)**: 4.5:1 for text, 3:1 for UI components
  - [ ] Primary buttons: Brand primary on white → verify ≥4.5:1
  - [ ] Secondary buttons: Gray on white → verify ≥4.5:1
  - [ ] Error text: Red on white → verify ≥4.5:1
  - [ ] Disabled text: Gray on white → verify ≥3:1 (non-text)
  - [ ] Focus rings: Brand primary on white → verify ≥3:1
  - [ ] Calendar cells: Green/red backgrounds with white text → verify ≥4.5:1
- [ ] **Resize Text**: Text resizes up to 200% without loss of content/function
  - [ ] All text uses `rem` units
  - [ ] No fixed pixel heights that clip content
  - [ ] Containers expand vertically
- [ ] **Images of Text**: N/A (no text in images)

---

## Operable

### 2.1 Keyboard Accessible (Level A)
- [ ] **Keyboard**: All functionality operable via keyboard
  - [ ] Tab order logical (left→right, top→bottom)
  - [ ] No keyboard traps (modals trap focus, ESC closes)
  - [ ] Skip links: "Skip to main content" at page top
  - [ ] Calendar grid: Arrow keys navigate cells, Enter/Space books
  - [ ] Tables: Arrow keys navigate rows, Enter opens actions
  - [ ] Modals: Tab cycles within modal, Shift+Tab reverse
- [ ] **No Keyboard Trap**: Focus can move away from all components
- [ ] **Character Key Shortcuts**: N/A (no single-key shortcuts)

### 2.2 Enough Time (Level A)
- [ ] **Timing Adjustable**: 
  - [ ] Session timeout: Warning at 5 min, extend option
  - [ ] Toast auto-dismiss: 5-8s, hover pauses, no critical info only in toast
- [ ] **Pause, Stop, Hide**: N/A (no moving/blinking content >5s)

### 2.3 Seizures and Physical Reactions (Level A)
- [ ] **Three Flashes**: No content flashes >3 times/second
- [ ] **Animation**: Respects `prefers-reduced-motion`
  - [ ] Modal fade/scale: `@media (prefers-reduced-motion: reduce) { animation: none; }`
  - [ ] Toast slide-in: Disabled
  - [ ] Skeleton pulse: Disabled
  - [ ] Hover transitions: Instant

### 2.4 Navigable (Level A)
- [ ] **Bypass Blocks**: "Skip to main content" link (first focusable element)
- [ ] **Page Titled**: Unique `<title>` per route (e.g., "Rooms - Meeting Booking")
- [ ] **Focus Order**: Logical, matches visual layout
- [ ] **Link Purpose**: Link text describes destination
  - [ ] "Book Room A" not just "Book"
  - [ ] "View Booking #123" not just "View"
  - [ ] Icon-only buttons have `aria-label`
- [ ] **Multiple Ways**: Navigation via sidebar + breadcrumbs + search
- [ ] **Headings & Labels**: 
  - [ ] Hierarchical: `<h1>` → `<h2>` → `<h3>`
  - [ ] Descriptive: "Available Rooms for January 2025" not "Rooms"
  - [ ] Form labels: Visible + associated
- [ ] **Focus Visible**: 
  - [ ] `focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2`
  - [ ] Visible on all interactive elements (buttons, links, inputs, cells)
  - [ ] Not removed by `outline: none` without replacement

### 2.5 Input Modalities (Level A)
- [ ] **Pointer Gestures**: No multipoint/path-based gestures required
- [ ] **Pointer Cancellation**: Click/tap cancelable (up-event triggers)
- [ ] **Label in Name**: Accessible name includes visible label text
- [ ] **Motion Actuation**: N/A (no motion-based input)

---

## Understandable

### 3.1 Readable (Level A)
- [ ] **Language of Page**: `<html lang="en">` (or user's locale)
- [ ] **Language of Parts**: N/A (single language v1)

### 3.2 Predictable (Level A)
- [ ] **On Focus**: No context change on focus alone
- [ ] **On Input**: No context change on input alone (no auto-submit on select change)
- [ ] **Consistent Navigation**: Sidebar, header, breadcrumbs consistent across pages
- [ ] **Consistent Identification**: Same component = same label/function everywhere

### 3.3 Input Assistance (Level A)
- [ ] **Error Identification**: 
  - [ ] Errors announced via `aria-live="assertive"` (toast) + inline
  - [ ] Error text describes what/where/how to fix
  - [ ] Error linked to field via `aria-describedby`
- [ ] **Labels or Instructions**: 
  - [ ] All inputs have visible labels
  - [ ] Required fields marked (`*` + `aria-required="true"`)
  - [ ] Helper text for complex fields (date format, password rules)
- [ ] **Error Suggestion**: 
  - [ ] Inline errors suggest fix ("End time must be after start time")
  - [ ] 409 toast includes "View Availability" link
  - [ ] 401 toast suggests "Sign in again"

### 3.4 Compatible (Level A)
- [ ] **Parsing**: Valid HTML, unique IDs, no duplicate attributes

---

## Robust

### 4.1 Compatible (Level A)
- [ ] **Parsing**: HTML validates, no duplicate IDs
- [ ] **Name, Role, Value**: 
  - [ ] Custom components: `role`, `aria-*` attributes correct
  - [ ] Calendar cells: `role="gridcell"`, `aria-selected`, `aria-disabled`
  - [ ] Modal: `role="dialog"`, `aria-modal="true"`, `aria-labelledby`
  - [ ] Toast: `role="status"` or `role="alert"`, `aria-live="polite|assertive"`
  - [ ] Tooltip: `role="tooltip"`, `aria-describedby`
  - [ ] Dropdown: `role="menu"`, `aria-expanded`, `aria-haspopup`
  - [ ] Tabs: `role="tablist"`, `role="tab"`, `role="tabpanel"`
  - [ ] Table: `role="table"`, `role="row"`, `role="columnheader"`, `role="cell"`

---

## WCAG 2.2 Additional Criteria (Beyond 2.1)

### 2.4.11 Focus Not Obscured (Minimum) (Level AA)
- [ ] Focus indicator not hidden by sticky headers/footers/modals
- [ ] Sticky header: `z-index` below modal, focus ring visible

### 2.4.12 Focus Not Obscured (Enhanced) (Level AAA)
- [ ] Full focus indicator visible (not partially obscured)

### 2.5.7 Dragging Movements (Level AA)
- [ ] N/A (no drag-and-drop in v1)

### 2.5.8 Target Size (Minimum) (Level AA)
- [ ] Touch targets ≥ 24×24px CSS pixels
  - [ ] Buttons: Min 40px height (md), 48px (lg)
  - [ ] Calendar cells: Min 60px height, 80px width
  - [ ] Icon buttons: 40×40px minimum
  - [ ] Table row actions: 32px minimum

### 3.2.6 Consistent Help (Level A)
- [ ] Help mechanisms (tooltips, help links) consistent position
- [ ] "Help" link in header/footer consistent

### 3.3.7 Redundant Entry (Level A)
- [ ] No redundant data entry (booking modal pre-fills room/time from calendar)
- [ ] Admin room edit pre-fills current values

### 3.3.8 Accessible Authentication (Minimum) (Level AA)
- [ ] Login: No cognitive function test (no CAPTCHA, no puzzle)
- [ ] Password: Paste allowed, manager autocomplete supported
- [ ] MFA: N/A v1

### 3.3.9 Accessible Authentication (Enhanced) (Level AAA)
- [ ] N/A v1

---

## Component-Specific Accessibility

### Buttons
- [ ] Native `<button>` element (not `<div>`)
- [ ] `type="button|submit|reset"` explicit
- [ ] `disabled` attribute (not just `aria-disabled`)
- [ ] Loading: `aria-busy="true"`, `aria-disabled="true"`, spinner `aria-hidden="true"`
- [ ] Icon-only: `aria-label="Action description"`

### Inputs
- [ ] `<label for="id">` + `<input id="id">`
- [ ] `required` + `aria-required="true"` + visual `*`
- [ ] `aria-describedby="error-id helper-id"`
- [ ] `autocomplete` attributes (email, current-password, off)
- [ ] Error: `aria-invalid="true"`, error linked via `aria-describedby`
- [ ] Date/Time: Native `<input type="date|time">` or accessible custom picker

### Modals
- [ ] `role="dialog"`, `aria-modal="true"`
- [ ] `aria-labelledby="modal-title-id"`
- [ ] Focus trap (Tab cycles within, Shift+Tab reverse)
- [ ] ESC closes, focus returns to trigger
- [ ] Backdrop click closes (optional, configurable)
- [ ] `inert` on background content (or `aria-hidden="true"`)

### Tables (Data Tables)
- [ ] `<table>` with `<caption>` (visually hidden if needed)
- [ ] `<thead>` with `<th scope="col">`
- [ ] `<tbody>` with `<th scope="row">` for row headers
- [ ] Sortable: `<button>` in `<th>`, `aria-sort="ascending|descending|none"`
- [ ] Pagination: `<nav aria-label="Pagination">`, buttons with `aria-label="Page X"`
- [ ] Row actions: `<button aria-label="Action on Row Name">`

### Calendar Grid (Availability)
- [ ] `role="grid"`, `aria-label="Room Availability for Month Year"`
- [ ] `<table>` structure: `<thead>` (time headers), `<tbody>` (room rows)
- [ ] Room name: `<th scope="row">`
- [ ] Time slots: `<td role="gridcell">`
- [ ] Cell states: `aria-selected`, `aria-disabled`, `aria-label="Room A, 10:00 AM, Available"`
- [ ] Keyboard: Arrow keys navigate, Enter/Space activates
- [ ] Current time: `aria-current="time"` on cell

### Toasts
- [ ] `role="status"` (success/info) or `role="alert"` (error/warning)
- [ ] `aria-live="polite"` (success/info) or `aria-live="assertive"` (error)
- [ ] `aria-atomic="true"`
- [ ] Auto-dismiss: Timer pauses on hover/focus
- [ ] Action button: Focusable, keyboard accessible

### Tooltips
- [ ] `role="tooltip"`
- [ ] Trigger: `aria-describedby="tooltip-id"`
- [ ] Tooltip: `id="tooltip-id"`, `role="tooltip"`
- [ ] Show on hover/focus, hide on blur/escape
- [ ] Position: No overlap with trigger, within viewport

### Dropdowns / Menus
- [ ] Trigger: `aria-haspopup="menu"`, `aria-expanded="true|false"`
- [ ] Menu: `role="menu"`, `aria-orientation="vertical"`
- [ ] Items: `role="menuitem"`, `tabindex="-1"`
- [ ] Keyboard: Arrow keys navigate, Enter/Space activates, ESC closes
- [ ] Focus management: Trap within menu when open

### Tabs
- [ ] `role="tablist"`, `aria-orientation="horizontal"`
- [ ] Tab: `role="tab"`, `aria-selected`, `aria-controls="panel-id"`
- [ ] Panel: `role="tabpanel"`, `id="panel-id"`, `aria-labelledby="tab-id"`
- [ ] Keyboard: Arrow keys switch, Home/End first/last

### Breadcrumbs
- [ ] `<nav aria-label="Breadcrumb">`
- [ ] `<ol>` with `<li>` items
- [ ] Current page: `aria-current="page"`
- [ ] Separators: `aria-hidden="true"`

---

## Testing Checklist

### Automated (CI)
- [ ] `axe-core` / `jest-axe` in component tests
- [ ] `eslint-plugin-jsx-a11y` in lint
- [ ] `pa11y` or `cypress-axe` in E2E
- [ ] Color contrast: `axe` checks 4.5:1/3:1

### Manual - Keyboard
- [ ] Tab through every page (no traps, logical order)
- [ ] Shift+Tab reverse order
- [ ] ESC closes all modals/dropdowns/tooltips
- [ ] Enter/Space activates buttons, links, calendar cells
- [ ] Arrow keys navigate tables, calendars, menus, tabs
- [ ] Focus visible on all interactive elements
- [ ] Skip link works (first tab)

### Manual - Screen Reader (NVDA/JAWS/VoiceOver)
- [ ] Page title announced
- [ ] Landmarks navigable (R key in NVDA)
- [ ] Headings hierarchy correct (H key)
- [ ] Form labels announced with inputs
- [ ] Error messages announced on submit
- [ ] Toast messages announced (live region)
- [ ] Modal: Title announced, focus trapped
- [ ] Calendar: Cell state announced (room, time, available/booked)
- [ ] Table: Headers announced, sort state announced

### Manual - Visual
- [ ] 200% zoom: No horizontal scroll (except tables), no clipping
- [ ] High contrast mode (OS): All content visible
- [ ] Color blind simulation (protanopia/deuteranopia): Status distinguishable
- [ ] Focus indicator visible at all zoom levels

### Manual - Cognitive
- [ ] Language simple, jargon-free
- [ ] Instructions clear before forms
- [ ] Error messages actionable
- [ ] Consistent patterns across pages
- [ ] No time pressure (except session timeout with warning)

---

## Accessibility Debt / Known Gaps (v1)

| Gap | Severity | Mitigation | Target Fix |
|-----|----------|------------|------------|
| Password reset flow | Medium | Out of scope v1; document workaround | v1.1 |
| Multi-language support | Low | English only v1; i18n framework ready | v2 |
| Drag-and-drop (future) | N/A | Not in v1 | N/A |
| Complex data viz (analytics) | N/A | Not in v1 | N/A |

---

## Sign-Off

| Role | Name | Date | Status |
|------|------|------|--------|
| Designer | | | ☐ Approved |
| Developer | | | ☐ Approved |
| QA / Accessibility Tester | | | ☐ Approved |
| Product Owner | | | ☐ Approved |

---

## References
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- [WAI-ARIA Authoring Practices](https://www.w3.org/TR/wai-aria-practices-1.2/)
- [axe-core Rules](https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md)
- [Tailwind CSS Accessibility](https://tailwindcss.com/docs/accessibility)