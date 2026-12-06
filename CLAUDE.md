# CLAUDE.md

Guidance for working in this repository. User-facing text in the panel is German.

## What this is

TwitchPanel: an internal admin panel for a Twitch chat-monitoring bot. Next.js (App Router, React 19,
TypeScript, Tailwind v4), MariaDB through Drizzle ORM, npm. The bot writes the Twitch tables
(`channels`, `messages`, `events`, `moderation_actions`, `users`); the panel owns the `admin_*` tables.

## Commands

| Command                           | Purpose                                               |
| --------------------------------- | ----------------------------------------------------- |
| `npm run dev`                     | Dev server (port 3000)                                |
| `npm run typecheck`               | `tsc --noEmit`                                        |
| `npm test`                        | Vitest (`src/**/*.test.ts`)                           |
| `npm run migrate`                 | Apply pending `sql/*.sql` (`-- --status`, `-- --baseline`) |
| `npm run seed`                    | Default roles and the first superadmin                |
| `npm run seed:demo`               | Fake chat data, **local Docker DB only**              |
| `docker compose up -d --build`    | Local stack: MariaDB + the panel on :3000             |

CI runs typecheck, tests and the production build. Run typecheck and tests before committing.

## Databases: do not touch the real one

`.env` may point at the real bot database (an SSH tunnel on `127.0.0.1:13306`). Never run `migrate`,
`seed` or `seed:demo` against it unless the user explicitly asks. The local Docker stack uses
`127.0.0.1:13307` (root / `local-root`, database `twitch_panel`); pass those values as environment
variables on the command line instead of editing `.env`. `seed:demo` refuses anything but a local host.
`DEMO_SCALE=60` produces roughly 460k messages for load checks.

`scripts/migrate.mjs` is plain JavaScript on purpose: the production image has no `tsx`, only `sql/` and this runner,
so `npm run migrate` works inside the container (`--status` is read-only). Do not turn it back into TypeScript.

Schema changes are plain SQL files in `sql/`, numbered and applied in order by `npm run migrate`.
Write them idempotently (`IF NOT EXISTS` / `IF EXISTS`). A new table also needs its Drizzle definition in
`src/lib/db/schema/auth.ts`. `sql/` is mounted into the Docker database on its first start.
The panel tables have no foreign keys to `admin_users`: clean them up in `deleteAccountAction`.

## Authorization: every entry point needs a guard

- Pages call `requirePermission(...)` / `requireAnyPermission([...])`; the `(panel)` layout already calls
  `requireSession()`.
- Server Actions call `assertPermission(...)` or `assertAuthenticated()` (usually through a local
  `guard()` wrapper). Pages and actions never trust the client.
- `src/lib/auth/guard-coverage.test.ts` fails if an action or panel page lacks a guard. Fix the code, not the test.
- New permissions go in `src/lib/auth/permissions.ts` (catalog, `requires`, default roles) and, for a new
  page, in `src/lib/navigation.ts`. `permissions.test.ts` checks the catalog stays consistent.
- Check a permission in UI code with `hasPermission(session.user.permissions, ...)`.

## Conventions and gotchas

- Server Actions are `"use server"` files: every export must be an async function. Pure logic that needs
  tests lives next to them in a plain module (`alert-triage.ts`, `saved-views.ts`, `risk.ts`, ...).
- Write a Vitest test for pure logic; DB-bound code is checked against the Docker stack.
- Zod is v4: `z.enum(values, { message })`, not `errorMap`.
- `unstable_cache` stores JSON: revive `Date`s after reading (see `getSpamSuspects`). It does not work
  outside Next, so scripts cannot call cached queries.
- Several files use CRLF line endings. Multi-line string replacement through shell scripts silently
  misses; use the editor tools and verify the change landed.
- Existing code comments are German; commit messages and new code identifiers are English.
- The statement timeout is 15 s (`src/lib/db/index.ts`). Prefer indexed ranges and cache heavy aggregates.
- Health: `/api/health` is liveness only (no DB, used by the Docker `HEALTHCHECK`);
  `/api/health/ready` also checks the database (for monitoring).
- Web Push (`src/lib/push.ts`, `push-server.ts`, `public/sw.js`): off unless `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
  `VAPID_SUBJECT` are set (`npm run genkeys`). The server sends only to push-service hosts on an allowlist
  (SSRF protection); keep that check when touching subscriptions. `web-push` 4 is ESM-only: use named imports.
  `tsc` does not catch import-shape errors for it; run `npm run build` or the Docker build.
- 2FA, trusted devices and login lockout are security-sensitive. Change them with tests and read
  `docs/superpowers/specs/2026-08-09-trusted-devices-design.md` first.

## Local login

The seeded local admin is `admin` with the password given in `SEED_ADMIN_PASSWORD` when seeding.
`docker-compose.yml` turns `ENFORCE_2FA` and `ENFORCE_TWITCH_LINK` off for local use only.
