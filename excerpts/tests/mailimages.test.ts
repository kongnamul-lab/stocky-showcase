import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../src/lib/db.ts';
import { imageIdsIn, imageSize, imagesFor, saveMailImage, setMailImageAlt, sniffImage } from '../src/lib/mailimages.ts';
import { renderMail, sendCampaign } from '../src/lib/marketing.ts';

const T = 1;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const code = async (fn: () => Promise<unknown>) => { try { await fn(); return 'no-error'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };

test('images: type comes from the bytes, not the name', async () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(JPG), 'image/jpeg');
  assert.equal(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  const db = await openDb(':memory:', { seed: true });
  assert.equal(await code(async () => await saveMailImage(db, T, new TextEncoder().encode('<html>'), 'x', 'me')), 'IMAGE_TYPE');
  assert.equal(await code(async () => await saveMailImage(db, T, new Uint8Array(11 * 1024 * 1024).fill(0xff), 'x', 'me')), 'IMAGE_TOO_LARGE');
});

test('images: a mail only uses its own brand’s pictures, at most 5', async () => {
  const db = await openDb(':memory:', { seed: true });
  const a = await saveMailImage(db, T, PNG, 'burger', 'me');
  await db.prepare("INSERT INTO tenants (id, name) VALUES (99, 'Other')").run();
  const other = await saveMailImage(db, 99, JPG, 'x', 'me');
  const body = `hi\n{image:${a.id}}\n{image:${other.id}}\n{image:${a.id}}`;
  assert.deepEqual(imageIdsIn(body), [a.id, other.id]);
  assert.deepEqual([...(await imagesFor(db, T, body)).keys()], [a.id]);
  const parts: string[] = [];
  for (let i = 0; i < 6; i++) parts.push(`{image:${(await saveMailImage(db, T, PNG, '', 'me')).id}}`);
  const six = parts.join('\n');
  assert.equal(await code(async () => await imagesFor(db, T, six)), 'TOO_MANY_IMAGES');
  await setMailImageAlt(db, T, a.id, ' new\nalt ');
  assert.equal((await imagesFor(db, T, `{image:${a.id}}`)).get(a.id)!.alt, 'new alt');
  assert.equal(await code(async () => await setMailImageAlt(db, T, other.id, 'x')), 'IMAGE_NOT_FOUND');
});

test('render: pictures inline by cid, alt is escaped, typed HTML stays text', () => {
  const images = new Map([[7, { alt: 'a"><script>' }]]);
  const m = renderMail({ subject: 's', body: 'Hi {name} <b>x</b>\n{image:7}\n{image:8}\nbye', name: 'Kim', brand: 'B', unsubscribeUrl: 'http://u', images });
  assert.match(m.html, /<img src="cid:img7@stocky" alt="a&quot;&gt;&lt;script&gt;"/);
  assert.ok(!m.html.includes('<script>') && !m.html.includes('<b>'));
  assert.ok(!m.html.includes('{image:8}'), 'unknown picture is dropped');
  assert.match(m.text, /\[a"><script>\]/);
  const p = renderMail({ subject: 's', body: '{image:7}', name: 'K', brand: 'B', unsubscribeUrl: '#', images, imageSrc: (id) => `/api/marketing/images/${id}` });
  assert.match(p.html, /src="\/api\/marketing\/images\/7"/);
});

test('send: a test goes to the sender or the brand team only, and a bad address is refused', async () => {
  const db = await openDb(':memory:', { seed: true });
  const im = await saveMailImage(db, T, PNG, 'p', 'me');
  const base = { tenantId: T, brand: 'B', subject: 's', body: `x\n{image:${im.id}}`, minVisits: 0, createdBy: 'boss@shop.com', baseUrl: 'http://x' };
  const r = await sendCampaign(db, { ...base, testTo: 'Boss@Shop.com' });
  assert.equal(r.test, true); assert.equal(r.sent, 1);
  const team = (await db.prepare('SELECT u.email e FROM users u JOIN memberships m ON m.user_id = u.id WHERE m.tenant_id = ? LIMIT 1').get(T)) as { e: string };
  assert.equal((await sendCampaign(db, { ...base, testTo: team.e })).sent, 1);
  await assert.rejects(sendCampaign(db, { ...base, testTo: 'stranger@else.com' }), (e: { code?: string }) => e.code === 'TEST_TO_NOT_TEAM');
  await assert.rejects(sendCampaign(db, { ...base, testTo: 'not-an-address' }), (e: { code?: string }) => e.code === 'BAD_EMAIL');
});

test('images: kept as uploaded, with their own size read from the file', async () => {
  const png = new Uint8Array(33); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x07, 0xd0, 0, 0, 0x03, 0x20]);
  assert.deepEqual(imageSize(png), [2000, 800]);
  const gif = new TextEncoder().encode('GIF89a'); const g = new Uint8Array(13); g.set(gif); g.set([0x40, 0x01, 0xf0, 0x00], 6);
  assert.deepEqual(imageSize(g), [320, 240]);
  // JPEG: SOI, APP0 (length 4), SOF0 with height 300, width 1600
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0x2c, 0x06, 0x40, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(jpg), [1600, 300]);
  const webp = new Uint8Array(30); webp.set(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8X')); webp.set([0x1f, 0x03, 0, 0xc7, 0, 0], 24);
  assert.deepEqual(imageSize(webp), [800, 200]);
  assert.deepEqual(imageSize(JPG), [0, 0]);
  const db = await openDb(':memory:', { seed: true });
  const saved = await saveMailImage(db, T, png, 'wide', 'me');
  assert.deepEqual([saved.width, saved.height], [2000, 800]);
  const back = (await imagesFor(db, T, `{image:${saved.id}}`)).get(saved.id)!;
  assert.deepEqual(back.bytes, png, 'bytes are not changed');
});

test('render: a picture shows at its own width, and only a wider one is fitted to the mail', () => {
  const html = (width?: number) => renderMail({ subject: 's', body: '{image:1}', name: 'K', brand: 'B', unsubscribeUrl: '#', images: new Map([[1, { alt: '', width }]]) }).html;
  assert.match(html(300), /width="300" style="display:block;width:300px;max-width:100%/);
  assert.match(html(2000), /width="560" style="display:block;width:2000px;max-width:100%/);
  assert.match(html(), /<img [^>]*style="display:block;max-width:100%;height:auto/);
  assert.ok(!html(300).includes('width:100%;max-width:560px'));
});
