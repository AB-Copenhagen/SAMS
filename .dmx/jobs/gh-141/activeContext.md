# Active Context — gh-141 (triage perfloop findings)

## Phase 1 verification results (21 findings)

### Concurrent access family

- **[repo-wide] Vivenu webhook concurrent read-modify-write** (`vivenu-scan-webhook`) — **CONFIRMED**. `app/api/webhooks/vivenu/route.ts` POST handler (lines 96-144): reads `vivenuAttendedEventIdsJson`, decides in memory, writes back — no transaction/optimistic check. Two concurrent deliveries for the same customer/different events can clobber each other; duplicate `CustomerActivity` rows possible when `scan.time` is absent (falls back to `new Date()`, bypassing the `@@unique` constraint) — and the duplicate-create error is swallowed via `.catch(() => {})`.
- **[repo-wide] Nested SQLITE_BUSY retries exceed 30s maxDuration** (`vivenu-scan-webhook`) — **CONFIRMED**. Route's own `withBusyRetry` (lines 35-45) wraps calls into `lib/db.ts`'s `withSqliteBusyRetry`-wrapped client, which *already* retries P2039 internally (~7.85s worst case). The route then retries the already-retried operation again, up to 7x — worst case ~60s+, exceeding `export const maxDuration = 30`. **Related to the finding above (same file) but not a duplicate** — a single fix (wrap read+write in a transaction, and drop the route's redundant outer retry layer) could plausibly address both; flag this relation in both tickets so they aren't implemented at cross purposes.
- **[repo-wide] Ingest completion retry overwrites status** (`ingest-session-complete`) — **CONFIRMED**. `app/api/ingest/sessions/[id]/complete/route.ts`: job status read once, guarded only by a stale `job.status !== 'uploading'` check; a failed retry's catch block unconditionally writes `status: 'failed'` with no re-check of current status, can overwrite an already-`'complete'` job.

### State & sequence family

- **[repo-wide] Re-adding a removed tag silently fails** (`asset-metadata-edit`) — **CONFIRMED**. `lib/asset-tags.ts`'s `upsertPlayerTag`/`upsertSponsorTag`: `if (existing && existing.status !== 'suggested') return existing` — a `'rejected'` row is never revived. Caller still proceeds to add the free-text tag regardless, so `detectedTagsJson` and the structured `status` drift apart; the asset-detail UI reads only `status: 'confirmed'`, so the re-added tag silently vanishes from the UI.
- **[repo-wide] Reprocessing re-adds rejected tags to detectedTagsJson** (`Asset Face Tagging Job`) — **CONFIRMED, SAME ROOT CAUSE as the finding directly above**, not a separate bug. Both exercise `upsertPlayerTag`/`upsertSponsorTag`'s no-op-on-already-rejected guard combined with the caller unconditionally touching the string-tag list (`addConfirmedStringTag`) regardless of whether the upsert changed anything. One is triggered via manual metadata edit, the other via automated reprocessing — **same fix would resolve both.** Needs a decision: one merged ticket, or two tickets that cross-reference and share a fix.
- **[repo-wide] Goliath segment sync never clears** (`crm-goliath-segment-sync`) — **CONFIRMED**. `app/api/cron/sync-goliath-segments/route.ts`: `segmentsByCustomer` map is built only from customers *currently* in a segment; a customer with zero current segments never gets an entry, so the write loop never touches their stale `goliathSegmentsJson`. No "diff against full previous set" step.
- **[repo-wide] Customer enrichment skips Vivenu/Goliath when email null** (`customer-enrichment-cron`) — **CONFIRMED**. `lib/customer-enrichment.ts`'s `refreshCustomerExternalData`: single early return `if (!customer.email) return {}` gates the *entire* function, even though the Vivenu block is keyed on `vivenuCustomerId` and Goliath on `goliathUserId`, neither of which needs email. Reachable in production — the cron caller doesn't pre-filter by email.
- **[repo-wide] Stale HTML-entity tags after player merge** (`players-merge-duplicates`) — **CONFIRMED, separate root cause** from the two above despite also touching `detectedTagsJson`. `app/api/players/merge-duplicates/route.ts` decodes `Player.name` in place *before* merging; `removeConfirmedStringTag` then looks for the *decoded*-form slug, but any tag written by the tagging pipeline before this cleanup ran used the raw (still-encoded) name — exact-string match never fires, old tag is orphaned not removed. **Also affects non-merge singleton players** whose name gets decoded by the same pre-pass with no reconciliation at all — broader than just the merge path.

### Values & results family

- **[repo-wide] Photo edits drop brightness with vivid+contrast/saturation** (`asset-photo-edit`) — **NOT CONFIRMED**. Server (`lib/photo-edit.ts`): brightness (`.linear`), saturation (`.modulate`), and vivid's own saturation boost (`.modulate`) are independent sequential sharp pipeline steps — no shared mutable state to clobber. Client (`components/PhotoEditor.tsx`): brightness is always `parts[0]` of the CSS filter string, vivid folds into the *same* saturate term rather than competing. One real but unrelated minor discrepancy: vivid's extra saturation is applied after contrast server-side but before contrast client-side (order-parity comment doesn't hold for vivid specifically) — causes a faint preview/output mismatch, not a brightness drop. **Needs developer sign-off: skip this finding, or open a narrower ticket about the actual order-mismatch discrepancy instead?**
- **[repo-wide] Fixture importer misclassifies on "ab" substring** (`match-import`) — **CONFIRMED**. `lib/api-football.ts`'s `isAB()`: case-insensitive substring match against `AB_NAMES` which includes the bare string `'ab'` — any opponent name containing "ab" anywhere misfires.
- **[repo-wide] Jersey OCR surname collision** (`asset-player-tagging`) — **CONFIRMED**. `lib/rekognition.ts`'s `detectJerseyIdentifiers`: players-by-surname `Map` built from a plain array, so two active players sharing a surname silently collide — the later one in iteration order wins, the other is unreachable. Jersey numbers deliberately not used as a disambiguator (explicit comment), so no secondary check catches this.
- **[repo-wide] HLS segment redirect caches expiring presigned URLs for a year** (`hls-video-streaming`) — **CONFIRMED**. All three HLS segment proxy routes (staff/share/embed) set `Cache-Control: max-age=31536000, immutable` on a 307 redirect to a Wasabi presigned URL whose actual TTL (`lib/wasabi.ts`'s `URL_TTL_S`) is 24h — ~365x mismatch; a cached redirect outlives the presigned URL it points to.
- **[repo-wide] Spend histogram drops fractional Shopify values** (`crm-reports`) — **CONFIRMED**. `lib/customer-reports.ts`'s `SPEND_BUCKETS` use integer boundaries (e.g. `500`/`501`) filtered by `>= min && <= max`; `shopifyLifetimeSpend` is a `Float?` (real currency values like 500.50), so a value strictly between two integer boundaries falls into no bucket and is silently dropped from the histogram entirely (not misbucketed — excluded).
- **[repo-wide] Lookup cache invalidation leaves stale entries for 60s** (`admin-lookup-mutations`) — **NOT CONFIRMED**. `lib/lookup-cache.ts`: every mutation route for all 5 cached entities (players/sponsors/seasons/stadiums/collections) calls the matching `invalidate*()` synchronously, which calls `revalidateTag` — this marks entries stale immediately, not after 60s. The 60s value is an independent background safety-net TTL for entries nobody explicitly invalidated; the code's own comment says as much. No mutation route found missing its invalidate call. (Caveat: cross-region/edge propagation latency at the Vercel platform level wasn't verified, only the application wiring.)
- **[repo-wide] Reprocessing re-adds rejected tags** — see State & sequence family above (same finding, listed there per #141's own categorization).
- **[repo-wide] Hide today's/recent matches when 8+ future matches exist** (`crm-match-activity`) — **CONFIRMED**. `app/customers/match-activity/page.tsx`: `merged.slice(-8)` takes the chronologically last 8 entries of an unfiltered past+future match list; if 8+ future matches exist, all 8 slots are future, today's/past matches fall out of the visible pill selector (the *default selection* logic is unaffected — only the visible row is).
- **[repo-wide] Double-count customers across merged duplicate Vivenu events** (`crm-reports`) — **CONFIRMED**. `getMatchAttendanceUncached` tallies at the *event-id* level and sums across merged duplicate event ids per match — a customer attending via both duplicate ids is counted twice. The sibling `getMatchActivityUncached` (drill-down) already does this correctly via customer-level dedup — inconsistency between the two, not just a bug in isolation.

### Other correctness family

- **[repo-wide] oEmbed permanent unauthenticated token for password-protected collection** (`public-oembed-resolve`) — **NOT CONFIRMED**. Both oEmbed paths (`app/api/oembed/route.ts`) explicitly gate on password protection before minting (`collectionEmbeddable`/`isShareUnlocked`), with code comments referencing gh-123 directly — this looks like the already-fixed gh-123 class of bug, not a live gap. **Needs developer sign-off: skip, or still worth a ticket to add a regression test locking this in?**
- **[repo-wide] Outbound API throttle race** (`crm-reports`) — **CONFIRMED**. `lib/api-throttle.ts`'s `throttle()`: reads `lastCallAt`, awaits if spacing is needed, *then* writes `lastCallAt` — classic TOCTOU. Two concurrent calls sharing a throttle key (e.g. two staff viewing different stale customer pages, both lazily triggering a Shopify/Vivenu/MailerLite refresh) can both pass the stale read and fire close together. The sequential cron path isn't affected; the lazy per-page-view path is.
- **[repo-wide] HLS transcoding fails on videos with no audio stream** (`Video HLS Transcode Job`) — **CONFIRMED**. `lib/video-hls.ts`'s `generateVideoHls` unconditionally builds `-map a:0` args for every rendition with no check for audio-stream presence; ffmpeg exits non-zero on a source with no audio track.
- **[repo-wide] Video thumbnailing breaks on sub-second clips / non-numeric ffprobe duration** (`Asset Thumbnail Generation Job`) — **PARTIALLY CONFIRMED**. The sub-second-clip half doesn't match current code — there's no duration-based seek calculation; it always tries `-ss 1` first and falls back to no seek at all on failure, which already handles short clips. The non-numeric-duration half is real but different in nature: `format.duration: "N/A"` passes a truthiness check, `parseFloat("N/A")` → `NaN`, `Math.round(NaN)` → `NaN` leaks out where the type says `number | null` — a metadata-field bug, not a seek/crash bug. **Ticket should be retitled/reframed around the actual NaN-duration-field bug, not the sub-second-seek framing.**
- **[repo-wide] Case-sensitive staff roster email lookup** (`Staff Session Login`, status was already "Open" not "Proposed") — **CONFIRMED, but repro direction differs from the title**. `lib/staff-users.ts`'s `findStaffUserByEmail` does raw Prisma equality with no case normalization (`StaffUser.email` has no collation annotation; SQLite/Turso is case-sensitive by default). BUT: the invite endpoint already lowercases on write, so "invited as Name@Example.com" doesn't reflect current code — every roster row is always lowercase. The real exposure is the reverse: if a user's **Descope session** returns their email in mixed case (e.g. SSO/directory-sourced), the lookup against the always-lowercase roster row fails and they're locked out. **Ticket should be retitled to describe the Descope-casing-vs-lowercased-roster direction.**

## Summary

- **17 of 21 fully confirmed** as originally described (or close enough to ship as-is)
- **2 need retitling/reframing** before becoming tickets: thumbnailing (NaN duration, not sub-second crash) and staff login (Descope-side casing, not invite-time casing)
- **2 found NOT confirmed** against current code, likely stale/already-fixed or non-reproducing: photo-edit brightness drop, oEmbed permanent token
- **1 finding (lookup cache invalidation) also NOT confirmed** — invalidation is correctly wired everywhere checked
- **2 findings (re-add-tag + reprocessing-re-adds-tag) share one root cause** — candidate to merge into a single ticket rather than two
- **2 findings (Vivenu webhook race + nested SQLITE_BUSY retry) are related but distinct** — keep as two tickets, cross-reference them

## Open Decisions — RESOLVED

1. Photo-edit brightness, oEmbed permanent token, lookup-cache invalidation → **open narrow tickets** scoped to what was actually found (not dropped).
2. Re-add-tag + reprocessing-re-adds-tag → **one merged ticket**.
3. Thumbnailing + staff login → **retitled** to match confirmed behavior.

Net ticket count: 21 findings − 1 (merge) = **20 tickets** for Phase 2/3.

## Phase 3 result: 20 issues created

| # | Title | Issue |
|---|---|---|
| 1 | Concurrent Vivenu webhook deliveries can lose events or create duplicate activity rows | #142 |
| 2 | Nested SQLITE_BUSY retries in Vivenu webhook can exceed its 30s maxDuration | #143 |
| 3 | Concurrent ingest completion retries can overwrite a completed job's status to failed | #144 |
| 4 | Rejected player/sponsor tags can't be re-added, and reprocessing silently re-adds them to detectedTagsJson (merged) | #145 |
| 5 | Goliath segment sync never clears segments when a customer leaves all segments | #146 |
| 6 | Customer enrichment skips Vivenu and Goliath refresh when email is null | #147 |
| 7 | Player merge (and name-decode cleanup generally) leaves stale HTML-entity-encoded tags in detectedTagsJson | #148 |
| 8 | Vivid filter's saturation boost applies in a different order server-side vs. client preview (narrow, retitled) | #149 |
| 9 | Fixture importer misclassifies matches against any opponent club whose name contains "ab" | #150 |
| 10 | Jersey OCR auto-tagging collides when two active players share a surname | #151 |
| 11 | HLS segment redirects cache a year-long Cache-Control on a 24h-expiring presigned URL | #152 |
| 12 | Spend histogram silently drops fractional Shopify values between integer bucket boundaries | #153 |
| 13 | Verify cross-region/edge propagation latency of lookup-cache invalidation (narrow, retitled) | #154 |
| 14 | Match selector hides today's/recent matches when 8+ future matches exist | #155 |
| 15 | Attendance report double-counts customers across merged duplicate Vivenu events | #156 |
| 16 | Add regression coverage for oEmbed password-protected collection gating (narrow, retitled) | #157 |
| 17 | Outbound API throttle has a TOCTOU race under concurrent calls sharing a key | #158 |
| 18 | HLS transcoding fails outright on videos with no audio stream | #159 |
| 19 | Video thumbnail generation lets a non-numeric ffprobe duration (NaN) leak through instead of null (retitled) | #160 |
| 20 | Staff login lockout when a Descope session returns an email in different case than the stored roster row (retitled) | #161 |

All 20 labeled `bug`, each body notes it's part of #141's triage.
