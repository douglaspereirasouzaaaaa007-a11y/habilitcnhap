# CNH Digital

Imported React/Vite app with an Express/PostgreSQL backend and Capacitor Android project.

## Run & Operate

- `pnpm install --frozen-lockfile` — install the workspace dependencies.
- Start `artifacts/cnh-digital: web` in Replit Workflows — frontend at `/`; the workflow supplies `PORT` and `BASE_PATH`.
- Start `artifacts/api-server: API Server` in Replit Workflows — backend at `/api` on port 8080.
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- Required secrets: `DATABASE_URL` and `SESSION_SECRET` (at least 32 characters).
- Setup blocker: the imported development database is empty and the repository contains no base SQL schema for `cnh_users` or `admin_users`. The API builds but cannot start until the original schema is supplied or a fresh development schema is explicitly requested. The Drizzle schema is empty, so `db push` does not create these tables.
- The frontend landing page is available independently; login and data features require the backend. Existing accounts, documents, and uploads were not included in the import.
- Do not point this copy at an existing production database without confirming the target: the imported API performs schema and data updates on startup.
- Android builds retain their existing configuration; this setup does not replace the published backend or build an APK.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
