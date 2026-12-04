// Redirects plain HTTP to HTTPS before falling through to the static asset
// serve. Cloudflare's zone-level "Always Use HTTPS" setting does this for
// free, but this zone doesn't have it enabled and this deployment's API
// token has no zone-settings write scope to turn it on — so the redirect
// lives here instead, at the one layer this deploy pipeline can actually
// change. `request.url` reflects the scheme the CLIENT used, not the
// (always-encrypted) hop from Cloudflare's edge to this Worker, so this sees
// a real `http://` request and not just Cloudflare's internal proxying.
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

// Everything the Expo export writes under `/_expo/static/` is named by a hash of
// its bytes, and `public/_headers` marks it `immutable` for a year. The assets
// binding's single-page-application fallback answers a hashed name this deploy
// does not have (an old tab asking for the last release's chunk) with
// `index.html`, and `_headers` matches on the request path, so that rule would
// pin the HTML to the script's name. Such a miss is a 404 that nothing keeps.
const HASHED_PREFIX = '/_expo/static/';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    const response = await env.ASSETS.fetch(request);
    if (
      url.pathname.startsWith(HASHED_PREFIX) &&
      (response.headers.get('content-type') ?? '').startsWith('text/html')
    ) {
      return new Response('Not found', {
        status: 404,
        headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' },
      });
    }
    return response;
  },
};
