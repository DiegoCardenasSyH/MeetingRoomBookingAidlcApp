# Interaction Specification — Meeting Room Booking System

> **Source**: Mockups.md + User Stories + Requirements
> **Format**: Per-screen interaction patterns, state transitions, micro-interactions

---

## Global Interaction Principles

| Principle | Specification |
|-----------|---------------|
| **Feedback Latency** | < 100ms for UI feedback (button press, hover); < 500ms for server responses |
| **Loading States** | Skeleton for content, spinner for actions, progress for multi-step |
| **Error Handling** | Toast for system errors (409, 401, 429, 5xx); Inline for validation (400) |
| **Confirmation** | Modal for destructive actions (cancel, delete); Inline for reversible |
| **Focus Management** | Trap in modals; return to trigger on close; visible focus rings always |
| **Keyboard Navigation** | Tab order logical; Enter/Space activates; ESC closes modals/dropdowns |
| **Touch Targets** | Min 44×44px (desktop uses mouse, but accessible) |
| **Animation** | 150ms ease-out for transitions; respect `prefers-reduced-motion` |

---

## Screen-Level Interactions

### E1 / A1: Login

| Trigger | Action | Feedback |
|---------|--------|----------|
| Input focus | Show field focus ring | Border color → primary, ring appears |
| Input blur (invalid) | Validate on blur | Inline error if empty/format invalid |
| Submit click | Disable button, show spinner | "Signing in..." text, button disabled |
| Submit success (200) | Redirect | Page transition, no toast |
| Submit error (401) | Enable button, show toast | "Invalid credentials" (error toast, 5s) |
| Submit error (429) | Enable button, show toast | "Too many attempts. Try again in 60s." (error toast) |
| "Forgot password" click | Navigate to reset | Out of scope v1 — show "Contact admin" toast |

**Micro-interactions**:
- Password field: show/hide toggle (icon button, `aria-label="Show password"`)
- Input autocomplete: browser suggestions respected

---

### E2/E3: Room List + Availability Calendar

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch rooms + availability | Skeleton loaders (room cards + calendar grid) |
| Month nav click | Refetch availability for new month | Calendar skeleton, month header updates |
| "Today" click | Jump to current month, scroll to current time | Smooth scroll to current hour row |
| Hover calendar cell (free) | Highlight cell, show cursor pointer | Background tint, tooltip "Book Room A at 10:00" |
| Click calendar cell (free) | Open booking modal (E4) | Modal animates in (scale 0.95→1, fade) |
| Hover calendar cell (booked) | Show tooltip with booking title | Tooltip appears 200ms delay |
| Click room card "Book" | Open booking modal (E4) with room pre-selected | Same as cell click |
| Filter/rooms sidebar collapse | Toggle sidebar width | Smooth width transition (300ms) |
| Window resize | Reflow calendar columns | Responsive breakpoints at 1024/1440/1920 |

**Calendar Cell States**:
```
FREE:          Green dot indicator, hover → "Book" tooltip
BOOKED:        Red background, white text (truncated title), hover → full title tooltip
OUTSIDE_HOURS: Gray striped pattern, cursor not-allowed
CURRENT_TIME:  Subtle blue ring (2px) on current hour cell
```

**Keyboard Navigation**:
- Arrow keys: Move between cells (up/down = room, left/right = time)
- Enter/Space on free cell: Open booking modal
- Tab: Moves to next focusable (month nav, today btn, room cards)
- Escape: Close any open tooltip/modal

---

### E4: Create Booking Modal

