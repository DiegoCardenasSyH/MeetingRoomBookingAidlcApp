# Refined Mockups — Meeting Room Booking System

> **Source**: User stories (21 stories), requirements, personas, refined mockups questions (confirmed)
> **Platform**: Web application (responsive), React + Tailwind CSS
> **Scope**: Full Employee portal + Admin dashboard
> **Design System**: Custom tokens/components from `./uiux` folder
> **Accessibility**: WCAG 2.2 AA, keyboard navigation mandatory
> **Responsive**: Desktop-only (1024px, 1440px, 1920px)

---

## Screen Inventory

### Employee Portal

| Screen | Route | Description |
|--------|-------|-------------|
| **E1** | `/login` | Login form (employee ID/email + password) |
| **E2** | `/rooms` | Room list with availability calendar grid |
| **E3** | `/rooms/availability` | Availability calendar grid (month view, room rows × time columns) |
| **E4** | `/bookings/new` | Create booking modal (pre-filled from availability click) |
| **E5** | `/bookings` | My bookings list (paginated, filterable) |
| **E6** | `/bookings/:id` | Booking detail view |
| **E7** | `/bookings/:id/cancel` | Cancel confirmation modal |

### Admin Dashboard

| Screen | Route | Description |
|--------|-------|-------------|
| **A1** | `/admin/login` | Admin login (separate layout) |
| **A2** | `/admin/rooms` | Room management table (inline edit, delete) |
| **A3** | `/admin/rooms/new` | Add room modal |
| **A4** | `/admin/bookings` | All bookings table (paginated, filterable by user/date/room) |
| **A5** | `/admin/audit` | Audit log (paginated, filterable by action/user/room/date) |
| **A6** | `/admin/settings/business-hours` | Business hours config form |
| **A7** | `/admin/settings/rate-limit` | Rate limit config (view only) |

---

## E1: Login Screen (Employee)

**Layout**: Centered card, max-width 400px, neutral background with brand placeholder primary color for CTA

**Components**:
- Logo/brand placeholder (top)
- Form: Email/Employee ID input (single field, accepts both), Password input
- "Sign In" button (primary, full width)
- "Forgot password?" link (secondary, routes to reset - out of scope v1)
- Error toast area (top-right, for 401/429)

**States**:
- **Default**: Empty form, button enabled
- **Loading**: Button disabled, spinner, "Signing in..."
- **Error**: Toast "Invalid credentials" (401) or "Too many attempts, try again later" (429)
- **Success**: Redirect to `/rooms`

**Accessibility**:
- Labels associated with inputs
- Autocomplete attributes (`email`, `current-password`)
- Focus order: email → password → button
- Error announced via `aria-live="polite"`

---

## E2/E3: Room List / Availability Calendar (Employee)

**Layout**: Two-pane responsive (collapsible on smaller desktop)
- **Left pane (30%)**: Room list sidebar — room cards with name, capacity, location, "Book" button
- **Right pane (70%)**: Calendar grid — month view, room rows × 30-min time columns

**Calendar Grid Details**:
- **Header**: Month/year navigation, "Today" button
- **Rows**: Each room (name, capacity badge, location)
- **Columns**: 30-min slots (08:00–18:00 default business hours)
- **Cells**: 
  - `available` → green badge "Free", clickable → opens booking modal (E4)
  - `booked` → red badge "Booked", shows booking title on hover
  - `outside_hours` → gray, non-interactive
  - `current_time` → subtle highlight on current slot

**Room Card (Sidebar)**:
- Room name, capacity (icon + number), location
- "Book" button → opens modal with that room pre-selected

**States**:
- **Loading**: Skeleton loaders for room cards + calendar grid
- **Empty**: "No rooms configured" (admin must add rooms)
- **Error**: Toast "Failed to load rooms/availability"
- **Partial**: Some rooms loaded, calendar shows loaded rooms only

**Accessibility**:
- Calendar as `<table>` with proper headers (`<th scope="col">`, `<th scope="row">`)
- Cell states conveyed via `aria-label` ("Room A, 10:00 AM, Available")
- Keyboard navigation: arrow keys move between cells, Enter/Space opens modal
- Focus visible on interactive cells

---

## E4: Create Booking Modal

**Trigger**: Click available cell in calendar, or "Book" button on room card

**Layout**: Modal (centered, max-width 500px), trap focus, ESC to close

**Form Fields**:
- Room (read-only, pre-filled from trigger)
- Date (read-only, pre-filled from cell)
- Start time (select, 30-min increments, pre-filled)
- End time (select, 30-min increments, min = start + 30 min)
- Idempotency key (hidden, auto-generated UUID, editable for retry)

**Actions**:
- "Cancel" (secondary, closes modal)
- "Confirm Booking" (primary)

**Validation**:
- End time > Start time (inline error if not)
- Within business hours (inline error if not)
- Room still available (checked on submit)

