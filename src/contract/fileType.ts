// What a stored original is, from its first bytes. The type a browser reports comes from the file
// name, and the type in a backup file is whatever the file says, so neither is trusted.

/**
 * The type of a file from its first bytes. The type the browser reports comes from the file name,
 * so a file that is not a PDF or one of these photo formats is refused whatever it is called.
 */
export function detectMimeType(bytes: ArrayBuffer): string | null {
  const head = new Uint8Array(bytes.slice(0, 12));
  const startsWith = (...signature: number[]) => signature.every((byte, i) => head[i] === byte);
  if (startsWith(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (startsWith(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...head.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (String.fromCharCode(...head.slice(4, 8)) === 'ftyp' && /^(?:hei|hev|mif|msf|avif)/.test(String.fromCharCode(...head.slice(8, 12)))) return 'image/heic';
  return null;
}

/**
 * The type a restored original is stored with: what its bytes are, never what the backup says. Bytes
 * that are none of the known kinds are kept as plain bytes, which a browser only ever downloads, so
 * a crafted backup cannot store a page (text/html, image/svg+xml) that would run in this app's origin.
 */
export const INERT_TYPE = 'application/octet-stream';
export const restoredType = (bytes: ArrayBuffer): string => detectMimeType(bytes) ?? INERT_TYPE;
