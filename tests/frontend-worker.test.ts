import { expect, test } from 'bun:test';
import worker from '../packages/frontend/worker.ts';

// The willo.sh Worker (`packages/frontend/worker.ts`). `public/_headers` marks
// `/_expo/static/*` immutable for a year, so a hashed name this deploy lacks must
// not come back as the SPA shell that rule would pin to the name.
const HASHED = 'https://willo.sh/_expo/static/js/web/entry-0123456789abcdef0123456789abcdef.js';
const html = () =>
  new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

test('a hashed-asset miss is an uncached 404, never the SPA shell', async () => {
  const result = await worker.fetch(new Request(HASHED), { ASSETS: { fetch: async () => html() } });
  expect(result.status).toBe(404);
  expect(result.headers.get('Cache-Control')).toBe('no-store');
  expect(result.headers.get('Content-Type')).toBe('text/plain');
});

test('a hashed asset that exists is returned untouched', async () => {
  const response = new Response('js', { headers: { 'Content-Type': 'text/javascript' } });
  const result = await worker.fetch(new Request(HASHED), {
    ASSETS: { fetch: async () => response },
  });
  expect(result).toBe(response);
});

test('an SPA route still gets the shell', async () => {
  const response = html();
  const result = await worker.fetch(new Request('https://willo.sh/devices/abc'), {
    ASSETS: { fetch: async () => response },
  });
  expect(result).toBe(response);
});

test('plain HTTP still redirects to HTTPS before the assets binding', async () => {
  const result = await worker.fetch(new Request('http://willo.sh/x?y=1'), {
    ASSETS: {
      fetch: async () => {
        throw new Error('must not reach the assets binding');
      },
    },
  });
  expect(result.status).toBe(301);
  expect(result.headers.get('Location')).toBe('https://willo.sh/x?y=1');
});
