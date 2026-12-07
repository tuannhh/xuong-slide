// Kiểm thử giao diện MDS (tĩnh, không cần Chrome/claude): token đang dùng đều có thật, không khai báo token song song, icon có trong bộ MDS,
// mã giao diện không dùng innerHTML, tài sản MDS đã đồng bộ. Đây là các điểm "tự grep" mà checklist skill misa-design-system yêu cầu.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WEB = path.resolve(import.meta.dirname, '..', '..', 'web');
const read = (...p) => fs.readFileSync(path.join(WEB, ...p), 'utf8');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const handWritten = [path.join(WEB, 'app.js'), ...walk(path.join(WEB, 'ui'))];

test('tài sản MDS đã đồng bộ: tokens, base-colors, theme blue, font Inter, icon', () => {
  for (const f of ['mds/tokens.css', 'mds/base-colors.css', 'mds/themes/blue.css', 'mds/fonts/inter.css', 'mds/fonts/InterVariable.woff2', 'mds/fonts/InterVariable-Italic.woff2', 'mds/icons.js']) assert.ok(fs.existsSync(path.join(WEB, f)), `thiếu web/${f} — chạy node tools/web/sync-mds.mjs`);
  assert.equal(fs.readdirSync(path.join(WEB, 'mds', 'themes')).filter((f) => f.endsWith('.css')).length, 11);
});

test('style.css và mã giao diện chỉ DÙNG token --mds-*, không khai báo lại (không có bộ token song song)', () => {
  const css = read('style.css');
  const declared = [...css.matchAll(/(--mds-[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
  assert.deepEqual(declared, [], `style.css không được khai báo token MDS: ${declared.join(', ')}`);
  for (const f of handWritten) assert.ok(!/(--mds-[a-z0-9-]+)\s*:/.test(fs.readFileSync(f, 'utf8').replace(/var\(--mds-[a-z0-9-]+\)/g, '')), `${path.basename(f)} khai báo token MDS`);
});

test('mọi var(--mds-*) trong style.css đều có định nghĩa trong token/theme của MDS (bắt lỗi gõ sai tên token)', () => {
  const defined = new Set();
  for (const f of ['mds/tokens.css', 'mds/base-colors.css', 'mds/themes/blue.css']) for (const m of read(f).matchAll(/(--mds-[a-z0-9-]+)\s*:/g)) defined.add(m[1]);
  const used = new Set([...read('style.css').matchAll(/var\((--mds-[a-z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((t) => !defined.has(t));
  assert.deepEqual(missing, [], `token không tồn tại trong MDS: ${missing.join(', ')}`);
});

test('icon dùng trong giao diện đều có trong bộ icon MDS đã xác minh', async () => {
  const { ICON_REGISTRY } = await import(pathToFileURL(path.join(WEB, 'mds', 'icons.js')).href);
  const src = [read('index.html'), ...handWritten.map((f) => fs.readFileSync(f, 'utf8'))].join('\n');
  const names = new Set([...src.matchAll(/icon\('([a-z0-9-]+)'/g)].map((m) => m[1]));
  for (const m of src.matchAll(/data-icon="([a-z0-9-]+)"/g)) names.add(m[1]);
  for (const m of src.matchAll(/icon:\s*'([a-z0-9-]+)'/g)) names.add(m[1]);
  const missing = [...names].filter((n) => !ICON_REGISTRY[n]);
  assert.deepEqual(missing, [], `icon chưa có trong web/mds/icons.js: ${missing.join(', ')}`);
  for (const n of Object.keys(ICON_REGISTRY)) assert.equal(ICON_REGISTRY[n].attrs['stroke-width'], '1.5', `icon ${n} phải stroke 1.5`);
});

test('mã giao diện viết tay không dùng innerHTML/outerHTML/insertAdjacentHTML/document.write; không inline SVG tự vẽ ngoài ngoại lệ', () => {
  for (const f of handWritten) {
    const code = fs.readFileSync(f, 'utf8');
    assert.ok(!/\.(inner|outer)HTML\s*[+]?=|insertAdjacentHTML|document\.write/.test(code), `${path.basename(f)} dùng API chèn HTML`);
  }
  const app = read('app.js');
  assert.ok(!/<svg|createElementNS/.test(app), 'app.js không tự vẽ SVG: dùng icon() của bộ MDS');
});

test('control gốc trình duyệt không lộ ra: không còn <select> trần và không có class .btn/.tg kiểu cũ', () => {
  const html = read('index.html');
  assert.ok(!/<select\b/.test(html), 'dùng .mds-select (MSelect), không dùng <select> trần');
  assert.ok(!/class="([^"]*\s)?(btn|tg|opt|pill)(\s[^"]*)?"/.test(html), 'class kiểu cũ còn sót trong index.html');
  assert.ok(/mds\/tokens\.css/.test(html) && /mds\/themes\/blue\.css/.test(html) && /mds\/fonts\/inter\.css/.test(html));
});

test('khung app khóa 1 viewport: html/body overflow hidden, vùng .scroll có relative + min-height:0', () => {
  const css = read('style.css');
  assert.match(css, /html,body\{[^}]*overflow:hidden/);
  assert.match(css, /\.scroll\{[^}]*position:relative[^}]*min-height:0[^}]*overflow-y:auto/);
  assert.ok(!/min-height:\s*100vh|min-h-screen/.test(css), 'cấm min-height:100vh cho shell');
});
