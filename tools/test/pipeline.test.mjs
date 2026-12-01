// Kiểm tra phần thuần của pipeline: CSS vị trí logo, ẩn tiến trình/số trang, đếm slide, ghi đè khối CSS, khoá deck.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xslide-pipe-'));
process.env.XSLIDE_DATA_DIR = path.join(tmp, 'data');
process.env.XSLIDE_CONFIG_DIR = path.join(tmp, 'conf');
const { logoCss, appBlock, writeCustomCss, applyDeckOptions, countSlides, authorPrompt, fixPrompt, slugify } = await import('../pipeline.mjs');
const { SPEC_DEFAULT } = await import('../options.mjs');
const { trySkillDir, themes } = await import('../skill.mjs');

test('logoCss: 6 vị trí', () => {
  const css = (p, o = { footer: true }) => logoCss(p, 4.6, o);
  assert.match(css('top-left'), /top:16px;bottom:auto/); assert.match(css('top-left'), /left:48px;right:auto/);
  assert.match(css('top-right'), /right:48px;left:auto/);
  assert.match(css('top-center'), /left:calc\(50% - 220px\)/);
  assert.match(css('bottom-left'), /top:auto;bottom:72px/); assert.match(css('bottom-left'), /\.src\{left:/);
  assert.match(css('bottom-right'), /\.src\{right:/);
  assert.match(css('bottom-center'), /\.src\{right:calc\(50% \+ 250px\)/);
  assert.match(css('bottom-center', { footer: false }), /bottom:28px/, 'không có chân trang thì logo sát đáy hơn');
  assert.doesNotMatch(css('top-left'), /padding-bottom/, 'vị trí trên không đệm đáy');
  assert.match(css('bottom-left'), /padding-bottom:150px/);
});

test('logoCss: logo rộng bị kẹp 440 px, logo vuông không nhỏ hơn 110 px', () => {
  assert.match(logoCss('top-left', 10, { footer: true }), /#logo\{width:440px/);
  assert.match(logoCss('top-left', 1, { footer: true }), /#logo\{width:110px/);
});

test('appBlock: ẩn tiến trình và số trang theo lựa chọn', () => {
  const s = SPEC_DEFAULT();
  let b = appBlock(s, { ratio: 2, hasLogo: false });
  assert.doesNotMatch(b, /display:none/);
  s.showProgress = false; b = appBlock(s, { ratio: 2, hasLogo: false });
  assert.match(b, /#foot \.parts\{display:none\}/); assert.doesNotMatch(b, /#foot \.pg/);
  s.showPageNumber = false; b = appBlock(s, { ratio: 2, hasLogo: false });
  assert.match(b, /#foot \.pg\{display:none\}/);
  s.showProgress = true; s.showPageNumber = true;
  assert.match(appBlock(s, { ratio: 2, hasLogo: true }), /#logo\{/);
  assert.doesNotMatch(appBlock(s, { ratio: 2, hasLogo: false }), /#logo/);
  assert.match(b, /^\/\* xuong-slide:begin/); assert.match(b, /xuong-slide:end \*\/\n$/);
});

test('writeCustomCss: thay khối cũ, giữ phần Claude viết, gọi lại không nhân đôi', () => {
  const proj = path.join(tmp, 'p1'); fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'custom.css'), '.mine{color:red}\n');
  const s = SPEC_DEFAULT();
  writeCustomCss(proj, appBlock({ ...s, showProgress: false }, { ratio: 2, hasLogo: false }));
  writeCustomCss(proj, appBlock({ ...s, showPageNumber: false }, { ratio: 2, hasLogo: false }));
  const css = fs.readFileSync(path.join(proj, 'src', 'custom.css'), 'utf8');
  assert.equal(css.match(/xuong-slide:begin/g).length, 1);
  assert.doesNotMatch(css, /\.parts/); assert.match(css, /\.pg\{display:none\}/);
  assert.match(css, /\.mine\{color:red\}/);
});

test('countSlides', () => {
  assert.equal(countSlides('<section class="slide cover" data-p="1"></section><section class="x slide"></section><div class="slides"></div>'), 2);
  assert.equal(countSlides(''), 0);
});

test('slugify bỏ dấu tiếng Việt', () => { assert.equal(slugify('Hội thảo Thuế 2026: Đổi mới!'), 'hoi-thao-thue-2026-doi-moi'); });

test('authorPrompt phản ánh đúng các lựa chọn', () => {
  const base = SPEC_DEFAULT();
  const p1 = authorPrompt({ ...base, pages: { mode: 'count', count: 12 }, titleUpper: true, showProgress: false, showPageNumber: false, web: false, logo: { file: 'l.png', pos: 'bottom-center' }, theme: 'ocean-fresh' }, { pagesTarget: 12, hasLogo: true });
  assert.match(p1, /ĐÚNG 12 slide/); assert.match(p1, /VIẾT HOA/); assert.match(p1, /Thanh tiến trình ẩn, số trang ẩn/); assert.match(p1, /CHỈ dùng nội dung trong tài liệu gốc/);
  assert.match(p1, /giữa phía dưới/); assert.match(p1, /Theme đã chốt: ocean-fresh/); assert.match(p1, /phía dưới/);
  const p2 = authorPrompt({ ...base, pages: { mode: 'auto', count: 20 } }, { pagesTarget: null, hasLogo: false });
  assert.match(p2, /tự quyết định/); assert.match(p2, /Không có logo/); assert.match(p2, /tự chọn một theme/); assert.match(p2, /WebSearch/);
  const p3 = authorPrompt({ ...base, pages: { mode: 'keep', count: 20 } }, { pagesTarget: 21, hasLogo: false });
  assert.match(p3, /ĐÚNG 21 slide.*bằng số trang của bản gốc/);
  const p4 = authorPrompt({ ...base, pages: { mode: 'keep', count: 20 } }, { pagesTarget: null, hasLogo: false });
  assert.match(p4, /giữ nguyên cấu trúc bản gốc/);
  assert.match(fixPrompt(['a', 'b']), /- a\n- b/);
  assert.match(p1, /đúng lệnh `node check\.mjs`/); assert.match(fixPrompt(['a']), /đúng `node check\.mjs`/);
});

test('applyDeckOptions đặt/gỡ các khoá của người dùng (cần skill)', { skip: !trySkillDir() }, () => {
  const proj = path.join(tmp, 'p2'); fs.mkdirSync(proj, { recursive: true });
  const f = path.join(proj, 'deck.json');
  const th = themes()[0];
  fs.writeFileSync(f, JSON.stringify({ title: 'T', theme: 'doi-boi', fonts: { head: 'zzz' }, palette: ['#000'] }));
  const s = { ...SPEC_DEFAULT(), theme: th.id, titleUpper: true, fonts: { head: '', body: '' }, accent: '' };
  let c = applyDeckOptions(proj, s, { logoRel: 'assets/logo-nguoi-dung.png' });
  assert.equal(c.theme, th.id); assert.equal(c.title_case, 'upper'); assert.equal(c.logo, 'assets/logo-nguoi-dung.png');
  assert.equal(c.fonts, undefined, 'font để trống = theo theme, xoá khoá fonts'); assert.equal(c.palette, undefined, 'không accent = xoá palette');
  assert.equal(c.title, 'T', 'không đụng khoá của Claude');
  c = applyDeckOptions(proj, { ...s, theme: 'auto', titleUpper: false, fonts: { head: 'inter', body: '' }, accent: '#ff0000' }, { logoRel: null });
  assert.equal(c.theme, th.id, 'theme auto giữ theme Claude đã chọn'); assert.equal(c.title_case, 'none'); assert.equal(c.logo, null);
  assert.equal(c.fonts.head, 'inter'); assert.equal(c.palette[0], '#ff0000');
});
