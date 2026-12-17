import type { Db } from './db.ts';
import { DomainError } from './domain.ts';

/** Pictures are kept exactly as uploaded (no resizing or re-encoding), so one may be this big. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** A mail carries its pictures inside it (about a third bigger once encoded), so the pictures of one mail stay under this,
 *  which keeps the whole mail near 20 MB: what Outlook.com and most inboxes still accept. */
export const MAX_IMAGES_PER_MAIL = 5;
export const MAX_MAIL_IMAGE_BYTES = 15 * 1024 * 1024;

/** width/height: the picture's own size in pixels (0 = could not be read) */
export type MailImage = { id: number; mime: string; alt: string; size: number; width: number; height: number };
export type MailImageData = MailImage & { bytes: Uint8Array };

/** Reads the type from the first bytes instead of trusting the file name or the browser. */
export function sniffImage(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

/** The picture's own size in pixels, read from its header (PNG, GIF, JPEG, WebP). [0, 0] when it cannot be read. */
export function imageSize(b: Uint8Array): [number, number] {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const le16 = (i: number) => b[i] | (b[i + 1] << 8);
  const le24 = (i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  const be32 = (i: number) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  switch (sniffImage(b)) {
    case 'image/png': return b.length >= 24 ? [be32(16), be32(20)] : [0, 0];
    case 'image/gif': return b.length >= 10 ? [le16(6), le16(8)] : [0, 0];
    case 'image/jpeg': {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        // start of frame (baseline, progressive …), not DHT/JPG/DAC
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [u16(i + 7), u16(i + 5)];
        i += 2 + u16(i + 2);
      }
      return [0, 0];
    }
    case 'image/webp': {
      const kind = String.fromCharCode(...b.slice(12, 16));
      if (kind === 'VP8 ' && b.length >= 30) return [le16(26) & 0x3fff, le16(28) & 0x3fff];
      if (kind === 'VP8L' && b.length >= 25) { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
      if (kind === 'VP8X' && b.length >= 30) return [le24(24) + 1, le24(27) + 1];
      return [0, 0];
    }
    default: return [0, 0];
  }
}

const cleanAlt = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);

export async function saveMailImage(db: Db, tenantId: number, bytes: Uint8Array, alt: string, by: string): Promise<MailImage> {
  if (bytes.length === 0) throw new DomainError('IMAGE_EMPTY');
  if (bytes.length > MAX_IMAGE_BYTES) throw new DomainError('IMAGE_TOO_LARGE');
  const mime = sniffImage(bytes);
  if (!mime) throw new DomainError('IMAGE_TYPE');
  const id = Number((await db.prepare('INSERT INTO mail_images (tenant_id, mime, bytes, alt, created_by) VALUES (?, ?, ?, ?, ?)').run(tenantId, mime, bytes, cleanAlt(alt), by)).lastInsertRowid);
  const [width, height] = imageSize(bytes);
  return { id, mime, alt: cleanAlt(alt), size: bytes.length, width, height };
}

export async function getMailImage(db: Db, tenantId: number, id: number): Promise<MailImageData | null> {
  const r = await db.prepare('SELECT id, mime, alt, bytes FROM mail_images WHERE id = ? AND tenant_id = ?').get(id, tenantId) as { id: number; mime: string; alt: string; bytes: Uint8Array } | undefined;
  if (!r) return null;
  const [width, height] = imageSize(r.bytes);
  return { id: r.id, mime: r.mime, alt: r.alt, bytes: r.bytes, size: r.bytes.length, width, height };
}

export async function setMailImageAlt(db: Db, tenantId: number, id: number, alt: string): Promise<void> {
  const r = await db.prepare('UPDATE mail_images SET alt = ? WHERE id = ? AND tenant_id = ?').run(cleanAlt(alt), id, tenantId);
  if (!r.changes) throw new DomainError('IMAGE_NOT_FOUND');
}

const TOKEN = /\{image:(\d+)\}/g;
/** The picture ids a mail body uses, in order, each once. */
export function imageIdsIn(body: string): number[] {
  return [...new Set([...body.matchAll(TOKEN)].map((m) => Number(m[1])))];
}

/** The pictures of this brand that the body uses. Unknown ids (or another brand's) are simply left out. */
export async function imagesFor(db: Db, tenantId: number, body: string): Promise<Map<number, MailImageData>> {
  const out = new Map<number, MailImageData>();
  const ids = imageIdsIn(body);
  if (ids.length > MAX_IMAGES_PER_MAIL) throw new DomainError('TOO_MANY_IMAGES');
  for (const id of ids) { const im = await getMailImage(db, tenantId, id); if (im) out.set(id, im); }
  if ([...out.values()].reduce((s, i) => s + i.size, 0) > MAX_MAIL_IMAGE_BYTES) throw new DomainError('IMAGES_TOO_LARGE');
  return out;
}

export { TOKEN as IMAGE_TOKEN };
