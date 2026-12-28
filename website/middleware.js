import { NextResponse } from 'next/server';

export function middleware(request) {
  const { searchParams, pathname } = request.nextUrl;

  // PayHere sandbox (and sometimes production) ignores the form's return_url
  // and redirects to the merchant's panel-configured domain root instead,
  // appending its own query params: order_id, status_code, payment_id, etc.
  // Intercept that and forward to our payment/return page.
  if (pathname === '/') {
    const statusCode = searchParams.get('status_code');
    const orderId    = searchParams.get('order_id');
    if (statusCode && orderId) {
      const dest = new URL('/payment/return', request.url);
      dest.searchParams.set('payment_ref', orderId);
      dest.searchParams.set('status_code', statusCode);
      return NextResponse.redirect(dest);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/((?!_next|api|favicon.ico).*)'],
};
