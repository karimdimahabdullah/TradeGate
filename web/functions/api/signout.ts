import type { Env } from '../lib/env';

// POST /api/signout → { url }: where the browser goes to log out. Cloudflare keeps two cookies: one on its team domain, which
// would sign you straight back in, and one on this site. The url clears both, one after the other, and ends at the sign-in page.
// Cloudflare ends the sign-in on every device at once; it has no log-out for one device only.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const app = new URL(request.url).origin;
  const back = (url: string, to: string) => `${url}/cdn-cgi/access/logout?returnTo=${encodeURIComponent(to)}`;
  const here = back(app, `${app}/api/signin?to=/dashboard`);
  return Response.json({ url: env.ACCESS_TEAM_DOMAIN ? back(`https://${env.ACCESS_TEAM_DOMAIN}`, here) : here });
};
