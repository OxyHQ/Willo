import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DESCRIPTION, HOME_URL, isAppPath, TITLE } from '../packages/frontend/seo';
import worker from '../packages/frontend/worker';

// What willo.sh answers a crawler: `packages/frontend/worker.ts` over the real export template and
// public files, with the assets binding behaving as `not_found_handling = "none"` does.
const FRONTEND = path.join(import.meta.dir, '../packages/frontend');
const read = (file: string) => readFileSync(path.join(FRONTEND, file), 'utf8');
const SHELL = read('public/index.html').replace('%WEB_TITLE%', 'Willo');

const FILES: Record<string, [string, string]> = {
  '/': [SHELL, 'text/html'],
  '/sitemap.xml': [read('public/sitemap.xml'), 'text/xml'],
  '/llms.txt': [read('public/llms.txt'), 'text/plain'],
};
const env = {
  ASSETS: {
    fetch: async (request: Request) => {
      const file = FILES[new URL(request.url).pathname];
      return file
        ? new Response(file[0], { headers: { 'content-type': file[1], etag: '"asset"' } })
        : new Response(null, { status: 404 });
    },
  },
};

const get = (pathname: string, method = 'GET') =>
  worker.fetch(new Request(`https://willo.sh${pathname}`, { method }), env);

/** The address of every route file under `app/`. */
function screenPaths(): string[] {
  const files = readdirSync(path.join(FRONTEND, 'app'), { recursive: true, encoding: 'utf8' });
  return files
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('_layout.tsx'))
    .map((file) => file.replace(/\.tsx$/, '').replace(/\([^)]*\)\//g, ''))
    .map((file) => `/${file.replace(/(^|\/)index$/, '')}`);
}

