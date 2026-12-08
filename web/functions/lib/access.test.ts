import { beforeAll, describe, expect, test } from 'vitest';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type CryptoKey, type JWTVerifyGetKey } from 'jose';
import { sameSitePath, verifyAccessJwt, verifyServiceJwt } from './access';

const TEAM = 'myteam.cloudflareaccess.com';
const AUD = 'aud-tag-123';
const EMAIL = 'me@example.com';

let priv: CryptoKey;
let keys: JWTVerifyGetKey;
let otherPriv: CryptoKey;

const sign = (claims: Record<string, unknown>, opts: { key?: CryptoKey; exp?: string | number; iss?: string; aud?: string } = {}) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(opts.iss ?? `https://${TEAM}`)
    .setAudience(opts.aud ?? AUD)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? priv);

const cfg = () => ({ teamDomain: TEAM, aud: AUD, allowedEmail: EMAIL, keys });

beforeAll(async () => {
  const kp = await generateKeyPair('RS256');
  priv = kp.privateKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: 'k1', alg: 'RS256' };
  keys = createLocalJWKSet({ keys: [jwk] });
  otherPriv = (await generateKeyPair('RS256')).privateKey;
});

describe('verifyAccessJwt', () => {
  test('returns the email for a valid token from the allowed user', async () => {
    expect(await verifyAccessJwt(await sign({ email: EMAIL }), cfg())).toBe(EMAIL);
  });

  test('matches the allowed email case-insensitively', async () => {
    expect(await verifyAccessJwt(await sign({ email: 'Me@Example.com' }), cfg())).toBe('me@example.com');
  });

  test('rejects a missing token', async () => {
    await expect(verifyAccessJwt(null, cfg())).rejects.toThrow(/missing/);
  });

  test('rejects a different email', async () => {
    await expect(verifyAccessJwt(await sign({ email: 'x@example.com' }), cfg())).rejects.toThrow(/not allowed/);
  });

  test('rejects a wrong audience', async () => {
    await expect(verifyAccessJwt(await sign({ email: EMAIL }, { aud: 'other' }), cfg())).rejects.toThrow();
  });

  test('rejects a wrong issuer', async () => {
    await expect(verifyAccessJwt(await sign({ email: EMAIL }, { iss: 'https://evil.cloudflareaccess.com' }), cfg())).rejects.toThrow();
  });

  test('rejects an expired token', async () => {
    const t = await sign({ email: EMAIL }, { exp: Math.floor(Date.now() / 1000) - 60 });
    await expect(verifyAccessJwt(t, cfg())).rejects.toThrow();
  });

  test('rejects a token signed by another key', async () => {
    await expect(verifyAccessJwt(await sign({ email: EMAIL }, { key: otherPriv }), cfg())).rejects.toThrow();
  });
});

describe('verifyServiceJwt (MT5 EA via an Access service token)', () => {
  const CLIENT = 'abc123.access';
  const scfg = () => ({ teamDomain: TEAM, aud: AUD, clientId: CLIENT, keys });
  test('accepts the configured service token', async () => {
    expect(await verifyServiceJwt(await sign({ common_name: CLIENT }), scfg())).toBe(CLIENT);
  });
  test('rejects another service token, a user token, and an unset client id', async () => {
    await expect(verifyServiceJwt(await sign({ common_name: 'other.access' }), scfg())).rejects.toThrow(/not allowed/);
    await expect(verifyServiceJwt(await sign({ email: EMAIL }), scfg())).rejects.toThrow(/not allowed/);
    await expect(verifyServiceJwt(await sign({ common_name: CLIENT }), { ...scfg(), clientId: '' })).rejects.toThrow(/not configured/);
  });
  test('rejects a token signed by another key', async () => {
    await expect(verifyServiceJwt(await sign({ common_name: CLIENT }, { key: otherPriv }), scfg())).rejects.toThrow();
  });
});

test('sign-in return path stays on this site', () => {
  expect(sameSitePath('/overlay?desktop=1')).toBe('/overlay?desktop=1');
  expect(sameSitePath(null)).toBe('/');
  for (const bad of ['//evil.com/x', '/\\evil.com', 'https://evil.com/', 'javascript:alert(1)', '/.//evil.com', '/%2e//evil.com', '/./\\evil.com']) expect(sameSitePath(bad)).toBe('/');
});