| Trigger | Action | Feedback |
|---------|--------|----------|
| Modal opens | Focus trap, initial focus on Start Time | Modal fade-in (150ms), backdrop fade-in |
| Start Time change | Update End Time min = Start + 30min | End Time dropdown updates dynamically |
| End Time < Start Time | Inline error on End Time field | Red border, error text "End must be after start" |
| Click outside / ESC | Close modal (if no changes) / Confirm discard (if dirty) | Modal fade-out |
| "Cancel" click | Close modal | Modal fade-out |
| "Confirm Booking" click | Disable button, spinner | "Booking..." text |
| Submit success (201) | Close modal, toast, redirect | "Booking confirmed!" (success toast) → `/bookings/:id` |
| Submit error (409) | Enable button, toast | "Room booked for this time. Try another slot." + "View Availability" link |
| Submit error (400) | Enable button, inline errors | Field-level errors |
| Idempotency retry (same key) | Returns 200 with existing booking | Same success flow, no duplicate |

**Micro-interactions**:
- Time select: Native `<select>` styled, or custom dropdown with keyboard search
- Auto-focus: First editable field (Start Time) on open
- Dirty check: If user changed times, ESC/outside click → "Discard changes?" confirm modal

---

### E5: My Bookings List

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch bookings | Table skeleton (5 rows) |
| Sort click | Re-fetch with sort param | Column header `aria-sort` updates, loading indicator |
| Page change | Fetch page | Pagination loading state |
| Filter change | Re-fetch with filters | Debounced 300ms |
| "Cancel" click (upcoming) | Open cancel modal (E7) | Modal opens |
| "View" click | Navigate to detail (E6) | Page transition |
| Empty state CTA click | Navigate to `/rooms` | Page transition |

**Row Hover**: Highlight row, show action buttons (View, Cancel)

---

### E6: Booking Detail

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch booking | Card skeleton |
| "Cancel" click | Open cancel modal (E7) | Modal opens |
| "Back" click | Navigate to `/bookings` | Page transition |

---

### E7: Cancel Booking Modal

| Trigger | Action | Feedback |
|---------|--------|----------|
| Modal opens | Focus trap, focus on "Yes, Cancel" | Modal fade-in |
| "Keep Booking" / ESC | Close modal | Modal fade-out |
| "Yes, Cancel" click | Disable button, spinner | "Cancelling..." |
| Submit success (200) | Close modal, toast, redirect | "Booking cancelled. Room is now available." → `/bookings` |
| Submit error (409) | Enable button, toast | "Cannot cancel: booking already started" |
| Submit error (403) | Toast, redirect | "Access denied" → `/bookings` |

**Destructive Button Styling**: Red background, white text, hover darker, focus ring

---

### A2: Admin Room Management

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch rooms | Table skeleton |
| Click row (view mode) | Row → inline edit mode | Inputs appear, "Save"/"Cancel" buttons show |
| Edit field change | Validate on blur | Inline error if invalid |
| "Save" click | PUT `/rooms/:id`, toast | "Room updated" (success), row returns to view mode |
| "Cancel" click | Revert changes, return to view mode | No toast |
| "Delete" click | Confirm modal "Deactivate Room X?" | Modal opens |
| Confirm deactivate | DELETE `/rooms/:id`, toast | "Room deactivated" (success), row removed/faded |
| "Add Room" click | Open Add Room modal (A3) | Modal opens |

**Inline Edit Details**:
- Name: Text input, required, max 100 chars
- Capacity: Number input, min 1, step 1
- Location: Text input, required
- Status: Select (Active/Inactive)
- Save: Disabled until valid, enables on valid change

---

### A3: Add Room Modal

| Trigger | Action | Feedback |
|---------|--------|----------|
| Modal opens | Focus on Name field | Modal fade-in |
| Field validation | On blur + submit | Inline errors |
| "Create Room" click | POST `/rooms`, spinner | "Creating..." |
| Success (201) | Close modal, toast, table refresh | "Room created" |
| Error (409) | Enable button, inline error | "Room name already exists" |

---

### A4: Admin All Bookings

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch bookings (with filters) | Table skeleton |
| Filter change | Debounced re-fetch | Loading indicator |
| "Cancel" click (any booking) | Open cancel modal (E7 style) | Modal opens, admin override |
| Success | Toast "Booking cancelled by admin", table refresh | Row status updates to Cancelled |

---

