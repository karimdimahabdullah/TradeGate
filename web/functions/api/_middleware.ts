// Runs before every /api/* function (Cloudflare Pages calls it automatically because of the file name).
// It lets a request through only if the Access JWT belongs to you, or to the MT5 service token posting to /api/import/mt5.
// A 401 from any endpoint starts here: check the Access secrets (ACCESS_TEAM_DOMAIN, ACCESS_AUD, ALLOWED_EMAIL).
import { verifyAccessJwt, verifyServiceJwt } from '../lib/access';
import type { Env } from '../lib/env';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

// Defence in depth: Access already gates the site at the edge; every API call re-verifies the JWT.
export const onRequest: PagesFunction<Env> = async ({ request, env, next }) => {
  // Local dev bypass. The hostname check means setting DEV_NO_AUTH in production does nothing.
  if (env.DEV_NO_AUTH === '1' && LOCAL_HOSTS.has(new URL(request.url).hostname)) return next();
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion');
  const access = { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD };
  try {
    await verifyAccessJwt(jwt, { ...access, allowedEmail: env.ALLOWED_EMAIL });
  } catch {
    // The MT5 EA's service token may only post positions; every other route stays owner-only.
    const isImport = request.method === 'POST' && new URL(request.url).pathname === '/api/import/mt5';
    if (!isImport) return Response.json({ error: 'unauthorized' }, { status: 401 });
    try {
      await verifyServiceJwt(jwt, { ...access, clientId: env.ACCESS_SERVICE_CLIENT_ID ?? '' });
    } catch {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
  }
  return next();
};
