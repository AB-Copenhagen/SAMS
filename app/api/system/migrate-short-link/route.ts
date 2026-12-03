import { NextResponse } from 'next/server';
import { getCurrentUser, isAdmin } from '../../../../lib/auth';
import { prisma } from '../../../../lib/db';

// One-shot: creates the ShortLink/ShortLinkClick tables (gh-138) if they don't already exist. Safe
// to call more than once — every statement is idempotent. Mirrors app/api/system/migrate-playlist.
// Call from an authenticated ADMIN session, e.g. in the browser console on the deployed app:
//   fetch('/api/system/migrate-short-link', { method: 'POST' }).then(r => r.json()).then(console.log)
export async function POST() {
  const user = await getCurrentUser();
  if (!isAdmin(user)) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const statements = [
    `CREATE TABLE IF NOT EXISTS "ShortLink" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "code" TEXT NOT NULL,
      "targetUrl" TEXT NOT NULL,
      "createdBy" TEXT NOT NULL,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "expiresAt" DATETIME,
      "revokedAt" DATETIME
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "ShortLink_code_key" ON "ShortLink"("code")`,
    `CREATE TABLE IF NOT EXISTS "ShortLinkClick" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "shortLinkId" TEXT NOT NULL,
      "ipHash" TEXT,
      "userAgent" TEXT,
      "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ShortLinkClick_shortLinkId_fkey" FOREIGN KEY ("shortLinkId") REFERENCES "ShortLink"("id") ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS "ShortLinkClick_shortLinkId_createdAt_idx" ON "ShortLinkClick"("shortLinkId", "createdAt")`,
  ];

  for (const sql of statements) {
    await prisma.$executeRawUnsafe(sql);
  }

  return NextResponse.json({ ok: true, applied: statements.length });
}
