// Login checks for every /api request. Cloudflare Access sits in front of the site and signs a JWT for each caller;
// _middleware.ts passes that JWT here. We check the signature against Cloudflare's public keys, then check WHO it is:
// your one allowed email (browser) or the one MT5 service token (the EA). Anything else throws, and the middleware answers 401.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface AccessConfig {
  teamDomain: string; // e.g. myteam.cloudflareaccess.com
  aud: string; // Access application AUD tag
  allowedEmail: string;
  keys?: JWTVerifyGetKey; // injectable for tests; defaults to the team's public certs
}

// One key set per team, kept for the life of the worker so we don't download the certs on every request.
const jwksCache = new Map<string, JWTVerifyGetKey>();

function teamKeys(teamDomain: string): JWTVerifyGetKey {
  let k = jwksCache.get(teamDomain);
  if (!k) {
    k = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    jwksCache.set(teamDomain, k);
  }
  return k;
}

/** Verifies a Cloudflare Access JWT (Cf-Access-Jwt-Assertion) and returns the caller's email. Throws if not allowed. */
export async function verifyAccessJwt(token: string | null, cfg: AccessConfig): Promise<string> {
  if (!token) throw new Error('access token missing');
  // Issuer + audience pin the token to THIS app; a valid token for another Access app is rejected here.
  const { payload } = await jwtVerify(token, cfg.keys ?? teamKeys(cfg.teamDomain), {
    issuer: `https://${cfg.teamDomain}`,
    audience: cfg.aud,
    algorithms: ['RS256'],
  });
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (!email || email !== cfg.allowedEmail.toLowerCase()) throw new Error('email not allowed');
  return email;
}

/**
 * Verifies the Access JWT of a service token (the MT5 EA sends CF-Access-Client-Id/Secret; Access then issues a JWT
 * whose `common_name` is the token's client id). Only the one configured token is accepted, and never a user token.
 */
export async function verifyServiceJwt(token: string | null, cfg: Omit<AccessConfig, 'allowedEmail'> & { clientId: string }): Promise<string> {
  if (!cfg.clientId) throw new Error('service token not configured');
  if (!token) throw new Error('access token missing');
  const { payload } = await jwtVerify(token, cfg.keys ?? teamKeys(cfg.teamDomain), {
    issuer: `https://${cfg.teamDomain}`,
    audience: cfg.aud,
    algorithms: ['RS256'],
  });
  if (payload.common_name !== cfg.clientId) throw new Error('service token not allowed');
  return cfg.clientId;
}

/** Where /api/signin may send you back to: a path on this site only (never another site, e.g. "//evil.com"). */
export function sameSitePath(to: string | null): string {
  const base = 'https://tradegate.invalid';
  try {
    const u = new URL(to ?? '/', base);
    const p = u.pathname + u.search + u.hash;
    // "/.//evil.com" keeps our origin but normalizes to "//evil.com", which a browser follows to another site.
    return u.origin === base && !p.startsWith('//') && !p.startsWith('/\\') ? p : '/';
  } catch {
    return '/';
  }
}
