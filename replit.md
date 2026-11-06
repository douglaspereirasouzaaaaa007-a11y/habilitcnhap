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
- The user authorized a fresh development database. Its tables are defined in `lib/db/src/schema/cnh.ts`; `pnpm --filter @workspace/db run push` applies the development schema. PostgreSQL's `pgcrypto` extension is required for the existing password hashing.
- On an empty database, set the secret `ADMIN_INITIAL_PASSWORD` (12–72 UTF-8 bytes) and restart the API to create username `admin`. The initial password never overwrites existing administrators. At first login, choose a 4–6 digit PIN. Admin login: `/admin-secreto-cnh-m3tr4lh4`.
- Owner-authorized production password recovery: configure `ADMIN_RESET_PASSWORD` securely plus a new UUID in production-only `ADMIN_PASSWORD_RESET_ID`, then publish. The production process applies the reset only once per request, records its receipt on the administrator, preserves the PIN, and invalidates existing password-bound sessions. Subsequent restarts do not restore the recovery password over later password changes. Never replace production data with Preview data to reset a password; development and production credentials are independent.
- Existing accounts, documents, and uploads were not included in the import. Restore them with an existing compatible JSON backup if available.
- Backup actions are `export_backup` and `import_backup` on the authenticated admin API. Version 4 exports all driver fields, original PDFs, images, hashes, and the saved crop template. Admin passwords and integration secrets are deliberately not backed up.
- Restore validates first and commits atomically, skips existing CPFs/logins without modifying them, preserves identifiers and credentials, and rejects incomplete records. Version 3 backups with original PDFs can regenerate missing images. The UI supports JSON files up to 35 MB and warns that backups contain sensitive data.
- Verify with `scripts/node_modules/.bin/tsx --test artifacts/api-server/src/lib/backups*.test.ts`; these tests use isolated temporary tables and never modify real records.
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
