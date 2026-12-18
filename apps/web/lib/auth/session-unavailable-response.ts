import { NextResponse } from 'next/server';
import type { SessionUnavailableError } from './session-read';

export function sessionUnavailableResponse(
  error: SessionUnavailableError,
  page = false
) {
  const options = {
    status: 503,
    headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '2' },
  };
  if (!page) {
    return NextResponse.json(
      { code: 'SESSION_UNAVAILABLE', error: error.message },
      options
    );
  }
  return new NextResponse(
    `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Session check unavailable | Mintenance</title>
    <main style="font:1rem/1.5 system-ui;color:#18342e;max-width:30rem;margin:15vh auto;padding:1.5rem">
    <strong>Mintenance</strong><h1>We couldn’t check your session</h1>
    <p>Wait a moment, then try opening this page again.</p>
    <a style="color:#116854" href="">Try again</a></main></html>`,
    {
      ...options,
      headers: {
        ...options.headers,
        'Content-Type': 'text/html; charset=utf-8',
      },
    }
  );
}