**States**:
- **Default**: Pre-filled, validation clear
- **Loading**: Button disabled, spinner "Booking..."
- **Error (409)**: Toast "Room booked for this time. Try another slot." + link to availability
- **Error (400)**: Inline field error (e.g., "End time must be after start time")
- **Success**: Toast "Booking confirmed!", redirect to `/bookings/:id` (E6)

**Accessibility**:
- Modal has `role="dialog"`, `aria-modal="true"`, `aria-labelledby="modal-title"`
- Focus trapped, initial focus on first editable field (start time)
- Error messages linked via `aria-describedby`

---

## E5: My Bookings List

**Layout**: Full-width table, paginated (20/page), sortable by date/time/room

**Columns**: Room, Date, Time Range, Status (Upcoming/Past/Cancelled), Actions

**Row Actions**:
- "View" → E6
- "Cancel" (if upcoming) → E7

**States**:
- **Loading**: Table skeleton
- **Empty**: "No bookings yet. Book your first room!" + CTA to `/rooms`
- **Error**: Toast "Failed to load bookings"

**Accessibility**:
- Table with `<caption>` "Your Bookings"
- Sort buttons have `aria-sort`
- Pagination with `aria-label="Pagination"`

---

## E6: Booking Detail

**Layout**: Card with booking details, actions

**Content**: Room name, capacity, location, date, time range, status badge, created at

**Actions**:
- "Cancel" (if upcoming) → E7
- "Back to My Bookings" → E5

**States**:
- **Loading**: Skeleton
- **Error**: Toast "Booking not found" (404) or "Access denied" (403)

---

## E7: Cancel Booking Modal

**Trigger**: "Cancel" from E5 or E6

**Layout**: Modal, trap focus

**Content**: "Are you sure you want to cancel this booking?" + booking summary (room, date, time)

**Actions**:
- "Keep Booking" (secondary, closes modal)
- "Yes, Cancel" (destructive primary)

**States**:
- **Loading**: Button disabled, spinner "Cancelling..."
- **Error**: Toast "Cannot cancel: booking already started" (409)
- **Success**: Toast "Booking cancelled. Room is now available.", redirect to E5

**Accessibility**:
- Destructive button has `aria-pressed="false"` initially
- Confirmation announced via `aria-live="assertive"`

---

## A1: Admin Login

**Layout**: Separate admin layout (different header, sidebar), centered card like E1

**Differences**:
- "Admin Sign In" heading
- Redirects to `/admin/rooms` on success
- Shows admin-specific branding placeholder

---

## A2: Admin Room Management

**Layout**: Full-width table (sortable, filterable, paginated), "Add Room" button top-right

**Columns**: Name, Capacity, Location, Status (Active/Inactive), Actions

**Inline Edit**:
- Click row → row becomes editable (inputs for name, capacity, location, status select)
- "Save" / "Cancel" buttons appear inline
- Save → PUT `/rooms/:id`, shows toast "Room updated"
- Cancel → reverts row

**Delete**:
- Delete button per row → confirmation modal "Deactivate room?" (explains soft-delete, blocks if active bookings)
- Confirm → DELETE `/rooms/:id`, toast "Room deactivated"

**States**:
- **Loading**: Table skeleton
- **Empty**: "No rooms yet. Add your first room."
- **Error**: Toast "Failed to load rooms"

**Accessibility**:
- Inline edit: `contenteditable` or input swap, `aria-live` for save confirmation
- Delete button: `aria-label="Deactivate Room A"`

---

## A3: Add Room Modal

**Trigger**: "Add Room" button on A2

**Layout**: Modal, trap focus

**Fields**: Name (required), Capacity (number, min 1), Location (required), Status (Active/Inactive, default Active)

**Actions**: "Cancel", "Create Room" (primary)

**Validation**: Inline on blur/submit

**States**:
- **Loading**: "Creating..."
- **Error (409)**: "Room name already exists"
- **Success**: Toast "Room created", closes modal, table refreshes

---

## A4: Admin All Bookings

**Layout**: Full-width table, paginated (50/page), filterable

**Filters**: User (select/search), Room (select), Date range, Status

**Columns**: User, Room, Date, Time Range, Status, Actions

**Row Actions**: "View", "Cancel" (admin override)

**States**: Loading, Empty, Error (same patterns)

---

## A5: Admin Audit Log

**Layout**: Full-width table, paginated (50/page), filterable

**Filters**: Action (Create/Cancel), User, Room, Date range

**Columns**: Timestamp, User, Action, Room, Time Range, Correlation ID

**No row actions** (read-only)

**States**: Loading, Empty, Error

---

## A6: Business Hours Config

**Layout**: Form page (not modal)

**Fields**:
- Timezone (select, IANA zones, default from config)
- Days (Mon–Sun checkboxes, default Mon–Fri)
- Start time (time picker, default 08:00)
- End time (time picker, default 18:00)

