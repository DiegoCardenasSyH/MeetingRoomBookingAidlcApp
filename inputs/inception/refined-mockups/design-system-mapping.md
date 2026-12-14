# Design System Mapping — Meeting Room Booking System

> **Source**: Mockups.md + Interaction Spec + `./uiux` folder
> **Approach**: Custom design tokens + components built from scratch (per user decision)
> **Framework**: React + Tailwind CSS
> **Accessibility**: WCAG 2.2 AA baseline

---

## Design Token Architecture

### Token Structure (Tailwind Config + CSS Variables)

```javascript
// tailwind.config.js
module.exports = {
  theme: {
    extend: {
      colors: {
        brand: {
          primary: 'var(--color-brand-primary)',
          secondary: 'var(--color-brand-secondary)',
          surface: 'var(--color-brand-surface)',
        },
        success: 'var(--color-success)',
        error: 'var(--color-error)',
        warning: 'var(--color-warning)',
        info: 'var(--color-info)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'monospace'],
      },
      spacing: {
        // Uses Tailwind default 4px base unit
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
        xl: 'var(--radius-xl)',
        full: 'var(--radius-full)',
      },
      boxShadow: {
        sm: 'var(--shadow-sm)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
        xl: 'var(--shadow-xl)',
      },
      screens: {
        md: '1024px',
        lg: '1440px',
        xl: '1920px',
      },
    },
  },
}
```

```css
/* global.css - CSS Variables for theming */
:root {
  /* Brand Colors (placeholders - replace with actual brand) */
  --color-brand-primary: #2563EB;     /* blue-600 */
  --color-brand-primary-hover: #1D4ED8; /* blue-700 */
  --color-brand-secondary: #64748B;   /* slate-500 */
  --color-brand-surface: #F8FAFC;     /* slate-50 */

  /* Semantic Colors */
  --color-success: #10B981;           /* emerald-500 */
  --color-success-hover: #059669;     /* emerald-600 */
  --color-error: #EF4444;             /* red-500 */
  --color-error-hover: #DC2626;       /* red-600 */
  --color-warning: #F59E0B;           /* amber-500 */
  --color-info: #3B82F6;              /* blue-500 */

  /* Neutral (Tailwind slate) */
  --color-gray-50: #F8FAFC;
  --color-gray-100: #F1F5F9;
  --color-gray-200: #E2E8F0;
  --color-gray-300: #CBD5E1;
  --color-gray-400: #94A3B8;
  --color-gray-500: #64748B;
  --color-gray-600: #475569;
  --color-gray-700: #334155;
  --color-gray-800: #1E293B;
  --color-gray-900: #0F172A;
  --color-gray-950: #020617;

  /* Typography */
  --font-sans: 'Inter', system-ui, -apple-system, sans-serif;
  --font-mono: 'JetBrains Mono', 'Fira Code', monospace;

  /* Spacing (4px base) */
  --space-1: 0.25rem;  /* 4px */
  --space-2: 0.5rem;   /* 8px */
  --space-3: 0.75rem;  /* 12px */
  --space-4: 1rem;     /* 16px */
  --space-5: 1.25rem;  /* 20px */
  --space-6: 1.5rem;   /* 24px */
  --space-8: 2rem;     /* 32px */
  --space-10: 2.5rem;  /* 40px */
  --space-12: 3rem;    /* 48px */
  --space-16: 4rem;    /* 64px */

  /* Border Radius */
  --radius-sm: 0.25rem;   /* 4px */
  --radius-md: 0.5rem;    /* 8px */
  --radius-lg: 0.75rem;   /* 12px */
  --radius-xl: 1rem;      /* 16px */
  --radius-full: 9999px;

  /* Shadows */
  --shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1);
  --shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
  --shadow-xl: 0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1);

  /* Transitions */
  --transition-fast: 150ms ease-out;
  --transition-normal: 200ms ease-out;
  --transition-slow: 300ms ease-out;

  /* Z-Index Scale */
  --z-dropdown: 100;
  --z-sticky: 200;
  --z-modal-backdrop: 300;
  --z-modal: 400;
  --z-toast: 500;
  --z-tooltip: 600;
}

/* Dark Mode (optional - media query) */
@media (prefers-color-scheme: dark) {
  :root {
    --color-brand-surface: #0F172A;
    --color-gray-50: #020617;
    --color-gray-100: #0F172A;
    --color-gray-900: #F8FAFC;
    --color-gray-950: #FFFFFF;
  }
}
```

---

## Component Library Mapping

### Atomic Components (from `./uiux`)

