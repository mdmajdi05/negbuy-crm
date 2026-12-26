# ERP Workspace — Modular CRM & CMS Platform

A full-stack, modular **ERP Workspace** built with **Next.js (App Router)**, **Express 5**, and **MongoDB**, designed to manage multiple websites (CMS) alongside inbound customer enquiries, quotations, and team workflows (CRM).

---

## 1. Tech Stack & Libraries Used

### Root (`package.json`)
| Package | Version | Purpose |
| :--- | :--- | :--- |
| `@biomejs/biome` | `^2.6.11` | Code formatter and linter |
| Node.js (`scripts/dev.mjs`) | — | Starts both `backend` (port `4000`) and `frontend` (port `3000`) concurrently via `npm run dev` |

### Frontend (`frontend/package.json`)
| Library | Version | Purpose |
| :--- | :--- | :--- |
| `next` | `^16.5.2` | React framework (App Router, API proxy rewrites, SSR/client routing) |
| `react` / `react-dom` | `^19.3.1` | UI rendering library |
| `typescript` | `^7.0.2` | Static type checking (`npm run typecheck`) |
| `tailwindcss` / `@tailwindcss/postcss` | `^4.3.5` | Utility-first CSS styling |
| `@reduxjs/toolkit` | `^2.16.0` | Global UI state (`uiSlice`) and RTK Query API caching/invalidation (`baseApi`, `crmApi`, `cmsApi`, `authApi`, `usersApi`, `profileApi`) |
| `react-redux` | `^9.3.1` | React bindings for Redux store |
| `axios` | `^1.22.0` | HTTP client used inside `axiosBaseQuery` for RTK Query requests with cookies (`withCredentials: true`) |
| `react-hook-form` | `^7.93.0` | Form state management & validation |
| `@hookform/resolvers` | `^7.0.20` | Connects `zod` schemas to `react-hook-form` |
| `zod` | `^4.6.7` | Runtime schema validation for login, leads, templates, users, and CMS forms |
| `lucide-react` | `^1.93.0` | Icon library across sidebar, dashboard, tables, and modals |
| `@next/swc-wasm-nodejs` | `16.5.2` | WebAssembly SWC fallback for Next.js when native `.node` binary is blocked by Windows Application Control |
| `vitest` | `^5.1.2` | Unit & component test runner |
| `@testing-library/react` / `jest-dom` / `jsdom` | `^16.3.0` / `^6.6.3` / `^26.1.0` | DOM testing utilities for UI components |
| `@playwright/test` | `^1.66.0` | End-to-end browser testing setup |

### Backend (`backend/package.json`)
| Library | Version | Purpose |
| :--- | :--- | :--- |
| `express` | `^5.1.0` | REST API server (`/api/v1/*`) with `express.json({ limit: "10mb" })` |
| `mongoose` | `^9.13.5` | MongoDB ODM (schemas, models, queries, indexing) |
| `cookie-parser` | `^1.4.7` | Parses HTTP-only session cookies for authentication |
| `nodemailer` | `^10.6.10` | Outbound SMTP email sending (replies, template emails, CC/BCC, file attachments) |
| `imapflow` | `^2.15.1` | Inbound IMAP client polling `INBOX` every 30 seconds for new customer emails & bounce notices |
| `mailparser` | `^3.15.7` | Parses raw MIME emails (sender, recipients, subject, HTML/text body, `In-Reply-To`, `messageId`) |
| `typescript` | `^5.8.3` | Backend type checking (`tsc --noEmit`) |

---

## 2. Project Folder Structure

