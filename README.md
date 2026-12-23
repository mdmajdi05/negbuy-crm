# ERP Central Monorepo (HRMS · CMS · CRM)

Clean modular workspace with separate `frontend/` and `backend/` folders.

## Structure

```text
CRM/
├── frontend/                   # Next.js 16 + React 19 + RTK Query + Tailwind CSS 4
│   ├── scripts/next-run.mjs    # Automatic SWC WASM + Webpack fallback on Windows
│   └── src/
│       ├── app/                # (auth) and (protected) App Router pages
│       ├── components/         # UI primitives and layout shell
│       ├── features/           # Domain-isolated modules (auth, crm, cms, admin, profile)
│       ├── lib/                # Module registry, permissions, formatting
│       ├── store/              # Redux store, axiosBaseQuery, baseApi, uiSlice
│       └── types/              # Shared API types
├── backend/                    # Express + TypeScript modular MVC API (port 4000)
│   ├── data/db.json            # Auto-created file-backed database
│   └── src/
│       ├── config/             # env, db, corsOptions, allowedOrigins
│       ├── controller/         # auth, users, crm/*, cms/* controllers
│       ├── middleware/         # auth, module guards, errorHandler
│       ├── models/             # user, crm/*, cms/* TypeScript models
│       ├── routes/             # index, auth, users, crm/*, cms/* routers
│       ├── services/           # seedSuperAdmin.ts
│       ├── utils/              # hash, paginate
│       └── server.ts           # Express app entry point
└── scripts/
    └── dev.mjs                 # Starts both backend (4000) and frontend (3000)
```

## Quick Start

```powershell
pnpm install
npm run dev
```

- **Frontend:** `http://localhost:3000`
- **Backend:** `http://localhost:4000`

### Initial Super Admin (`.env`)
- **Email:** `admin@erp.local`
- **Password:** `Admin@1234`
- Create additional Admins, Team Leaders, and Members from **User Management** (`/admin/users`).
