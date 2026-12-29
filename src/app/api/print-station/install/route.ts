import { NextResponse } from 'next/server';
import { macInstaller } from '@/lib/mac-print-script';

/**
 * The shop Mac's installer. Public, because the Mac has no login: it holds
 * only the database address and public key that every browser already gets.
 * The station's own key is added by the command in Settings.
 */
export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return new NextResponse('echo "The orders app is missing its database settings."; exit 1\n', { status: 500 });
  return new NextResponse(macInstaller(url, anon), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
