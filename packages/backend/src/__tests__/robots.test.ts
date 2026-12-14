/**
 * What api.willo.sh answers a crawler, through the real app: the shared policy,
 * to a caller with no credential. No database and no Oxy call.
 */

import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createServer, type Server as HttpServer } from 'node:http';
import { OxyServer } from '@oxy.so/core/server';
import { robotsTxt } from '@willo.sh/shared-types';
import { inertTraffic } from './fixtures/inertTraffic';

let server: HttpServer;
let oxy: OxyServer;
let baseUrl = '';

beforeAll(async () => {
  const { createApp } = await import('../app');
  oxy = new OxyServer({ baseURL: 'http://127.0.0.1:1' });
  server = createServer(createApp(oxy, inertTraffic));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing server address');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  oxy.dispose();
});

describe('GET /robots.txt', () => {
  test('is public plain text carrying the shared crawl policy', async () => {
    const response = await fetch(`${baseUrl}/robots.txt`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    const body = await response.text();
    expect(body).toBe(robotsTxt());
    expect(body).toContain(
      'User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\n\n',
    );
    expect(body).toContain('User-agent: Google-Extended\nAllow: /\n');
    expect(body).toContain('User-agent: GPTBot\nDisallow: /\n');
    expect(body).not.toMatch(/Baiduspider|PetalBot/);
  });
});