| Component | File | Props | States | Notes |
|-----------|------|-------|--------|-------|
| **Button** | `Button.tsx` | `variant: primary\|secondary\|destructive\|ghost`, `size: sm\|md\|lg`, `loading: boolean`, `disabled: boolean`, `children`, `onClick` | default, hover, focus, disabled, loading | Full-width via `className` |
| **Input** | `Input.tsx` | `type`, `label`, `error`, `helperText`, `required`, `disabled`, `value`, `onChange`, `autoComplete` | default, focus, error, disabled | Label always visible |
| **Select** | `Select.tsx` | `options: {value, label}[]`, `placeholder`, `error`, `label`, `disabled`, `value`, `onChange` | default, focus, error, disabled | Native `<select>` styled |
| **Textarea** | `Textarea.tsx` | `label`, `error`, `helperText`, `rows`, `value`, `onChange` | default, focus, error, disabled | Auto-resize optional |
| **Checkbox** | `Checkbox.tsx` | `label`, `checked`, `onChange`, `disabled`, `indeterminate` | default, focus, checked, disabled | Custom styled |
| **RadioGroup** | `RadioGroup.tsx` | `options`, `label`, `value`, `onChange`, `orientation` | default, focus, checked | Horizontal/vertical |
| **Switch** | `Switch.tsx` | `label`, `checked`, `onChange`, `disabled` | default, focus, checked, disabled | Toggle style |
| **Modal** | `Modal.tsx` | `open`, `onClose`, `title`, `children`, `size: sm\|md\|lg\|xl`, `footer` | open, closing | Focus trap, ESC close |
| **Toast** | `Toast.tsx` / `useToast()` | `type: success\|error\|warning\|info`, `message`, `action?: {label, onClick}`, `duration` | visible, dismissing | Portal to body |
| **Tooltip** | `Tooltip.tsx` | `content`, `children`, `placement` | hidden, visible | Hover/focus trigger |
| **Badge** | `Badge.tsx` | `variant: success\|error\|warning\|info\|neutral`, `children`, `dot` | default | Status indicator |
| **Table** | `Table.tsx` | `columns`, `data`, `sortable`, `filterable`, `pagination`, `emptyState`, `rowActions` | loading, empty, sorted, filtered | Server-side pagination |
| **Pagination** | `Pagination.tsx` | `page`, `pageSize`, `total`, `onPageChange`, `onPageSizeChange` | default, disabled | Page size selector |
| **Avatar** | `Avatar.tsx` | `src`, `alt`, `fallback`, `size: sm\|md\|lg` | default, loading | Initials fallback |
| **Dropdown** | `Dropdown.tsx` | `trigger`, `items: {label, onClick, icon}[]`, `align` | open, closed | Portal, click outside close |
| **Tabs** | `Tabs.tsx` | `tabs: {id, label, content}[], defaultTab` | active, disabled | Keyboard navigation |
| **Breadcrumb** | `Breadcrumb.tsx` | `items: {label, href}[]` | default | Separator customizable |
| **Stepper** | `Stepper.tsx` | `steps: {label, description}[], currentStep` | default, completed | Vertical/horizontal |

---

### Molecular Components (Composed)

| Component | Composition | Used In |
|-----------|-------------|---------|
| **FormField** | Label + Input/Select + Error + Helper | All forms |
| **SearchInput** | Input + Clear Button + Debounce | Admin filters |
| **DateRangePicker** | Two Inputs (date) + Calendar Popover | Availability, Audit filters |
| **TimeRangePicker** | Two Selects (time) + Validation | Booking modal |
| **RoomCard** | Badge (capacity) + Text + Button | Room list sidebar |
| **CalendarCell** | Button + Badge + Tooltip | Availability grid |
| **BookingRow** | Table row + Status Badge + Action Dropdown | My Bookings, Admin Bookings |
| **AuditRow** | Table row (read-only) | Audit log |
| **RoomTableRow** | Inline Edit Form + Save/Cancel + Delete | Admin Rooms |
| **FilterBar** | SearchInput + Select + DateRangePicker | Admin lists |

---

### Organism Components (Page Sections)

| Component | Composition | Page |
|-----------|-------------|------|
| **LoginForm** | FormField (email) + FormField (password) + Button + Link | E1, A1 |
| **BookingModal** | Modal + FormFields (time) + Validation + Button | E4 |
| **CancelModal** | Modal + Booking Summary + Destructive Button | E7 |
| **AvailabilityCalendar** | CalendarGrid + RoomSidebar + MonthNav | E2/E3 |
| **CalendarGrid** | Table + CalendarHeader + CalendarRow[] + CalendarCell[] | E3 |
| **RoomSidebar** | RoomCard[] + Filter | E2 |
| **RoomCard** | Badge + Text + Button | E2 |
| **BookingTable** | Table + Pagination + RowActions | E5, A4 |
| **AdminRoomTable** | Table + InlineEdit + DeleteModal | A2 |
| **AddRoomModal** | Modal + FormFields | A3 |
| **BusinessHoursForm** | FormFields (timezone, days, times) | A6 |

