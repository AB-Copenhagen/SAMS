# Tasks — gh-138: Short links and QR codes

Spec: `.dmx/jobs/gh-138/spec.md` (all 5 Q&A answered)

## Phase 1 — Data model & migration

- [x] Add `ShortLink` model to `prisma/schema.prisma`: `id` (cuid), `code` (unique), `targetUrl`, `createdBy`, `createdAt` (default now), `expiresAt` (nullable), `revokedAt` (nullable); index on `code`.
- [x] Add `ShortLinkClick` model mirroring `ShareEvent`'s shape: `id` (cuid), `shortLinkId` (FK, cascade delete), `ipHash` (nullable), `userAgent` (nullable), `createdAt` (default now); index on `[shortLinkId, createdAt]`.
- [x] One-shot admin migration route `app/api/system/migrate-short-link/route.ts`, following the existing convention in `app/api/system/migrate-playlist` / `migrate-share-event` (raw SQL `CREATE TABLE IF NOT EXISTS` + indexes, admin-secret gated, idempotent).
- [ ] Call the migration route once post-deploy against the live DB and confirm both tables exist — same sandbox limitation noted for gh-123/gh-128 in `.dmx/techContext.md`: this environment has no live Prisma connection to verify against, only `tsc`/`vitest` here.

## Phase 2 — Core logic & redirect

- [x] New `lib/short-links.ts`: code generation (same base62/slice contract as `generateShareToken()` in `lib/collections.ts:13`, 8-char codes), `createShortLink` (retries on rare code collision via Prisma `P2002`), `revokeShortLink`, `getShortLinkById`, `getActiveShortLinkByCode`, `recordShortLinkClick` (best-effort, mirrors `logShareEvent` in `lib/share-analytics.ts`), `getShortLinkClickStats`.
- [x] Redirect route `app/l/[code]/route.ts`: look up the code, 404 if missing/revoked/expired, record a click, 302 to `targetUrl`.
- [x] `app/api/short-links/route.ts` (list + create, validates `targetUrl` is http(s)) and `app/api/short-links/[id]/route.ts` (get + revoke), gated with `hasPermission(user, 'media', 'edit')` per `app/api/playlists/route.ts:18`.
- [x] Unit tests (`lib/short-links.test.ts`) for the pure logic — code format and `isShortLinkActive`'s expiry/revoked predicate — matching this repo's existing convention (`lib/playlists.test.ts`) of only unit-testing pure functions, not Prisma-backed ones, in this sandbox.

## Phase 3 — QR codes

- [x] Added `qrcode@^1.5.4` + `@types/qrcode@^1.5.6` (developer picked `qrcode` over `qrcode-generator`). `npm audit --omit=dev --omit=peer --omit=optional --audit-level=high` (the CI check) stays clean; the pre-existing `effect`/`prisma` dev-only advisory is unrelated and already known (see techContext.md).
- [x] `app/api/short-links/[id]/qr/route.ts`: server-generated downloadable PNG QR code encoding the short link's full URL (`getShortLinkUrl` in `lib/short-links.ts`, same base-URL fallback as `lib/embed-security.ts`/`app/api/oembed/route.ts`), gated with `hasPermission(user, 'media', 'view')`. Smoke-tested directly (`QRCode.toBuffer`) — produces a valid PNG.

## Phase 4 — Admin UI

- [x] `app/short-links/page.tsx`: list view (`NewShortLinkForm` create modal, table of links with status/click count/created date), following `app/playlists/page.tsx`'s shape.
- [x] `app/short-links/[id]/page.tsx`: detail view — target URL, `ShortLinkPanel` (copy link, QR download, revoke; mirrors `EmbedPanel`), reporting (total clicks + last-14-days `BarChart`, bucketed by `getShortLinkDailyClicks`).
- [x] Added a "Short links" nav entry in `components/NavLinks.tsx` right after Playlists.
- [ ] Manual QA pass (create, click-through redirect, revoke, expired-link behavior, QR download, reporting view) — needs a real deploy with a working DB connection; this sandbox's `next build` fails at page-data-collection for an unrelated pre-existing route (`/api/assets/[id]/hls/[...path]`) because `TURSO_DATABASE_URL` isn't loaded from `.env` here (only `.env.local`). Verified instead via `tsc --noEmit` (clean) and the full `vitest` suite (83 passed) — same sandbox-limitation pattern noted for gh-123/gh-128 in `.dmx/techContext.md`.
