import { describe, expect, test } from 'vitest';
import { pushRequest, vapidJwt } from './push';

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

describe('Web Push (VAPID, no payload)', async () => {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = JSON.stringify(await crypto.subtle.exportKey('jwk', kp.privateKey));
  const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc:def';

  test('JWT: ES256, audience = push service origin, 12 h expiry, verifies with the public key', async () => {
    const jwt = await vapidJwt(ENDPOINT, jwk, 1_800_000_000_000);
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(new TextDecoder().decode(b64url(h)))).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(new TextDecoder().decode(b64url(p)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 12 * 3600, sub: 'https://tradegate.cc.cd' });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, b64url(s), new TextEncoder().encode(`${h}.${p}`));
    expect(ok).toBe(true);
  });

  test('request: empty body, TTL, urgency and vapid authorization with the public key', async () => {
    const r = await pushRequest(ENDPOINT, jwk, 'PUBKEY');
    expect(r.method).toBe('POST');
    expect(r.headers.get('TTL')).toBe('86400');
    expect(r.headers.get('Urgency')).toBe('high');
    expect(r.headers.get('Authorization')).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=PUBKEY$/);
    expect(await r.text()).toBe('');
  });
});
