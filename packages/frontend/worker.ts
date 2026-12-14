// Redirects plain HTTP to HTTPS before falling through to the static asset
// serve. Cloudflare's zone-level "Always Use HTTPS" setting does this for
// free, but this zone doesn't have it enabled and this deployment's API
// token has no zone-settings write scope to turn it on — so the redirect
// lives here instead, at the one layer this deploy pipeline can actually
// change. `request.url` reflects the scheme the CLIENT used, not the
// (always-encrypted) hop from Cloudflare's edge to this Worker, so this sees
// a real `http://` request and not just Cloudflare's internal proxying.
// It also decides what each address is. The export is one `index.html`, and the
// asset server answers a miss with a 404 (`not_found_handling = "none"`): an
// address the app has a screen for gets the shell, kept out of search results;
// `/` gets the shell with the home page written into it; anything else stays a
// 404.
import { isAppPath, NOT_FOUND_PAGE, renderHome, ROBOTS_TXT } from './seo';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const TEXT_FILES: Record<string, string> = {
  '/llms.txt': 'text/plain; charset=utf-8',
  '/sitemap.xml': 'application/xml; charset=utf-8',
};

/** The export's `index.html`, asked for without the request's validators. */
function shell(url: URL, env: Env): Promise<Response> {
  return env.ASSETS.fetch(new Request(new URL('/', url)));
}

async function page(request: Request, url: URL, env: Env): Promise<Response> {
  const asset = await shell(url, env);
  if (!asset.ok) return asset;
  const isHome = url.pathname === '/';
  const headers = new Headers(asset.headers);
  if (isHome) {
    // The asset's validators describe the shell, not this page.
    for (const name of ['content-encoding', 'content-length', 'etag']) headers.delete(name);
  } else {
    headers.set('x-robots-tag', 'noindex, nofollow');
  }
  headers.set('content-type', 'text/html; charset=utf-8');
  const body = isHome ? renderHome(await asset.text()) : asset.body;
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}

/** Built from the policy api.willo.sh also serves, so it is not a file of the export. */
function robots(request: Request): Response {
  return new Response(request.method === 'HEAD' ? null : ROBOTS_TXT, {
    headers: {
      'cache-control': 'public, max-age=0, must-revalidate',
      'content-type': 'text/plain; charset=utf-8',
    },
  });
}

function notFound(request: Request): Response {
  return new Response(request.method === 'HEAD' ? null : NOT_FOUND_PAGE, {
    status: 404,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'text/html; charset=utf-8',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    if (isRead && url.pathname === '/') return page(request, url, env);
    if (isRead && url.pathname === '/robots.txt') return robots(request);

    const response = await env.ASSETS.fetch(request);
    if (isRead && response.status === 404) {
      return isAppPath(url.pathname) ? page(request, url, env) : notFound(request);
    }
    const type = TEXT_FILES[url.pathname];
    if (type && response.ok) {
      const file = new Response(response.body, response);
      file.headers.set('content-type', type);
      return file;
    }
    return response;
  },
};