### A5: Admin Audit Log

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch audit entries | Table skeleton |
| Filter change | Debounced re-fetch | Loading indicator |
| Page change | Fetch page | Pagination loading |
| No actions | Read-only | — |

---

### A6: Business Hours Config

| Trigger | Action | Feedback |
|---------|--------|----------|
| Page load | Fetch current config | Form populated |
| Timezone change | Update preview of hours | Live preview of "08:00–18:00 Mon-Fri in TZ" |
| Days checkbox toggle | Enable/disable time pickers | Disabled pickers for unchecked days |
| "Save" click | PUT `/config/business-hours`, toast | "Business hours updated" |
| "Reset to Defaults" click | Confirm modal → reset form | Form resets to Mon-Fri 08:00–18:00 UTC |

---

### Global: Toast System

**Positions**: Top-right (desktop), Bottom-center (mobile ≤ 1024px)

**Types**:
```
SUCCESS:  Green left border, check icon, "Booking confirmed!"
ERROR:    Red left border, X icon, "Room booked for this time."
WARNING:  Amber left border, alert icon, "Session expires in 5 min"
INFO:     Blue left border, info icon, "New room added"
```

**Behavior**:
- Auto-dismiss: 5s (success/info), 8s (error/warning)
- Hover: Pause timer
- Stack: Max 3 visible, older push up
- Action button: Optional (e.g., "View Availability" on 409)

---

### Global: Loading Patterns

| Pattern | Use Case | Visual |
|---------|----------|--------|
| **Skeleton** | Initial page load, list fetch | Gray pulse blocks matching content shape |
| **Spinner** | Button submit, modal action | 20px spinner, centered, button disabled |
| **Overlay Spinner** | Full-page transition | Centered, semi-transparent backdrop |
| **Progress** | Multi-step (future) | Linear progress bar top of page |

---

### Global: Empty States

| Context | Illustration | Message | CTA |
|---------|--------------|---------|-----|
| No rooms (E2) | Calendar icon | "No rooms configured yet" | "Add Room" (admin only) |
| No bookings (E5) | Calendar X icon | "No bookings yet" | "Book a Room" → `/rooms` |
| No audit entries (A5) | Clipboard icon | "No activity logged" | — |
| Availability none (E3) | Calendar search icon | "No rooms available for this time" | "Try another time" |

---

### Responsive Behavior (Desktop Breakpoints)

| Breakpoint | Layout Changes |
|------------|----------------|
| **1920px (xl)** | Full calendar grid (30-min slots), side-by-side room list + calendar, max-content tables |
| **1440px (lg)** | Standard layout, calendar fits 08:00–18:00 without horizontal scroll |
| **1024px (md)** | Room list collapsible (drawer), calendar full-width, tables horizontal scroll |

---

## State Transition Diagrams

### Booking Lifecycle
```
[Available] --(User books)--> [Booked] --(Owner cancels)--> [Available]
                                      \
                                       --(Admin cancels)--> [Cancelled]
                                      \
                                       --(Time passes)--> [Completed]
```

### Modal Focus Trap
```
Open Modal → Focus First Element → Tab Cycles Within Modal → ESC/Close → Focus Returns to Trigger
```

### Inline Edit (Admin Rooms)
```
View Row → Click → Edit Mode → (Save → View) | (Cancel → View)
```

---

## Error Code → UX Mapping

| HTTP Code | Context | UX Pattern |
|-----------|---------|------------|
| 400 | Validation error | Inline field errors + toast summary |
| 401 | Unauthenticated | Toast "Session expired" → redirect to login |
| 403 | Forbidden | Toast "Access denied" → redirect to dashboard |
| 404 | Not found | Toast "Not found" → redirect to list |
| 409 | Conflict (overlap) | Toast + "View Availability" link |
| 429 | Rate limited | Toast "Too many requests. Retry in 60s" + Retry-After countdown |
| 500 | Server error | Toast "Something went wrong. Try again." |
| 503 | Maintenance | Full-page maintenance banner |