describe('willo.sh', () => {
  test('knows an address for every screen under app/', () => {
    const paths = screenPaths().map((screen) => screen.replace('[screen]', 'home'));
    expect(paths.length).toBeGreaterThan(10);
    expect(paths.filter((screen) => !isAppPath(screen))).toEqual([]);
  });

  test('serves the home page with one h1, its words and its head', async () => {
    const response = await get('/?code=abc');
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('x-robots-tag')).toBeNull();
    expect(response.headers.get('etag')).toBeNull();
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/<title>.*?<\/title>/g)).toEqual([`<title>${TITLE}</title>`]);
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html).toContain(`<link rel="canonical" href="${HOME_URL}">`);
    for (const name of ['description', 'og:description', 'twitter:description']) {
      expect(html).toMatch(new RegExp(`="${name}"\\s+content="${DESCRIPTION}"`));
    }
    for (const name of ['og:title', 'twitter:title']) {
      expect(html).toContain(`="${name}" content="${TITLE}"`);
    }
    for (const name of ['og:type', 'og:url', 'og:image', 'twitter:card', 'twitter:image']) {
      expect(html).toContain(`="${name}"`);
    }
    const words = html
      .slice(html.indexOf('<main'), html.indexOf('</main>'))
      .replace(/<style>[\s\S]*?<\/style>/, '')
      .replace(/<[^>]+>/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(150);
    const json = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)?.[1] ?? '{}';
    expect(JSON.parse(json)['@graph'].map((node: { '@type': string }) => node['@type'])).toEqual([
      'Organization',
      'WebSite',
      'SoftwareApplication',
    ]);
  });

  test('titles the home page for Home Assistant, in <title>, og:title and twitter:title', async () => {
    const html = await (await get('/')).text();
    const title = 'Willo by Oxy: smart home control for Home Assistant';
    expect(TITLE).toBe(title);
    expect(html).toContain(`<title>${title}</title>`);
    expect(html).toContain(`property="og:title" content="${title}"`);
    expect(html).toContain(`name="twitter:title" content="${title}"`);
  });

  test('links Mention and Oxy from the home page without nofollow', async () => {
    const html = await (await get('/')).text();
    expect(html).toContain('<a href="https://mention.org/">Mention</a>');
    expect(html).toContain('<a href="https://oxy.so/">Built by Oxy</a>');
    expect(html).not.toMatch(/rel="[^"]*nofollow/);
  });

  test('keeps the same two links in the app footer once the app mounts', () => {
    const footer = read('components/site-footer.tsx');
    expect(footer).toContain('href={MENTION_URL}');
    expect(footer).toContain('href={OXY_URL}');
    expect(footer).not.toContain('nofollow');
    expect(read('data/site-links.ts')).toContain("'https://mention.org/'");
    expect(read('data/site-links.ts')).toContain("'https://oxy.so/'");
    expect(read('components/sign-in-prompt.tsx')).toContain('<SiteFooter />');
  });

  test('prerender is hidden from JS users but present for crawlers', async () => {
    const response = await get('/');
    const html = await response.text();
    // The SEO content (prerendered main text) must still be in the HTML.
    expect(html).toContain('Connect your Home Assistant');
    // The hide style must exist in <head> and appear before </head>.
    const headEnd = html.indexOf('</head>');
    expect(headEnd).toBeGreaterThan(-1);
    const inHead = html.slice(0, headEnd);
    expect(inHead).toContain('id="seo-prerender-hide"');
    expect(inHead).toContain('#static-page{display:none');
    // The noscript override must also be in head.
    expect(inHead).toContain('<noscript><style>#static-page{display:block');
    // The prerendered main element must still be in the body.
    expect(html).toContain('id="static-page"');
  });

  test('serves app screens as the shell, kept out of search results', async () => {
    for (const pathname of ['/devices', '/settings/', '/onboarding', '/ui', '/ui/ask']) {
      const response = await get(pathname);
      expect([pathname, response.status]).toEqual([pathname, 200]);
      expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
      const html = await response.text();
      expect(html).toContain('<div id="root"></div>');
      expect(html).not.toContain('rel="canonical"');
    }
  });

  test('answers anything else with a 404, never the shell', async () => {
    for (const pathname of [
      '/nope',
      '/devices/nope',
      '/ui/nope',
      '/sitemap_index.xml',
      '/llms-full.txt',
      '/_expo/static/js/web/entry-gone.js',
    ]) {
      const response = await get(pathname);
      expect([pathname, response.status]).toEqual([pathname, 404]);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).not.toContain('id="root"');
    }
    expect((await get('/nope', 'HEAD')).status).toBe(404);
  });

  test('serves the crawler files with their types', async () => {
    for (const [pathname, type] of [
      ['/robots.txt', 'text/plain; charset=utf-8'],
      ['/llms.txt', 'text/plain; charset=utf-8'],
      ['/sitemap.xml', 'application/xml; charset=utf-8'],
    ] as const) {
      const response = await get(pathname);
      expect([response.status, response.headers.get('content-type')]).toEqual([200, type]);
    }
    const sitemap = await (await get('/sitemap.xml')).text();
    expect([...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])).toEqual([
      HOME_URL,
    ]);
    const robots = await (await get('/robots.txt')).text();
    expect(robots).toContain('Sitemap: https://willo.sh/sitemap.xml');
    expect(robots).toContain('User-agent: GPTBot\nDisallow: /\n');
  });

  test('states one crawl policy per agent, with Google-Extended allowed', async () => {
    const robots = await (await get('/robots.txt')).text();
    const agents = [...robots.matchAll(/^User-agent: (.*)$/gm)].map((match) => match[1]);
    expect(agents).toEqual([...new Set(agents)]);
    expect(robots).toContain(
      'User-agent: *\nContent-Signal: search=yes,ai-train=no,use=reference\nAllow: /\n',
    );
    expect(robots).toContain('User-agent: Google-Extended\nAllow: /\n');
  });

  test('redirects plain HTTP to HTTPS before the assets binding', async () => {
    const response = await worker.fetch(new Request('http://willo.sh/x?y=1'), env);
    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe('https://willo.sh/x?y=1');
  });
});
