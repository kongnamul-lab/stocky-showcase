import type { Db } from './db.ts';
import { DomainError } from './domain.ts';

/** One picture is at most this big after the browser has shrunk it. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** A mail carries its pictures inside it, so keep the whole mail small enough for every inbox. */
export const MAX_IMAGES_PER_MAIL = 5;
export const MAX_MAIL_IMAGE_BYTES = 5 * 1024 * 1024;

export type MailImage = { id: number; mime: string; alt: string; size: number };
export type MailImageData = MailImage & { bytes: Uint8Array };

/** Reads the type from the first bytes instead of trusting the file name or the browser. */
export function sniffImage(b: Uint8Array): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

const cleanAlt = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);

export function saveMailImage(db: Db, tenantId: number, bytes: Uint8Array, alt: string, by: string): MailImage {
  if (bytes.length === 0) throw new DomainError('IMAGE_EMPTY');
  if (bytes.length > MAX_IMAGE_BYTES) throw new DomainError('IMAGE_TOO_LARGE');
  const mime = sniffImage(bytes);
  if (!mime) throw new DomainError('IMAGE_TYPE');
  const id = Number(db.prepare('INSERT INTO mail_images (tenant_id, mime, bytes, alt, created_by) VALUES (?, ?, ?, ?, ?)').run(tenantId, mime, bytes, cleanAlt(alt), by).lastInsertRowid);
  return { id, mime, alt: cleanAlt(alt), size: bytes.length };
}

export function getMailImage(db: Db, tenantId: number, id: number): MailImageData | null {
  const r = db.prepare('SELECT id, mime, alt, bytes FROM mail_images WHERE id = ? AND tenant_id = ?').get(id, tenantId) as { id: number; mime: string; alt: string; bytes: Uint8Array } | undefined;
  return r ? { id: r.id, mime: r.mime, alt: r.alt, bytes: r.bytes, size: r.bytes.length } : null;
}

export function setMailImageAlt(db: Db, tenantId: number, id: number, alt: string): void {
  const r = db.prepare('UPDATE mail_images SET alt = ? WHERE id = ? AND tenant_id = ?').run(cleanAlt(alt), id, tenantId);
  if (!r.changes) throw new DomainError('IMAGE_NOT_FOUND');
}

const TOKEN = /\{image:(\d+)\}/g;
/** The picture ids a mail body uses, in order, each once. */
export function imageIdsIn(body: string): number[] {
  return [...new Set([...body.matchAll(TOKEN)].map((m) => Number(m[1])))];
}

/** The pictures of this brand that the body uses. Unknown ids (or another brand's) are simply left out. */
export function imagesFor(db: Db, tenantId: number, body: string): Map<number, MailImageData> {
  const out = new Map<number, MailImageData>();
  const ids = imageIdsIn(body);
  if (ids.length > MAX_IMAGES_PER_MAIL) throw new DomainError('TOO_MANY_IMAGES');
  for (const id of ids) { const im = getMailImage(db, tenantId, id); if (im) out.set(id, im); }
  if ([...out.values()].reduce((s, i) => s + i.size, 0) > MAX_MAIL_IMAGE_BYTES) throw new DomainError('IMAGES_TOO_LARGE');
  return out;
}

export { TOKEN as IMAGE_TOKEN };