**Actions**: "Save" (primary), "Reset to Defaults"

**States**: Loading, Success toast, Error toast

---

## A7: Rate Limit Config (View Only)

**Layout**: Read-only card displaying current limits

**Content**: "10 requests/minute per user", "Burst: 5", "Retry-After header enabled"

**No edit** (config via deployment/env)

---

## Component Specifications (from `./uiux`)

### Buttons
- **Primary**: Brand primary bg, white text, rounded, hover darker
- **Secondary**: Transparent bg, brand primary border/text, hover bg tint
- **Destructive**: Red bg, white text, hover darker
- **Ghost**: Transparent, text only, hover bg gray-100
- **Sizes**: sm (32px), md (40px), lg (48px)
- **States**: default, hover, focus-visible, disabled, loading

### Inputs
- **Text/Email/Password/Number**: Border gray-300, focus brand primary ring, error red border
- **Select**: Native select styled, or combobox for searchable
- **Date/Time Picker**: Custom component (calendar popover for date, dropdown for time)
- **Labels**: Always visible, required marker (*)
- **Helper/Error text**: Below input, red for error, gray for helper

### Tables
- **Header**: Sticky, sortable (aria-sort), filterable
- **Row**: Hover highlight, striped optional
- **Pagination**: Previous/Next, page numbers, page size select
- **Empty State**: Centered illustration + message + CTA

### Modals
- **Overlay**: Semi-transparent backdrop, click outside to close (optional)
- **Container**: Max-width per size (sm/md/lg/xl), rounded-lg, shadow-xl
- **Focus Trap**: Tab cycles within modal, ESC closes
- **Header**: Title + close button (icon)
- **Footer**: Action buttons (secondary left, primary right)

### Toasts
- **Positions**: Top-right (default), bottom-center (mobile)
- **Types**: Success (green), Error (red), Warning (amber), Info (blue)
- **Duration**: 5s auto-dismiss, hover to pause
- **Stack**: Max 3 visible, older push up
- **Actions**: Optional action button (e.g., "Undo", "View")

### Badges
- **Status**: Available (green), Booked (red), Cancelled (gray), Outside Hours (gray)
- **Capacity**: Blue badge with number

### Calendar Grid
- **Cell**: 30-min slot, min-height 60px
- **States**: Free (green dot), Booked (red bg + title), Outside Hours (gray striped), Current (ring)
- **Interaction**: Click free → modal, hover booked → tooltip

---

## User Flow Diagrams

### Employee: Book a Room
```
Login (E1) → Room List (E2) → Click Calendar Cell → Booking Modal (E4) 
  → Success Toast → Booking Detail (E6) → My Bookings (E5)
```

### Employee: Cancel Booking
```
My Bookings (E5) → Cancel Button → Confirm Modal (E7) 
  → Success Toast → My Bookings (E5) [updated]
```

### Admin: Manage Rooms
```
Admin Login (A1) → Room List (A2) → Add Room (A3) / Inline Edit / Delete
```

### Admin: Review Audit
```
Admin Login (A1) → Audit Log (A5) → Filter → Review
```

---

## Design Tokens (from `./uiux`)

### Colors
- **Primary**: `{brand-primary}` — CTAs, links, focus rings
- **Secondary**: `{brand-secondary}` — subtle accents
- **Success**: `#10B981` (green-500)
- **Error**: `#EF4444` (red-500)
- **Warning**: `#F59E0B` (amber-500)
- **Info**: `#3B82F6` (blue-500)
- **Neutral**: Gray scale 50–950
- **Background**: `#FFFFFF` (light), `{brand-surface}` (dark mode)

### Spacing
- Base unit: 4px (Tailwind default)
- Scale: 0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64

### Typography
- **Font Family**: `{brand-font-sans}` (Inter or system-ui)
- **Mono**: `{brand-font-mono}` (JetBrains Mono)
- **Scale**: xs, sm, base, lg, xl, 2xl, 3xl, 4xl
- **Weights**: normal (400), medium (500), semibold (600), bold (700)

### Border Radius
- sm: 4px, md: 8px, lg: 12px, xl: 16px, full: 9999px

### Shadows
- sm: 0 1px 2px rgba(0,0,0,0.05)
- md: 0 4px 6px rgba(0,0,0,0.07)
- lg: 0 10px 15px rgba(0,0,0,0.1)
- xl: 0 20px 25px rgba(0,0,0,0.15)

### Breakpoints
- `md`: 1024px (tablet landscape / small desktop)
- `lg`: 1440px (standard desktop)
- `xl`: 1920px (large desktop)

---

## Icon System
- **Library**: Lucide React or Heroicons (from `./uiux`)
- **Sizes**: 16px (inline), 20px (button), 24px (standalone)
- **Stroke**: 2px, round caps/joins