import { DEFAULT_CURRENCY, isCurrency, type Currency } from './currency.ts';
import type { Db } from './db.ts';
import { DomainError } from './domain.ts';
import { featureGate } from './features.ts';

export async function getCurrency(db: Db, tenantId: number): Promise<Currency> {
  const r = await db.prepare('SELECT currency FROM tenants WHERE id = ?').get(tenantId) as { currency: string } | undefined;
  return r && isCurrency(r.currency) ? r.currency : DEFAULT_CURRENCY;
}

/** Changes how every amount of the brand is labelled. Amounts are NOT converted. */
export async function setCurrency(db: Db, tenantId: number, currency: string): Promise<void> {
  if (!isCurrency(currency)) return;
  await db.prepare('UPDATE tenants SET currency = ? WHERE id = ?').run(currency, tenantId);
}

/** Renames the brand (side menu, brand list, PDFs, mails). Returns the old and new name; spaces are tidied, 1–80 characters. */
export async function renameBrand(db: Db, tenantId: number, raw: string): Promise<{ from: string; to: string }> {
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) throw new DomainError('BRAND_REQUIRED');
  if ([...name].length > 80) throw new DomainError('BRAND_TOO_LONG');
  const r = await db.prepare('SELECT name FROM tenants WHERE id = ?').get(tenantId) as { name: string } | undefined;
  if (!r) throw new DomainError('BRAND_NOT_FOUND');
  if (r.name !== name) await db.prepare('UPDATE tenants SET name = ? WHERE id = ?').run(name, tenantId);
  return { from: r.name, to: name };
}

/** Logo files: PNG (transparent background is best) or JPG, at most 1 MB, at least 40 px high. */
export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_MIN_H = 40;
export type Logo = { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg'; ver: number; width: number; height: number };

/** Width and height read from the file itself (PNG header, or the JPEG frame marker). */
export function imageSize(b: Uint8Array): { mime: 'image/png' | 'image/jpeg'; width: number; height: number } | null {
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { mime: 'image/png', width: u32(16), height: u32(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC)
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { mime: 'image/jpeg', height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}

/** Version number for cache busting (0 = no logo, or the plan does not include it). */
export async function logoVersion(db: Db, tenantId: number): Promise<number> {
  return await featureGate(db, tenantId, 'logo') === 'on' ? await storedVersion(db, tenantId) : 0;
}
async function storedVersion(db: Db, tenantId: number): Promise<number> {
  const r = await db.prepare("SELECT CASE WHEN logo IS NULL OR length(logo) = 0 THEN 0 ELSE logo_ver END AS v FROM tenants WHERE id = ?").get(tenantId) as { v: number } | undefined;
  return r?.v ?? 0;
}

export async function setLogo(db: Db, tenantId: number, bytes: Uint8Array): Promise<number> {
  if (!bytes.length) throw new DomainError('IMAGE_EMPTY');
  if (bytes.length > LOGO_MAX_BYTES) throw new DomainError('LOGO_TOO_LARGE');
  const sz = imageSize(bytes);
  if (!sz) throw new DomainError('LOGO_TYPE');
  if (sz.height < LOGO_MIN_H || sz.width < LOGO_MIN_H) throw new DomainError('LOGO_TOO_SMALL');
  await db.prepare('UPDATE tenants SET logo = ?, logo_mime = ?, logo_ver = logo_ver + 1 WHERE id = ?').run(bytes, sz.mime, tenantId);
  return await storedVersion(db, tenantId);
}
export async function removeLogo(db: Db, tenantId: number): Promise<void> {
  await db.prepare("UPDATE tenants SET logo = NULL, logo_mime = '', logo_ver = logo_ver + 1 WHERE id = ?").run(tenantId);
}
