import { describe, it, expect } from 'vitest';
import { macInstaller } from '@/lib/mac-print-script';

describe('Mac installer', () => {
  const script = macInstaller('https://abc.supabase.co/', 'anon.key-1');

  it('has no Windows line endings, which bash on a Mac cannot run', () => {
    expect(script).not.toContain('\r');
  });

  it('fills in every marker', () => {
    expect(script).toContain('URL="https://abc.supabase.co" ANON="anon.key-1"');
    expect(script).not.toMatch(/@(URL|ANON|AGENT|PLIST)@/);
  });

  it('refuses settings that could inject commands', () => {
    expect(() => macInstaller('https://a.co"; rm -rf ~', 'x')).toThrow();
    expect(() => macInstaller('https://a.co', '$(whoami)')).toThrow();
  });
});
