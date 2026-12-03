---
ticket: gh-138
branch: feature-gh-138-add-short-links-and-qr-codes-with-a
summary: Add short links and QR codes with a custom domain and analytics
ticketing: github-issues
---

# Add short links and QR codes with a custom domain and analytics

**Ticket:** [#138](https://github.com/AB-Copenhagen/SAMS/issues/138)
**Type:** feature
**Branch:** feature-gh-138-add-short-links-and-qr-codes-with-a

---

## Context

AB Copenhagen currently has no first-party way to create trackable short links for marketing/press use (social posts, print materials, press kits, in-stadium signage) — staff either use a generic 3rd-party shortener (no control over branding, data residency, or usage analytics) or share long raw URLs. media.ab.dk already issues tokenized, revocable links for shares/embeds/playlists (gh-123/gh-128) and already tracks click/view events (`ShareEvent`), so a native short-link + QR code service that reuses those same patterns is a natural extension — "enterprise bit.ly" scoped to AB's own needs, not a general-purpose public SaaS product.

## Scope

- A `ShortLink` entity: target URL, short code, creator, created/expiry timestamps, active/revoked state
- Click tracking per short link (count + enough detail for a basic usage report)
- A redirect mechanism that resolves a short link and sends the visitor to its target URL
- Server-generated, downloadable QR codes for any active short link
- A self-serve admin UI: create/list/revoke short links, following the Collections/Playlists list+detail precedent
- A reporting view per short link: at minimum total clicks and a time-series breakdown

## Out of Scope

Excluded at launch: bulk/CSV link creation, a full UTM-builder UI, team/campaign tagging taxonomy, link-in-bio-style landing pages, custom back-half/slug selection (Q&A #5 — v1 codes are auto-generated only), a second custom domain + `middleware.ts` host routing (Q&A #1 — v1 is path-based on `media.ab.dk`), and PostHog-routed analytics (Q&A #3 — v1 uses a simple first-party table). None of these were asked for explicitly, and each would meaningfully expand scope beyond a first version; custom slugs and a dedicated domain are the most likely later iterations.

## Technical Approach

- New Prisma models, shipped via a one-shot admin route (`app/api/system/migrate-short-link`) per this repo's established no-`prisma-migrate` convention: `ShortLink` (`id`, `code` unique, `targetUrl`, `createdBy`, `createdAt`, `expiresAt` nullable, `revokedAt` nullable) and a click-event table mirroring `ShareEvent`'s shape (one row per visit, not just a counter column, so a time-series/referrer breakdown is possible later without a schema change).
- Code generation reuses the existing `generateShareToken`-style random-token approach (`lib/collections.ts`) rather than inventing a new scheme. Likely lives in its own new `lib/short-links.ts` (gh-128 precedent: a domain with no relation to Collection gets its own file, not folded into `lib/collections.ts`).
- Redirect path is path-based on `media.ab.dk/l/{code}` for v1 (Q&A #1) — a plain dynamic route, no `middleware.ts`, no second domain or separate deployment. A dedicated short domain can be revisited later.
- QR code generation needs a new dependency (no existing QR library in `package.json`) — flagged per this repo's convention of calling out new dependencies rather than adding them silently.
- Self-serve admin UI follows gh-128 Playlists' exact shape: new top-level nav item, list page, detail page with a self-serve generate/revoke card.
- Reporting reuses `components/charts/*` (already shared between the CRM dashboard and DAM analytics per `.dmx/systemPatterns.md`), not a new charting approach.

---

## Questions

1. How should the short domain actually be routed? Options: (a) add `link.ab.dk` (or similar) as a second custom domain on this same Vercel project, with a new `middleware.ts` that branches on the `Host` header — a first for this repo; (b) skip the second domain for v1 and serve short links path-based on `media.ab.dk` itself (e.g. `media.ab.dk/l/{code}`), revisiting a dedicated domain later; (c) a separate, minimal Vercel project dedicated to the short domain, reading the same Turso DB.
   Answer: (b) — path-based on `media.ab.dk/l/{code}` for v1. No `middleware.ts` needed; a dedicated domain can be revisited later.

2. What can be shortened — only internal media.ab.dk links (share/embed/playlist URLs), any arbitrary external URL (e.g. a press release on a 3rd-party site), or both?
   Answer: Both — any arbitrary URL, internal or external.

3. How deep should click analytics go for v1? Options: (a) a simple first-party `count + timestamp` table, reported entirely within this app's own UI (no new vendor dependency); (b) route clicks through the existing PostHog integration (already captures referrer/device/geo automatically) and build reporting against PostHog's data instead of/alongside a local table.
   Answer: (a) — simple first-party `count + timestamp` table, no PostHog dependency.

4. Who can create/manage short links? Options: (a) gated the same way Embeds/Playlists are — any staff member with `media` module `edit` access; (b) its own separate gate, since short links arguably serve marketing/comms use cases beyond the media library specifically.
   Answer: (a) — same gate as Embeds/Playlists (`media` module `edit` access).

5. Should staff be able to choose a custom back-half/slug (e.g. `link.ab.dk/summer-sale`), or are v1 short codes auto-generated only (with custom slugs as a later iteration)?
   Answer: Auto-generated only for v1; custom slugs are a later iteration.
