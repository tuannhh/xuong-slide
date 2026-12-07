// Kiểm tra làm sạch thiết lập (cleanSpec): mọi giá trị từ form/Telegram/CLI phải bị ép về miền hợp lệ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSpec, hasSources, safeName, SPEC_DEFAULT, LOGO_POSITIONS, LOGO_EXT, SRC_EXT } from '../options.mjs';

const ctx = { themeIds: ['misa-glass', 'ocean-fresh'], fontKeys: ['inter', 'google-sans'] };
const clean = (r) => cleanSpec(r, ctx);

test('mặc định khi rỗng', () => {
  const s = clean({});
  assert.deepEqual(s.pages, { mode: 'auto', count: 20 });
  assert.equal(s.logo.pos, 'top-right');
  assert.equal(s.theme, 'auto');
  assert.equal(s.showProgress, true); assert.equal(s.showPageNumber, true); assert.equal(s.titleUpper, false);
  assert.deepEqual(s.outputs, { html: true, pdf: true, pptx: true });
  assert.equal(s.ai, null);
});

test('6 vị trí logo hợp lệ, giá trị lạ về mặc định', () => {
  for (const p of LOGO_POSITIONS) assert.equal(clean({ logo: { pos: p.id } }).logo.pos, p.id);
  assert.equal(LOGO_POSITIONS.length, 6);
  assert.equal(clean({ logo: { pos: 'middle' } }).logo.pos, 'top-right');
});

test('số trang: 3 chế độ, count phải trong 3–80', () => {
  assert.equal(clean({ pages: { mode: 'keep' } }).pages.mode, 'keep');
  assert.equal(clean({ pages: { mode: 'auto' } }).pages.mode, 'auto');
  assert.deepEqual(clean({ pages: { mode: 'count', count: 12 } }).pages, { mode: 'count', count: 12 });
  assert.throws(() => clean({ pages: { mode: 'count', count: 2 } }), /từ 3 đến 80/);
  assert.throws(() => clean({ pages: { mode: 'count', count: 81 } }), /từ 3 đến 80/);
  assert.throws(() => clean({ pages: { mode: 'count' } }), /từ 3 đến 80/);
  assert.equal(clean({ pages: { mode: 'zzz', count: 999 } }).pages.mode, 'auto');
  assert.equal(clean({ pages: { mode: 'keep', count: 999 } }).pages.count, 20, 'count ngoài khoảng ở chế độ khác bị đưa về 20');
});

test('theme và font phải có trong skill', () => {
  assert.equal(clean({ theme: 'ocean-fresh' }).theme, 'ocean-fresh');
  assert.throws(() => clean({ theme: 'khong-co' }), /Theme/);
  assert.equal(clean({ fonts: { head: 'inter', body: 'google-sans' } }).fonts.head, 'inter');
  assert.throws(() => clean({ fonts: { head: 'comic' } }), /Font/);
});

test('màu nhấn phải #RRGGBB', () => {
  assert.equal(clean({ accent: '#1557f0' }).accent, '#1557f0');
  assert.throws(() => clean({ accent: 'red' }), /#RRGGBB/);
  assert.throws(() => clean({ accent: '#12345' }), /#RRGGBB/);
});

test('nguồn: đường dẫn tuyệt đối, link tài liệu http(s), cắt độ dài', () => {
  assert.throws(() => clean({ sources: { localPaths: ['tai-lieu.docx'] } }), /đường dẫn đầy đủ/);
  assert.doesNotThrow(() => clean({ sources: { localPaths: ['D:\\Tai-lieu\\bai.docx'] } }));
  assert.throws(() => clean({ sources: { links: ['ftp://example.com/x'] } }), /Link tài liệu/);
  assert.throws(() => clean({ sources: { links: ['không phải link'] } }), /Link tài liệu/);
  assert.throws(() => clean({ sources: { links: ['https://user:pass@example.com/x'] } }), /Link tài liệu/, 'không nhận link kèm mật khẩu');
  const L = ['https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit', 'https://gamma.app/docs/Bai-viet-abc123', 'https://example.com/bai-viet?id=1'];
  assert.deepEqual(clean({ sources: { links: [...L, L[2]] } }).sources.links, L, 'nhận Google, Gamma, trang web; bỏ link trùng');
  assert.deepEqual(clean({ sources: { driveLinks: [L[0]] } }).sources.links, [L[0]], 'việc cũ lưu bằng driveLinks vẫn đọc được');
  assert.equal('driveLinks' in clean({ sources: { driveLinks: [L[0]] } }).sources, false);
  assert.equal(clean({ sources: { paste: 'x'.repeat(500000) } }).sources.paste.length, 400000);
  assert.equal(clean({ title: 'a'.repeat(300) }).title.length, 200);
});

test('boolean chỉ nhận boolean thật; PDF/PPTX tắt được, HTML luôn bật', () => {
  const s = clean({ titleUpper: 'true', showProgress: false, showPageNumber: false, outputs: { html: false, pdf: false, pptx: false } });
  assert.equal(s.titleUpper, false, 'chuỗi "true" không phải boolean');
  assert.equal(s.showProgress, false); assert.equal(s.showPageNumber, false);
  assert.deepEqual(s.outputs, { html: true, pdf: false, pptx: false });
});

test('ai ghi đè được; rác bị bỏ', () => {
  assert.deepEqual(clean({ ai: { model: 'opus', effort: 'high' } }).ai, { model: 'opus', effort: 'high' });
  assert.equal(clean({ ai: 'x' }).ai, null);
  assert.equal(clean(null).theme, 'auto');
});

test('hasSources', () => {
  assert.equal(hasSources(clean({})), false);
  assert.equal(hasSources(clean({ sources: { paste: '  ' } })), false);
  assert.equal(hasSources(clean({ sources: { paste: 'nội dung' } })), true);
  assert.equal(hasSources(clean({ sources: { uploads: ['a.docx'] } })), true);
});

test('safeName bỏ ký tự cấm và dấu chấm đầu', () => {
  assert.equal(safeName('a/b\\c:d*e?.docx'), 'a b c d e .docx');
  assert.equal(safeName('..\\..\\x.docx'), 'x.docx');
  assert.equal(safeName('  .hidden  '), 'hidden');
  assert.equal(safeName('a'.repeat(300)).length, 120);
});

test('đuôi file: tài liệu và HTML nhận, SVG/EXE/JS từ chối; logo không nhận SVG', () => {
  for (const f of ['a.docx', 'a.PDF', 'a.pptx', 'a.xlsx', 'a.md', 'a.png', 'bai.html', 'bai.HTM']) assert.ok(SRC_EXT.test(f), f);
  for (const f of ['a.svg', 'a.exe', 'a.js']) assert.ok(!SRC_EXT.test(f), f);
  assert.ok(LOGO_EXT.test('x.webp')); assert.ok(!LOGO_EXT.test('x.svg')); assert.ok(!LOGO_EXT.test('x.gif'));
});

test('SPEC_DEFAULT trả bản mới mỗi lần', () => {
  const a = SPEC_DEFAULT(); a.sources.localPaths.push('x');
  assert.equal(SPEC_DEFAULT().sources.localPaths.length, 0);
});
