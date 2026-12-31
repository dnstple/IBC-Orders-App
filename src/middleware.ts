import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

type CookieToSet = { name: string; value: string; options: CookieOptions };

/**
 * Refreshes the Supabase session cookie and redirects signed-out visitors
 * to /login. API routes enforce their own role checks (lib/permissions.ts);
 * webhooks, crons and signup are public and use their own protections.
 * The matcher below MUST exclude static assets — without it, anonymous
 * requests for CSS/JS get redirected to /login and pages render unstyled.
 */
export async function middleware(request: NextRequest) {
  // links.italianbearchocolate.com only serves the email links (/r/...).
  // Anything else on that address goes to the shop, never the staff app.
  const host = (request.headers.get('host') ?? '').toLowerCase();
  if (host.startsWith('links.') && !request.nextUrl.pathname.startsWith('/r/')) {
    return NextResponse.redirect('https://italianbearchocolate.com/', 302);
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet: CookieToSet[]) => {
          cookiesToSet.forEach(({ name, value }: CookieToSet) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }: CookieToSet) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();
  const { pathname } = request.nextUrl;
  const isPublic =
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/info' || // how to post an order: public help, nothing private on it
    pathname === '/api/signup' ||
    pathname === '/api/login' ||
    pathname.startsWith('/api/webhooks') ||
    pathname.startsWith('/api/cron') ||
    pathname === '/api/print-station/install' || // the Mac's installer: no secrets in it
    pathname.startsWith('/r/'); // tracked links + opt-out in visit emails

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }
  if (user && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/pickups';
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|OneSignalSDKWorker.js|sounds|icons).*)',
  ],
};
