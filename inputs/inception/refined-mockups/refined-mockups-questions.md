# Refined Mockups & UX Design Questions — Meeting Room Booking System

> **Instructions**: Answer by editing the `[Answer]:` tags or discuss with the conductor.
> **Source**: User stories (21 stories), requirements (FR/NFR), personas (Employee, Admin)
> **Note**: No rough mockups exist (classic scope skipped Ideation); designing from stories/requirements directly.

---

## 1. Application Type & Platform

**Context**: The system is API-first with web clients. Need to clarify what UI surfaces exist.

**Question A**: What UI surfaces need refined mockups?

```
A. Web application (responsive) — Employee portal + Admin dashboard
B. Web application (desktop-only) — Internal tool, no mobile
C. API only — No UI mockups needed; focus on API developer experience (OpenAPI, SDK)
D. Hybrid — Web app for Employee, API-first for Admin (CLI/scriptable)
E. Custom — Describe
```

[Answer]: A. Web application (responsive) — Employee portal + Admin dashboard

**Question B**: If web app, what framework/library?

```
A. React + Tailwind CSS (recommended for rapid development)
B. Vue + Nuxt + Tailwind
C. SvelteKit + Tailwind
D. Vanilla JS + CSS modules
E. Design system agnostic — specify components only, no framework
```

[Answer]: A. React + Tailwind CSS (recommended for rapid development)

---

## 2. Screen Inventory & User Flows

**Context**: From 21 user stories, these screens/flows are implied:

| Epic | Screens / Flows |
|------|-----------------|
| **Auth** | Login, (Token Refresh), (Password Reset) |
| **Rooms** | Room List (Employee), Room List + CRUD (Admin), Room Detail |
| **Availability** | Availability Calendar/Grid (Employee), Date/Time Picker |
| **Booking** | Create Booking Form, Booking Detail, My Bookings List, Admin All Bookings |
| **Cancellation** | Cancel Confirmation (modal/inline), Cancel Success |
| **Admin/Audit** | Audit Log (paginated, filterable), Business Hours Config, Rate Limit Config |

**Question A**: Which flows are in scope for v1 mockups?

```
A. All flows above (full Employee + Admin web app)
B. Core Employee flows only: Login → Room List → Availability → Book → My Bookings → Cancel
C. Core Employee + Admin Room CRUD + Audit Log
D. API developer experience only (OpenAPI spec, request/response examples, SDK snippets)
E. Custom — select specific flows
```

[Answer]: A. All flows above (full Employee + Admin web app)

**Question B**: How should the availability view be represented?

```
A. Calendar grid (month view) with room rows, time columns — click cell to book
B. List view — date picker + time range → shows available rooms as cards
C. Timeline view — horizontal time axis, rooms as swimlanes
D. Simple form — room selector + date/time inputs → check availability button
E. Custom — describe
```

[Answer]: A. Calendar grid (month view) with room rows, time columns — click cell to book

---

## 3. Interaction Patterns

**Context**: Stories require specific interactions (modal confirmations, inline edits, form validation).

**Question A**: How should booking creation work?

```
A. Modal overlay on availability screen — pre-fills room/time, user confirms
B. Dedicated page — multi-step wizard (Room → Date/Time → Confirm)
C. Inline — availability list has "Book" button per room, expands to form inline
D. Command palette style — keyboard-first, minimal UI
E. Custom — describe
```

[Answer]: A. Modal overlay on availability screen — pre-fills room/time, user confirms

**Question B**: How should cancellation confirmation work?

```
A. Modal with "Are you sure?" + booking details
B. Inline — click cancel → shows "Cancelled" toast, undo option for 5 seconds
C. Two-step — click cancel → confirmation screen → final confirm
D. Swipe-to-cancel on mobile, click+confirm on desktop
E. Custom — describe
```

[Answer]: A. Modal with "Are you sure?" + booking details

**Question C**: How should admin room CRUD work?

```
A. Table with inline edit (click row → edit fields), delete button per row
B. Separate "Add Room" modal, edit page per room
C. Card grid — each room as card, edit/delete actions on hover
D. Spreadsheet-style editable table
E. Custom — describe
```

[Answer]: A. Table with inline edit (click row → edit fields), delete button per row

---

## 4. Screen States

**Context**: Every screen must handle: loading, empty, error, success, partial.

**Question**: Which states need explicit design for each key screen?

| Screen | Loading | Empty | Error | Success | Partial |
|--------|---------|-------|-------|---------|---------|
| Room List | ✅ | ❓ | ❓ | — | ❓ |
| Availability | ✅ | ❓ | ❓ | — | ❓ |
| Create Booking | ✅ | — | ❓ | ✅ | — |
| My Bookings | ✅ | ❓ | ❓ | — | ❓ |
| Audit Log | ✅ | ❓ | ❓ | — | ❓ |

**Question**: Do you agree with this state matrix, or should we add/remove states?