---

## Design Token Usage in Components

### Button Variants
```tsx
// Primary
bg-[var(--color-brand-primary)] text-white hover:bg-[var(--color-brand-primary-hover)]
focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2

// Secondary
border border-[var(--color-gray-300)] text-[var(--color-gray-700)] 
hover:bg-[var(--color-gray-100)] focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]

// Destructive
bg-[var(--color-error)] text-white hover:bg-[var(--color-error-hover)]
focus-visible:ring-2 focus-visible:ring-[var(--color-error)]

// Ghost
text-[var(--color-gray-600)] hover:bg-[var(--color-gray-100)] 
focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)]
```

### Input States
```tsx
// Default
border-[var(--color-gray-300)] bg-white

// Focus
focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-brand-primary)] focus-visible:ring-offset-2

// Error
border-[var(--color-error)] focus-visible:ring-[var(--color-error)]

// Disabled
bg-[var(--color-gray-100)] text-[var(--color-gray-500)] cursor-not-allowed
```

### Modal Overlay
```tsx
// Backdrop
fixed inset-0 bg-black/50 backdrop-blur-sm z-[var(--z-modal-backdrop)]
animate-fade-in

// Container
fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 
w-full max-w-md rounded-[var(--radius-xl)] bg-white shadow-[var(--shadow-xl)] 
z-[var(--z-modal)] animate-scale-in
```

### Toast Portal
```tsx
// Container
fixed top-4 right-4 z-[var(--z-toast)] flex flex-col gap-2

// Toast Item
flex items-center gap-3 px-4 py-3 rounded-[var(--radius-lg)] shadow-[var(--shadow-lg)]
border-l-4 animate-slide-in-right

// Variants
success: border-l-[var(--color-success)] bg-white
error:   border-l-[var(--color-error)] bg-white
warning: border-l-[var(--color-warning)] bg-white
info:    border-l-[var(--color-info)] bg-white
```

---

## Component API Examples

### Button
```tsx
interface ButtonProps {
  variant: 'primary' | 'secondary' | 'destructive' | 'ghost';
  size: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
}
```

### Input
```tsx
interface InputProps {
  label: string;
  type?: 'text' | 'email' | 'password' | 'number';
  error?: string;
  helperText?: string;
  required?: boolean;
  disabled?: boolean;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  className?: string;
}
```

### Modal
```tsx
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
  closeOnOverlayClick?: boolean;
  closeOnEscape?: boolean;
}
```

### Table
```tsx
interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  sortable?: boolean;
  filterable?: boolean;
  width?: string;
}

interface TableProps<T> {
  columns: Column<T>[];
  data: T[];
  loading?: boolean;
  emptyState?: React.ReactNode;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    onPageChange: (page: number) => void;
    onPageSizeChange: (size: number) => void;
  };
  sort?: { key: string; direction: 'asc' | 'desc' };
  onSort?: (key: string) => void;
  rowActions?: (row: T) => React.ReactNode;
  getRowKey: (row: T) => string;
}
```

---

## Icon System

**Library**: `lucide-react` (from `./uiux`)

**Common Icons**:
```tsx
import {
  Calendar,           // Date, availability
  Clock,              // Time
  Building2,          // Room, location
  Users,              // Capacity, users
  Plus,               // Add room/booking
  Edit,               // Inline edit
  Trash2,             // Delete/deactivate
  X,                  // Close modal
  ChevronLeft,        // Month nav
  ChevronRight,       // Month nav
  Check,              // Success
  AlertCircle,        // Error
  AlertTriangle,      // Warning
  Info,               // Info
  Search,             // Search/filter
  Filter,             // Filter
  Download,           // Export
  Settings,           // Admin config
  Shield,             // Admin/auth
  LogIn,              // Login
  LogOut,             // Logout
  Home,               // Dashboard
  CalendarDays,       // Calendar view
  Grid,               // Table view
  List,               // List view
  Eye,                // View detail
  EyeOff,             // Hide
  Copy,               // Copy booking ID
  Link,               // External link
  Mail,               // Email
  Lock,               // Password
  Unlock,             // Unlock
  RotateCcw,          // Refresh/refresh token
  ArrowUpDown,        // Sort
  ChevronUp,          // Sort asc
  ChevronDown,        // Sort desc
  MoreHorizontal,     // Row actions
  Minus,              // Decrease
  PlusCircle,         // Add
} from 'lucide-react';
```

**Icon Sizes**:
```tsx
// Inline (buttons, inputs)
className="w-4 h-4"  // 16px

// Standalone (card, empty state)
className="w-6 h-6"  // 24px

// Large (hero, empty state illustration)
className="w-12 h-12" // 48px
```

