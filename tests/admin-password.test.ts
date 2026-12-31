import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse, type NextRequest } from 'next/server';
import { passwordProblem } from '@/lib/password-rules';

const h = vi.hoisted(() => ({ role: 'admin', known: true, update: vi.fn(), profile: vi.fn() }));
vi.mock('@/lib/permissions', () => ({
  requireRole: async (min: string) => (h.role === min
    ? { staff: { id: 'me', fullName: 'Me', role: h.role } }
    : { error: NextResponse.json({ error: `Requires ${min} role` }, { status: 403 }) }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => ({
    auth: { admin: { updateUserById: h.update } },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.known ? { id: 'u1', role: 'staff', full_name: 'Sam' } : null }) }) }),
      update: h.profile,
    }),
  }),
}));
import { POST } from '@/app/api/admin/staff/route';

const post = (body: unknown) => POST({ json: async () => body } as NextRequest);
const change = (password: unknown) => post({ userId: 'u1', action: 'set_password', password });

describe('changing a password', () => {
  beforeEach(() => {
    Object.assign(h, { role: 'admin', known: true });
    h.update.mockReset().mockResolvedValue({ error: null });
    h.profile.mockReset();
  });

  it('changes only that person\'s password and never sends it back', async () => {
    const res = await change('chocolate-99');
    expect(res.status).toBe(200);
    expect(h.update.mock.calls).toEqual([['u1', { password: 'chocolate-99' }]]);
    expect(h.profile).not.toHaveBeenCalled();
    expect(await res.text()).not.toContain('chocolate-99');
  });

  it('is for admins only', async () => {
    for (const role of ['manager', 'staff']) {
      h.role = role;
      expect((await change('chocolate-99')).status).toBe(403);
    }
    expect(h.update).not.toHaveBeenCalled();
  });

  it('refuses a bad password or an unknown person', async () => {
    for (const p of ['short', '', undefined, 12345678, ' chocolate-99', 'x'.repeat(73)]) expect((await change(p)).status).toBe(400);
    h.known = false;
    expect((await change('chocolate-99')).status).toBe(404);
    expect(h.update).not.toHaveBeenCalled();
  });

  it('says so when it was not changed', async () => {
    h.update.mockResolvedValue({ error: { message: 'weak password' } });
    const res = await change('password1');
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('wasn\'t changed');
  });

  it('counts accented letters properly', () => {
    expect(passwordProblem('é'.repeat(36))).toBeNull();
    expect(passwordProblem('é'.repeat(37))).toContain('too long');
  });
});
