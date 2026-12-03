import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./db', () => ({
  prisma: {
    staffUser: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { resolveLoginDecision, findStaffUserByEmail, markActive, type StaffUserRecord } from './staff-users';
import { prisma } from './db';

function record(status: StaffUserRecord['status'], role: StaffUserRecord['role'] = 'STAFF'): StaffUserRecord {
  return { email: 'u@example.com', role, status, descopeUserId: null, name: null, invitedBy: null, invitedAt: new Date() };
}

describe('resolveLoginDecision', () => {
  it('rejects when there is no roster row at all', () => {
    expect(resolveLoginDecision(null)).toEqual({ allowed: false });
  });

  it('rejects a SUSPENDED row', () => {
    expect(resolveLoginDecision(record('SUSPENDED'))).toEqual({ allowed: false });
  });

  it('allows a PENDING row, with its role', () => {
    expect(resolveLoginDecision(record('PENDING', 'ADMIN'))).toEqual({ allowed: true, role: 'ADMIN' });
  });

  it('allows an ACTIVE row, with its role', () => {
    expect(resolveLoginDecision(record('ACTIVE', 'USER'))).toEqual({ allowed: true, role: 'USER' });
  });
});

describe('findStaffUserByEmail', () => {
  beforeEach(() => {
    vi.mocked(prisma.staffUser.findUnique).mockReset();
  });

  it('lowercases the email before querying, so a mixed-case Descope session still matches the lowercase roster row (gh-161)', async () => {
    vi.mocked(prisma.staffUser.findUnique).mockResolvedValue(null);

    await findStaffUserByEmail('User@Example.COM');

    expect(prisma.staffUser.findUnique).toHaveBeenCalledWith({ where: { email: 'user@example.com' } });
  });
});

describe('markActive', () => {
  beforeEach(() => {
    vi.mocked(prisma.staffUser.update).mockReset();
  });

  it('lowercases the email before updating, matching the same roster row findStaffUserByEmail found (gh-161)', async () => {
    vi.mocked(prisma.staffUser.update).mockResolvedValue({} as never);

    await markActive('User@Example.COM', { descopeUserId: 'd1' });

    expect(prisma.staffUser.update).toHaveBeenCalledWith({
      where: { email: 'user@example.com' },
      data: { status: 'ACTIVE', descopeUserId: 'd1', name: undefined },
    });
  });
});
