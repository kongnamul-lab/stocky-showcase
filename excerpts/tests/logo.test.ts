import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { openDb } from '../src/lib/db.ts';
import { imageSize, logoVersion, removeLogo, setLogo } from '../src/lib/brand.ts';
import { getLogo, trimLogo } from '../src/lib/logo.ts';
import { renderMail, sendCampaign } from '../src/lib/marketing.ts';
import { renderPdf } from '../src/lib/pdf.ts';

const T = 1;
const LOGO = new Uint8Array(Buffer.from(readFileSync(new URL('./fixtures-logo.b64', import.meta.url), 'utf8'), 'base64')); // 120 x 40 PNG
const code = async (fn: () => Promise<unknown>) => { try { await fn(); return 'no-error'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };

test('logo: size read from the file; small, odd or big files are refused', async () => {
  assert.deepEqual(imageSize(LOGO), { mime: 'image/png', width: 120, height: 40 });
  // a minimal JPEG header with an SOF0 of 300 x 90
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 90, 1, 44, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  assert.deepEqual(imageSize(jpg), { mime: 'image/jpeg', width: 300, height: 90 });
  const db = await openDb(':memory:', { seed: true });
  assert.equal(await code(async () => await setLogo(db, T, new TextEncoder().encode('<svg/>'))), 'LOGO_TYPE');
  const tiny = new Uint8Array(LOGO); tiny[23] = 10; // height 10
  assert.equal(await code(async () => await setLogo(db, T, tiny)), 'LOGO_TOO_SMALL');
  assert.equal(await code(async () => await setLogo(db, T, new Uint8Array(1024 * 1024 + 1))), 'LOGO_TOO_LARGE');
});

test('logo: set, version goes up, remove brings the name back', async () => {
  const db = await openDb(':memory:', { seed: true });
  assert.equal(await logoVersion(db, T), 0);
  const v1 = await setLogo(db, T, LOGO);
  assert.ok(v1 > 0);
  assert.equal((await getLogo(db, T))!.width, 120);
  assert.ok(await setLogo(db, T, LOGO) > v1, 'a new upload busts the cache');
  await removeLogo(db, T);
  assert.equal(await logoVersion(db, T), 0);
  assert.equal(await getLogo(db, T), null);
});

test('logo: Basic shows none (Stocky logo instead) but keeps the file for an upgrade', async () => {
  const db = await openDb(':memory:', { seed: true });
  await setLogo(db, T, LOGO);
  await db.prepare('DELETE FROM licenses WHERE tenant_id = ?').run(T);
  await db.prepare("INSERT INTO licenses (tenant_id, plan, seats, starts_on) VALUES (?, 'paid', 1, '2020-01-01')").run(T);
  assert.equal(await logoVersion(db, T), 0);
  assert.equal(await getLogo(db, T), null, 'PDFs and mails fall back to the Stocky mark / brand name');
  await db.prepare('UPDATE licenses SET seats = 3 WHERE tenant_id = ?').run(T);
  assert.equal((await getLogo(db, T))!.width, 120, 'Standard brings the stored logo back');
});

test('mail header: logo when there is one, else the brand name as text', () => {
  const base = { subject: 's', body: 'hi', name: 'K', brand: 'Golden <Crisp>', unsubscribeUrl: '#' };
  const plain = renderMail(base).html;
  assert.match(plain, /font-weight:700;color:#131417">Golden &lt;Crisp&gt;<\/div>/);
  const withLogo = renderMail({ ...base, logoSrc: 'cid:logo@stocky' }).html;
  assert.match(withLogo, /<img src="cid:logo@stocky" alt="Golden &lt;Crisp&gt;" height="48"/);
  assert.match(withLogo, /content="light only"/, 'asks mail apps not to darken the mail');
});

test('campaign carries the logo inline', async () => {
  const db = await openDb(':memory:', { seed: true });
  await setLogo(db, T, LOGO);
  const sent: unknown[] = [];
  const nodemailer = (await import('nodemailer')).default;
  const orig = nodemailer.createTransport;
  process.env.SMTP_URL = 'smtp://x:y@localhost:1';
  (nodemailer as { createTransport: unknown }).createTransport = () => ({ sendMail: async (m: unknown) => { sent.push(m); } });
  try {
    await sendCampaign(db, { tenantId: T, brand: 'B', subject: 's', body: 'b', minVisits: 0, createdBy: 'a@b.co', baseUrl: 'http://x', testTo: 'a@b.co' });
  } finally { (nodemailer as { createTransport: unknown }).createTransport = orig; delete process.env.SMTP_URL; }
  const m = sent[0] as { html: string; attachments: { cid: string }[] };
  assert.ok(m.html.includes('cid:logo@stocky'));
  assert.ok(m.attachments.some((a) => a.cid === 'logo@stocky'));
  // a real test mail counts toward the monthly marketing limit
  assert.equal(Number((await db.prepare('SELECT COALESCE(SUM(n), 0) n FROM mail_log WHERE tenant_id = ?').get(T) as { n: number }).n), 1);
});

test('pdf: renders with and without a logo', async () => {
  const r = { title: 'Stock', brand: 'B', info: [], sections: [{ note: 'x' }], generated: 'now', pageLabel: (p: number, n: number) => `${p}/${n}` };
  const a = await renderPdf(r, 'en');
  const b = await renderPdf({ ...r, logo: LOGO }, 'en');
  assert.ok(a.subarray(0, 4).toString() === '%PDF' && b.subarray(0, 4).toString() === '%PDF');
  assert.ok(b.length > a.length, 'the logo is embedded');
});

test('logo: the blank border is cut so the logo lines up with the text', async () => {
  const sharp = (await import('sharp')).default;
  const dot = await sharp({ create: { width: 40, height: 40, channels: 4, background: '#131417' } }).png().toBuffer();
  const padded = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: dot, left: 60, top: 30 }]).png().toBuffer();
  assert.deepEqual(imageSize(await trimLogo(new Uint8Array(padded))), { mime: 'image/png', width: 40, height: 40 });
  const broken = new Uint8Array([1, 2, 3]);
  assert.equal(await trimLogo(broken), broken, 'a file sharp cannot read is kept as uploaded');
});