```text
CRM/
├── package.json                     # Workspace scripts (dev, typecheck, test, build)
├── scripts/dev.mjs                  # Runs backend + frontend together
│
├── backend/
│   ├── .env                         # Runtime environment variables (MongoDB, SMTP/IMAP, Super Admin)
│   ├── .env.example                 # Template for backend environment variables
│   ├── package.json
│   └── src/
│       ├── server.ts                # Express app entry, middleware, MongoDB connection, IMAP polling
│       ├── config/
│       │   ├── env.ts               # Typed env loader
│       │   ├── db.ts                # Mongoose connection helper
│       │   ├── allowedOrigins.ts    # Allowed CORS origins
│       │   └── corsOptions.ts       # CORS configuration
│       ├── middleware/
│       │   ├── auth.ts              # Cookie session verification, requireAuth, requireModule
│       │   └── errorHandler.ts      # 404 + centralized JSON error handler
│       ├── models/
│       │   ├── user.model.ts        # User (role, department, teamId, modules, auth)
│       │   ├── crm/
│       │   │   ├── email.model.ts   # Email, replies[], assignmentHistory[], replyStatus, leadStatus
│       │   │   ├── team.model.ts    # Team (department, leaderId, memberIds)
│       │   │   └── task.model.ts    # Task (title, priority, status, assigneeId, emailId)
│       │   └── cms/
│       │       └── cms.model.ts     # Website (with salesLeaderId/purchaseLeaderId), PageSeo, Product, Category, Brand, Blog, Contact, Mailbox
│       ├── controller/
│       │   ├── auth.controller.ts   # Login, logout, me, password reset/OTP flows
│       │   ├── users.controller.ts  # Strict RBAC user creation & listing
│       │   ├── public.controller.ts # Public website enquiry endpoint (POST /api/v1/public/enquiries)
│       │   ├── crm/
│       │   │   ├── dashboard.controller.ts  # CRM stats + website list + domain auto-routing
│       │   │   ├── emails.controller.ts     # Email list/detail, triage, bulk assign, SMTP reply/templates, IMAP sync
│       │   │   ├── teams.controller.ts      # Teams CRUD & member management
│       │   │   └── tasks.controller.ts      # Tasks & email templates
│       │   └── cms/
│       │       ├── websites.controller.ts   # Website CRUD
│       │       ├── catalog.controller.ts    # Products, Categories, Shared Brands
│       │       └── content.controller.ts    # Blogs, Page SEO, Contacts & Mailboxes
│       ├── routes/
│       │   ├── index.ts             # Mounts /auth, /users, /crm, /cms, /public
│       │   ├── auth.routes.ts
│       │   ├── users.routes.ts
│       │   ├── public.routes.ts
│       │   ├── crm/crm.routes.ts
│       │   └── cms/cms.routes.ts
│       ├── services/
│       │   ├── seedSuperAdmin.ts    # Initial Super Admin seeding helper
│       │   ├── mailer.ts            # Nodemailer SMTP transport (text, CC/BCC, replyTo, attachments)
│       │   └── imapSync.ts          # ImapFlow + mailparser sync, bounce detection, domain auto-routing
│       └── utils/
│           ├── hash.ts              # Password hashing helper
│           └── paginate.ts          # Pagination & MongoDB _id -> id DTO mapper
│
└── frontend/
    ├── next.config.ts               # Next.js config + /api/v1 proxy rewrite to backend
    ├── package.json
    └── src/
        ├── proxy.ts                 # Route/cookie guard middleware
        ├── app/
        │   ├── globals.css
        │   ├── layout.tsx
        │   ├── (auth)/              # login, forgot-password, set-password, verify-otp
        │   └── (protected)/
        │       ├── page.tsx         # Module Catalog home
        │       ├── profile/page.tsx # Current user profile
        │       ├── admin/users/page.tsx       # User Management
        │       ├── hrms/page.tsx              # HRMS (coming soon placeholder)
        │       ├── crm/
        │       │   ├── dashboard/page.tsx     # CRM Overview (KPIs, charts, website breakdown)
        │       │   ├── emails/page.tsx        # Emails & Leads (filters, Domain Routing, bulk Send)
        │       │   ├── emails/[id]/page.tsx   # Email detail, sandboxed HTML viewer, reply thread, pipeline
        │       │   ├── teams/page.tsx         # Teams list
        │       │   ├── teams/[id]/page.tsx    # Team detail & members
        │       │   ├── team-leaders/page.tsx  # Team Leaders management
        │       │   ├── team-members/page.tsx  # Team Members management
        │       │   ├── templates/page.tsx     # Email Templates + Send modal (Website, CC/BCC, Attachments)
        │       │   └── tasks/page.tsx         # Tasks board/list
        │       └── cms/
        │           ├── brands/page.tsx        # Shared Brands
        │           └── websites/
        │               ├── page.tsx           # All Websites
        │               └── [id]/              # products, categories, blogs, pages (SEO), contacts & mailboxes, settings
        ├── components/
        │   ├── layout/              # ProtectedShell, Sidebar (collapsible + accordion), Topbar, ModuleSwitcher, AccessDenied
        │   └── ui/                  # Badge, Button, Card, ConfirmDialog, Input, Modal, Pagination, Select, States, Table, Textarea, Toast
        ├── features/                # RTK Query API slices (auth, admin, crm, cms, profile)
        ├── lib/                     # permissions, modules, format, formErrors, useToast
        ├── store/                   # Redux store, baseApi, axiosBaseQuery, uiSlice
        └── types/api.ts             # Shared TypeScript interfaces
```

---

## 3. Implemented Features

