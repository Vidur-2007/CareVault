// Sending one Web Push message: the payload encrypted for the browser (RFC 8291, aes128gcm) and the
// request signed with the server's VAPID key (RFC 8292). Node's own crypto, no library.
//
// The payload is always the same words (PUSH_TEXT): it never names a medicine, a person or a time.
// The push service (Google, Mozilla, Apple or Microsoft) sees only that a message was sent to a
// browser, and its encrypted bytes.
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from 'node:crypto';

/** What a dose reminder says, and all it says. The service worker (public/push-sw.js) shows the same. */
export const PUSH_TEXT = { title: 'CareVault', body: 'A dose is due. Open CareVault to see which.' } as const;

/** How long a push service keeps a message for a browser that is offline: half an hour, the reminder's window. */
export const PUSH_TTL_SECONDS = 30 * 60;

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const unb64 = (text: string) => Buffer.from(text, 'base64url');
const hmac = (key: Uint8Array, data: Uint8Array) => createHmac('sha256', key).update(data).digest();

export interface PushTarget {
  endpoint: string;
  /** The browser's public key (P-256, uncompressed, base64url). */
  p256dh: string;
  /** The browser's authentication secret (16 bytes, base64url). */
  auth: string;
}

/**
 * The encrypted body for one browser (RFC 8291 section 3 and RFC 8188): salt, record size, the
 * server's one-time public key, then one AES-128-GCM record. `fixed` is for the RFC's test vector only.
 */
export function encryptPayload(
  plaintext: Uint8Array,
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  fixed?: { serverPrivateKey: Uint8Array; salt: Uint8Array },
): Buffer {
  const uaPublic = unb64(target.p256dh);
  const authSecret = unb64(target.auth);
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('The browser key is not a P-256 public key.');
  if (authSecret.length !== 16) throw new Error('The browser secret is not 16 bytes.');
  const ecdh = createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(Buffer.from(fixed.serverPrivateKey));
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const ecdhSecret = ecdh.computeSecret(uaPublic);
  const salt = fixed ? Buffer.from(fixed.salt) : randomBytes(16);

  const prkKey = hmac(authSecret, ecdhSecret);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);

  const recordSize = 4096;
  // One record, the last: the content, then the delimiter 0x02.
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(recordSize, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

export interface VapidKeys {
  /** The server's public key, P-256 uncompressed, base64url (the browser subscribes with it). */
  publicKey: string;
  /** Its private key: the 32-byte scalar, base64url. */
  privateKey: string;
  /** Who runs the server, for the push services: a mailto: or https: address. */
  subject: string;
}

/** A new VAPID key pair (scripts/push-keys.ts). */
export function generateVapidKeys(): Pick<VapidKeys, 'publicKey' | 'privateKey'> {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { publicKey: b64(ecdh.getPublicKey()), privateKey: b64(ecdh.getPrivateKey()) };
}

/** Whether this is a P-256 public key, uncompressed, base64url. */
export function validPublicKey(publicKey: string): boolean {
  const bytes = /^[A-Za-z0-9_-]{87}$/.test(publicKey) ? unb64(publicKey) : null;
  return bytes?.length === 65 && bytes[0] === 4;
}

/** Whether the keys are a matching P-256 pair. */
export function validVapidKeys(publicKey: string, privateKey: string): boolean {
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(unb64(privateKey));
    return b64(ecdh.getPublicKey()) === publicKey;
  } catch {
    return false;
  }
}

/** The Authorization header for one push service (RFC 8292): a JWT signed with ES256, valid 12 hours. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now: Date): string {
  const publicKey = unb64(keys.publicKey);
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: b64(publicKey.subarray(1, 33)), y: b64(publicKey.subarray(33, 65)), d: keys.privateKey,
  };
  const key = createPrivateKey({ key: jwk, format: 'jwk' });
  const header = b64(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64(Buffer.from(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
    sub: keys.subject,
  })));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64(signature)}, k=${keys.publicKey}`;
}

/**
 * sent: the push service took it. gone: the subscription has ended (404 or 410), so the device is
 * forgotten. failed: anything else (the service busy, the network); not tried again, so a reminder
 * is never sent twice.
 */
export type SendResult = 'sent' | 'gone' | 'failed';
export type PushSender = (target: PushTarget) => Promise<SendResult>;

export function createPushSender(keys: VapidKeys, options: { fetch?: typeof fetch; now?: () => Date; timeoutMs?: number } = {}): PushSender {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());
  const payload = Buffer.from(JSON.stringify(PUSH_TEXT));
  return async (target) => {
    try {
      const response = await doFetch(target.endpoint, {
        method: 'POST',
        headers: {
          authorization: vapidAuthorization(target.endpoint, keys, now()),
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: String(PUSH_TTL_SECONDS),
          urgency: 'high',
        },
        body: new Uint8Array(encryptPayload(payload, target)),
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });
      if (response.status === 404 || response.status === 410) return 'gone';
      return response.ok ? 'sent' : 'failed';
    } catch {
      return 'failed';
    }
  };
}
