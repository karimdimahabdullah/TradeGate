import { verifyAccessJwt } from '../lib/access';
import type { Env } from '../lib/env';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

// Defence in depth: Access already gates the site at the edge; every API call re-verifies the JWT.
export const onRequest: PagesFunction<Env> = async ({ request, env, next }) => {
  if (env.DEV_NO_AUTH === '1' && LOCAL_HOSTS.has(new URL(request.url).hostname)) return next();
  try {
    await verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'), {
      teamDomain: env.ACCESS_TEAM_DOMAIN,
      aud: env.ACCESS_AUD,
      allowedEmail: env.ALLOWED_EMAIL,
    });
  } catch {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  return next();
};