### Role-Based Access Control (RBAC) & Module Isolation
- **Strict Role Hierarchy**:
  - `SUPER_ADMIN` → creates `ADMIN` accounts and assigns `CRM` / `CMS` modules.
  - `ADMIN` (with CRM access) → creates `TEAM_LEADER` (and `MEMBER`) accounts under `SALES` or `PURCHASE`.
  - `TEAM_LEADER` → creates `MEMBER` accounts inside their own department and team.
  - `MEMBER` → cannot create users; only views work assigned to them.
- **Module-Isolated Navigation**: Switching between **CRM**, **CMS**, and **Module Catalog** updates the sidebar so only the active module's navigation is shown.
- **Collapsible Accordion Sidebar**: Desktop sidebar collapses between `256px` and `72px` icon rail, and opening one dropdown automatically closes others.

### CRM Features
- **Overview Dashboard (`/crm/dashboard`)**:
  - Interactive KPI cards (`Total Leads`, `Total Enquiries`, `Active Teams`, `Open Tasks`, `Unassigned Emails`, `Valid Emails`, `Spam Filtered`) with click-through links.
  - `Leads & Enquiries per Day` bar chart, `Leads by Pipeline Stage` donut chart, and clickable `Volume per Website` breakdown.
- **Emails & Leads (`/crm/emails` & `/crm/emails/[id]`)**:
  - **Website Column & Compact Filter Bar**: Shows which website (`websiteDomain`) each email came from, with primary filters (`Search`, `Website`, `Status`, `Reply Status`) + expandable `More` filters (`Category`, `Department`, `Team`, `From Date`, `To Date`).
  - **Triage & Reply Status**: Mark emails `VALID` (green), `SPAM` (red), or `UNREVIEWED`. Tracks **`Reply Status`** (`PENDING`, `SENT`, `REJECTED`) automatically on SMTP send and IMAP bounce detection (`Delivery Status Notification (Failure)`).
  - **2-Level Assignment & Single `Send` Action**: `SUPER_ADMIN` / `ADMIN` assign emails to **Team Leaders**; `TEAM_LEADER` users only see emails assigned to them/their team and assign them to their **Team Members**.
  - **Department-Wise Domain Auto-Routing**: Admins can assign each website's **SALES** and **PURCHASE** Team Leaders once via **Domain Routing**, automatically routing existing unassigned emails and all future incoming emails/enquiries for that domain.
  - **Manual Lead Capture**: Log phone or in-person leads directly into CRM.
- **Email Templates (`/crm/templates`)**:
  - Live variable preview (`contactName`, `partNumber`, `nsn`, `quantity`), copy to clipboard, and **Send** modal with **Website** selection, **CC / BCC**, and **File Attachments** (up to 5 files / 5 MB) sent via `nodemailer`.
- **Teams, Leaders, Members & Tasks**: Manage departments (`SALES` / `PURCHASE`), team rosters, and follow-up tasks linked to enquiries.

### CMS Features
- **Multi-Website Management (`/cms/websites`)**: Manage multiple domains, site settings, SEO metadata (`Page SEO`), `Products`, `Categories`, `Shared Brands`, `Blogs`, and `Social, Contacts & Inbound Mailboxes` (`SALES` / `PURCHASE`).

### Email & Enquiry Flow
- **Inbound**: `imapSync.ts` polls Gmail/IMAP every 30s (or via **Sync Inbox**), matches the `To:` address against active CMS `Mailbox` records, detects bounces to mark `replyStatus = "REJECTED"`, and auto-routes new enquiries to the website's `SALES` or `PURCHASE` Team Leader.
- **Public Website Form**: `POST /api/v1/public/enquiries` accepts `{ domain, name, email, subject, message, department }` and saves + auto-routes the enquiry into CRM.
- **Outbound**: `mailer.ts` dispatches replies and templates via SMTP with the website's mailbox as `Reply-To`.

---

## 4. Environment Configuration (`backend/.env`)

```env
PORT=4000
MONGODB_URI=mongodb://127.0.0.1:27017/erp_crm
SUPER_ADMIN_EMAIL=admin@erp.local
SUPER_ADMIN_PASSWORD=Admin@1234

SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your-email@gmail.com
SMTP_FROM=AllCompo Sales <your-email@gmail.com>
APP_PASSWORD=your-16-char-app-password

IMAP_HOST=imap.gmail.com
IMAP_PORT=993
```

---

## 5. Commands

Run from the root `c:\Users\Tanya Singh\Desktop\CRM` directory:

- **Start Frontend + Backend**: `npm run dev` (`http://localhost:3000` & `http://localhost:4000`)
- **Typecheck (Frontend + Backend)**: `npm run typecheck`
- **Run Unit Tests (Vitest)**: `npm run test`
- **Production Build (Frontend)**: `npm run build`
