import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../src/lib/db.ts';
import { imageIdsIn, imagesFor, saveMailImage, setMailImageAlt, sniffImage } from '../src/lib/mailimages.ts';
import { renderMail, sendCampaign } from '../src/lib/marketing.ts';

const T = 1;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const code = (fn: () => unknown) => { try { fn(); return 'no-error'; } catch (e) { return (e as { code?: string }).code ?? String(e); } };

test('images: type comes from the bytes, not the name', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(JPG), 'image/jpeg');
  assert.equal(sniffImage(new TextEncoder().encode('<svg onload=alert(1)>')), null);
  const db = openDb(':memory:', { seed: true });
  assert.equal(code(() => saveMailImage(db, T, new TextEncoder().encode('<html>'), 'x', 'me')), 'IMAGE_TYPE');
  assert.equal(code(() => saveMailImage(db, T, new Uint8Array(3 * 1024 * 1024).fill(0xff), 'x', 'me')), 'IMAGE_TOO_LARGE');
});

test('images: a mail only uses its own brand’s pictures, at most 5', () => {
  const db = openDb(':memory:', { seed: true });
  const a = saveMailImage(db, T, PNG, 'burger', 'me');
  db.prepare("INSERT INTO tenants (id, name) VALUES (99, 'Other')").run();
  const other = saveMailImage(db, 99, JPG, 'x', 'me');
  const body = `hi\n{image:${a.id}}\n{image:${other.id}}\n{image:${a.id}}`;
  assert.deepEqual(imageIdsIn(body), [a.id, other.id]);
  assert.deepEqual([...imagesFor(db, T, body).keys()], [a.id]);
  const six = Array.from({ length: 6 }, () => `{image:${saveMailImage(db, T, PNG, '', 'me').id}}`).join('\n');
  assert.equal(code(() => imagesFor(db, T, six)), 'TOO_MANY_IMAGES');
  setMailImageAlt(db, T, a.id, ' new\nalt ');
  assert.equal(imagesFor(db, T, `{image:${a.id}}`).get(a.id)!.alt, 'new alt');
  assert.equal(code(() => setMailImageAlt(db, T, other.id, 'x')), 'IMAGE_NOT_FOUND');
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

test('send: a test goes to the address typed, and a bad address is refused', async () => {
  const db = openDb(':memory:', { seed: true });
  const im = saveMailImage(db, T, PNG, 'p', 'me');
  const base = { tenantId: T, brand: 'B', subject: 's', body: `x\n{image:${im.id}}`, minVisits: 0, createdBy: 'me', baseUrl: 'http://x' };
  const r = await sendCampaign(db, { ...base, testTo: 'boss@shop.com' });
  assert.equal(r.test, true); assert.equal(r.sent, 1);
  await assert.rejects(sendCampaign(db, { ...base, testTo: 'not-an-address' }), (e: { code?: string }) => e.code === 'BAD_EMAIL');
});