```
A. Agree — design all marked states
B. Add states (specify which screens/states)
C. Remove states (specify)
D. Custom — describe
```

[Answer]: A. Agree — design all marked states

---

## 5. Design System & Components

**Context**: Need to map UI to a component library or design system.

**Question A**: Is there an existing design system/component library to follow?

```
A. No — create design tokens and component specs from scratch
B. Yes — use existing (specify name: e.g., Material UI, Ant Design, Chakra, internal)
C. Use design tokens only (colors, spacing, typography) — build custom components
D. Custom — describe
```

[Answer]: D. Create design tokens and component specs from scratch, la uiux esta definida en la carpeta './uiux'

**Question B**: What component patterns are needed?

```
A. Standard forms (inputs, selects, date/time pickers, buttons)
B. Data tables (sortable, filterable, paginated) for Admin lists
C. Calendar/date picker component (range selection)
D. Modal/drawer system (confirmation, forms)
E. Toast/notification system (success, error, warning)
F. All of the above
G. Custom — specify
```

[Answer]: F. All of the above

---

## 6. Accessibility (WCAG)

**Context**: Team practices mandate accessibility; NFR2.7 includes security headers but not explicit WCAG. Quality agent proposed WCAG compliance.

**Question**: What WCAG level should the mockups target?

```
A. WCAG 2.1 AA (standard for enterprise/internal tools)
B. WCAG 2.1 AAA (maximum — rare for full compliance)
C. WCAG 2.2 AA (latest — includes new success criteria)
D. Custom — describe
```

[Answer]: C. WCAG 2.2 AA (latest — includes new success criteria)

**Question B**: Any specific accessibility requirements beyond WCAG?

```
A. Keyboard navigation for all interactions (mandatory)
B. Screen reader support (ARIA labels, live regions for toasts)
C. High contrast mode support
D. Focus management (modals trap focus, return on close)
E. All of the above (baseline for WCAG AA)
F. Custom — specify
```

[Answer]: A. Keyboard navigation for all interactions (mandatory)

---

## 7. Responsive Breakpoints

**Context**: If web app, need to define breakpoints.

**Question**: What device breakpoints are needed?

```
A. Mobile-first: 320px, 768px (tablet), 1024px (desktop), 1440px (large)
B. Desktop-only: 1024px, 1440px, 1920px
C. Tablet + Desktop: 768px, 1024px, 1440px
D. Custom — specify breakpoints
```

[Answer]: B. Desktop-only: 1024px, 1440px, 1920px

---

## 8. API Developer Experience (If API-First)

**Context**: If mockups are not needed, API developer experience becomes the design artifact.

**Question**: What API DX artifacts are needed?

```
A. OpenAPI spec with examples (request/response bodies, error codes)
B. Postman collection + environment
C. TypeScript SDK / client library
D. Interactive API docs (Swagger UI / Redoc / Scalar)
E. All of the above
F. Custom — specify
```

[Answer]: A. OpenAPI spec with examples (request/response bodies, error codes)

---

## 9. Error Handling & Validation UX

**Context**: Stories have many error cases (409 Conflict, 401, 403, 400, 429).

**Question A**: How should validation errors be displayed?

```
A. Inline field-level errors on blur/submit + summary at top
B. Toast notifications only
C. Modal for critical errors (409 Conflict), inline for validation
D. Custom — describe
```

[Answer]: B. Toast notifications only

**Question B**: How should 409 Conflict (overlap) be handled UX-wise?

```
A. Show conflicting booking details inline, suggest alternatives (per US4.5)
B. Modal with conflict details + "Choose another time" button
C. Toast with "Room booked, try another time" + link to availability
D. Custom — describe
```

[Answer]: C. Toast with "Room booked, try another time" + link to availability

---

## 10. Admin Dashboard vs Employee Portal

**Context**: Two personas with different needs.

**Question**: Should Admin and Employee be separate layouts/apps or unified with role-based navigation?

```
A. Separate layouts — Employee portal (simple), Admin dashboard (data-heavy)
B. Unified app — role-based sidebar navigation, shared header
C. Admin as separate subdomain (admin.app.com)
D. Custom — describe
```

[Answer]: A. Separate layouts — Employee portal (simple), Admin dashboard (data-heavy)

---

## 11. Color & Branding

**Context**: No brand guidelines provided.

**Question**: Should mockups use a neutral design system or include brand placeholders?

```
A. Neutral/professional — blues/grays, no brand colors (easy to theme later)
B. Include brand placeholders — primary/secondary color tokens marked for replacement
C. Use existing company brand (provide hex codes/logo)
D. Custom — describe
```

[Answer]: B. Include brand placeholders — primary/secondary color tokens marked for replacement

---

## Consolidated Summary Confirmation

**Does this mockups plan look correct before I generate the artifacts?**

- Looks correct
- Request changes

[Answer]: Looks correct