---

## Responsive Utilities (Tailwind)

```tsx
// Breakpoints (from design tokens)
const screens = {
  md: '1024px',   // Tablet landscape / small desktop
  lg: '1440px',   // Standard desktop
  xl: '1920px',   // Large desktop
}

// Usage in components
<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
  {/* Room cards */}
</div>

// Calendar grid
<div className="overflow-x-auto md:overflow-visible">
  <table className="min-w-full md:min-w-0">
    {/* Calendar cells */}
  </table>
</div>

// Admin tables
<div className="overflow-x-auto">
  <Table ... />
</div>

// Modal responsive
<Modal size="md" className="max-w-[90vw] md:max-w-md lg:max-w-lg xl:max-w-xl">
```

---

## Dark Mode Support (Optional)

```css
/* global.css additions */
@media (prefers-color-scheme: dark) {
  :root {
    --color-brand-surface: #0F172A;
    --color-gray-50: #020617;
    --color-gray-100: #0F172A;
    --color-gray-200: #1E293B;
    --color-gray-300: #334155;
    --color-gray-400: #475569;
    --color-gray-500: #64748B;
    --color-gray-600: #94A3B8;
    --color-gray-700: #CBD5E1;
    --color-gray-800: #E2E8F0;
    --color-gray-900: #F1F5F9;
    --color-gray-950: #F8FAFC;
  }
  
  /* Adjust shadows for dark mode */
  --shadow-sm: 0 1px 2px 0 rgb(0 0 0 / 0.3);
  --shadow-md: 0 4px 6px -1px rgb(0 0 0 / 0.4), 0 2px 4px -2px rgb(0 0 0 / 0.3);
  --shadow-lg: 0 10px 15px -3px rgb(0 0 0 / 0.4), 0 4px 6px -4px rgb(0 0 0 / 0.3);
  --shadow-xl: 0 20px 25px -5px rgb(0 0 0 / 0.4), 0 8px 10px -6px rgb(0 0 0 / 0.3);
}
```

---

## Theme Provider (React Context)

```tsx
// ThemeProvider.tsx
interface ThemeContextValue {
  theme: 'light' | 'dark' | 'system';
  setTheme: (theme: 'light' | 'dark' | 'system') => void;
  resolvedTheme: 'light' | 'dark';
}

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'light' | 'dark' | 'system'>('system');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  
  useEffect(() => {
    const root = document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    
    const resolve = () => {
      const isDark = theme === 'dark' || (theme === 'system' && mediaQuery.matches);
      setResolvedTheme(isDark ? 'dark' : 'light');
      root.classList.toggle('dark', isDark);
    };
    
    resolve();
    mediaQuery.addEventListener('change', resolve);
    return () => mediaQuery.removeEventListener('change', resolve);
  }, [theme]);
  
  return (
    <ThemeContext.Provider value={{ theme, setTheme, resolvedTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};
```

---

## Accessibility Integration

| Token | WCAG Requirement | Implementation |
|-------|------------------|----------------|
| `--color-brand-primary` | 1.4.3 Contrast (4.5:1) | Verify against white/light backgrounds |
| `--color-error` | 1.4.3 Contrast | Verify error text on white |
| `--color-success` | 1.4.3 Contrast | Verify success text on white |
| `--shadow-md` | 2.4.7 Focus Visible | Focus rings use brand primary |
| `--transition-fast` | 2.3.3 Animation | Respect `prefers-reduced-motion` |
| Font sizes (rem) | 1.4.4 Resize Text | All text scales with browser zoom |

---

## Component Testing Checklist

| Component | Unit Tests | Integration Tests | A11y Tests |
|-----------|------------|-------------------|------------|
| Button | Variants, states, loading | Form submit, modal actions | Keyboard, screen reader |
| Input | Validation, error display | Form integration | Label association, ARIA |
| Modal | Focus trap, ESC close | Nested modals | Focus restore, ARIA |
| Toast | Auto-dismiss, action | Multiple stacking | Live region |
| Table | Sort, pagination, actions | Server data, loading | Keyboard nav, headers |
| CalendarCell | States, keyboard | Month nav, booking | Grid navigation |

---

## Design Handoff Checklist

- [ ] All design tokens defined in `tailwind.config.js` + CSS variables
- [ ] Component library built in `./uiux/components` with Storybook stories
- [ ] Icon set imported and sized consistently
- [ ] Responsive breakpoints tested at 1024/1440/1920
- [ ] Dark mode variables defined (optional)
- [ ] Focus visible styles meet WCAG 2.4.7
- [ ] Color contrast verified for all token combinations
- [ ] Animation respects `prefers-reduced-motion`
- [ ] Toast portal mounted at app root
- [ ] Modal portal mounted at app root