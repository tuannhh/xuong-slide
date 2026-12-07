// Dây chuyền xử lý một việc: đọc tài liệu → dựng khung (skill misa-html-deck) → Claude soạn slide → kiểm tra bố cục/số trang →
// xuất HTML + PDF + PPTX → (tuỳ chọn) lưu Google Drive → báo Telegram. Chạy bằng CLI: `node tools/deck.mjs run <mã việc>`;
// server web và bot Telegram chỉ tạo việc rồi gọi CLI này, nên mọi đường vào đều đi qua cùng một đoạn mã.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { findBash, killTree } from './platform.mjs';
import { loadSettings } from './config.mjs';
import * as jobs from './jobs.mjs';
import * as sk from './skill.mjs';
import { prepare } from './sources.mjs';
import { runClaude } from './claude.mjs';
import { LOGO_POSITIONS, logoOn, illusOn } from './options.mjs';
import { codexBin, generateImages, readJobs, missingRefs } from './codex.mjs';
import * as drive from './drive.mjs';

const STEP_IDX = Object.fromEntries(jobs.STEPS.map((s, i) => [s.id, i]));
const BEGIN = '/* xuong-slide:begin (do Xưởng slide ghi, đừng sửa trong khối này) */';
const END = '/* xuong-slide:end */';

export class Cancelled extends Error { constructor() { super('Đã huỷ.'); } }

// ───────── tiện ích
export const slugify = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
export const countSlides = (html) => (html.match(/<section\b[^>]*\bclass="[^"]*\bslide\b/g) ?? []).length;
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

/** Kích thước ảnh (rộng, cao) bằng Pillow của skill; null nếu không đọc được. */
function imageSize(file) {
  try {
    const r = spawnSync(sk.skillPython(), ['-X', 'utf8', '-I', '-c', 'from PIL import Image;import sys;print(*Image.open(sys.argv[1]).size)', file], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    const [w, h] = r.stdout.trim().split(/\s+/).map(Number);
    return w > 0 && h > 0 ? { w, h } : null;
  } catch { return null; }
}

// ───────── khối CSS của ứng dụng: vị trí logo, ẩn/hiện tiến trình + số trang
/** CSS đặt logo theo 1 trong 6 vị trí. Logo rộng (cụm 3 logo) tự co theo tỉ lệ: tối đa 440×96 px. */
export function logoCss(pos, ratio, { footer }) {
  const w = Math.round(Math.max(110, Math.min(440, 96 * (ratio || 2))));
  const [v, h] = pos.split('-');
  const bottom = footer ? 72 : 28;
  const css = [`#logo{width:${w}px;filter:none}`];
  const place = { top: 'top:16px;bottom:auto', bottom: `top:auto;bottom:${bottom}px` }[v];
  const side = { left: 'left:48px;right:auto', right: 'right:48px;left:auto', center: `left:calc(50% - ${Math.round(w / 2)}px);right:auto` }[h];
  css.push(`#logo{${place};${side}}`);
  if (v === 'bottom') {
    // chừa chỗ dưới nội dung + tránh dòng nguồn .src
    css.push('.slide:not(.cover):not(.sect):not(.statement):not(.thanks){padding-bottom:150px}');
    if (h === 'left') css.push(`.src{left:${48 + w + 30}px}`);
    else if (h === 'center') css.push(`.src{right:calc(50% + ${Math.round(w / 2) + 30}px)}`);
    else css.push(`.src{right:${48 + w + 30}px}`);
  }
  return css.join('\n');
}

export function appBlock(spec, { ratio, hasLogo }) {
  const parts = [];
  if (hasLogo) parts.push(logoCss(spec.logo.pos, ratio, { footer: spec.showProgress || spec.showPageNumber }));
  if (!spec.showProgress) parts.push('#foot .parts{display:none}');
  if (!spec.showPageNumber) parts.push('#foot .pg{display:none}');
  return `${BEGIN}\n${parts.join('\n')}\n${END}\n`;
}

/** Ghi khối CSS của ứng dụng vào src/custom.css (thay khối cũ, giữ phần Claude viết bên dưới). */
export function writeCustomCss(project, block) {
  const f = path.join(project, 'src', 'custom.css');
  let cur = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
  const a = cur.indexOf('/* xuong-slide:begin'), b = cur.indexOf(END);
  if (a >= 0 && b > a) cur = cur.slice(0, a) + cur.slice(b + END.length).replace(/^\r?\n/, '');
  fs.writeFileSync(f, block + cur);
}

/** Đặt các khoá deck.json do người dùng chọn (Claude chỉ được sửa title/output/parts). Gọi lại bao nhiêu lần cũng được. */
export function applyDeckOptions(project, spec, { logoRel }) {
  const f = path.join(project, 'deck.json');
  const c = readJson(f);
  const th = sk.themes().find((t) => t.id === (spec.theme !== 'auto' ? spec.theme : c.theme));
  if (spec.theme !== 'auto') c.theme = spec.theme;
  c.logo = logoRel ?? null;
  c.title_case = spec.titleUpper ? 'upper' : 'none';
  if (spec.fonts.head || spec.fonts.body) {
    const base = th?.fonts ?? {};
    c.fonts = { ...(c.fonts ?? {}), head: spec.fonts.head || base.head, body: spec.fonts.body || base.body };
  } else delete c.fonts;
  if (spec.accent && th?.palette?.length) c.palette = [spec.accent, ...th.palette.slice(1)];
  else if (!spec.accent) delete c.palette;
  fs.writeFileSync(f, JSON.stringify(c, null, 1));
  return c;
}

// ───────── build + kiểm tra
export function build(project) {
  const r = spawnSync(sk.skillPython(), ['-X', 'utf8', 'build.py'], { cwd: project, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  const m = /=> (.+?\.html)/.exec(out);
  return { ok: r.status === 0 && !!m && fs.existsSync(m[1].trim()), html: m ? m[1].trim() : null, out, warnings: out.split('\n').filter((l) => /^\s*!/.test(l)) };
}

/** Rà lỗi bố cục từng trang bằng check_layout.mjs của skill; trả danh sách dòng lỗi (rỗng = sạch). */
function lintLayout(html, { signal }) {
  return new Promise((ok) => {
    const ch = spawn(process.execPath, [sk.scriptPath('check_layout.mjs'), html], { windowsHide: true, signal });
    let out = '';
    ch.stdout.on('data', (c) => { out += c; });
    ch.stderr.on('data', (c) => { out += c; });
    const t = setTimeout(() => killTree(ch.pid), 15 * 60 * 1000);
    ch.on('error', () => { clearTimeout(t); ok([]); });
    ch.on('close', () => { clearTimeout(t); const lines = out.split('\n').map((l) => l.trim()).filter(Boolean); ok(lines.some((l) => /không phát hiện lỗi/i.test(l)) ? [] : lines.filter((l) => !/^\s*$/.test(l)).slice(0, 40)); });
  });
}

// ───────── câu lệnh cho Claude
const POS_LABEL = Object.fromEntries(LOGO_POSITIONS.map((p) => [p.id, p.label.toLowerCase()]));
export function authorPrompt(spec, ctx) {
  const L = [];
  L.push('Bạn đang dựng một bài trình chiếu HTML bằng skill misa-html-deck trong thư mục dự án hiện tại (khung đã dựng sẵn từ template của skill; ứng dụng Xưởng slide chạy phần còn lại: build cuối, xuất PDF/PPTX).');
  L.push('', '## Làm theo thứ tự');
  L.push('1. Đọc skill-ref/SKILL.md rồi skill-ref/reference/components.md, patterns.md, genres.md, themes.md, lessons.md. Muốn dùng bố cục nào thì mở skill-ref/reference/showcase.html hoặc slides-example.html copy ĐÚNG markup (không đoán tên class).');
  L.push('2. Đọc tài liệu gốc: source/source.md (toàn bộ chữ của tài liệu). Có ảnh người dùng đưa thì xem trong source/images/. Tệp gốc ở source/original/: trang PDF "không có chữ" thì đọc thẳng PDF gốc bằng Read (tham số pages).');
  L.push('3. Lên dàn ý theo thể loại phù hợp (genres.md), viết src/slides.html và src/notes.json, đặt title/output/parts trong deck.json.');
  L.push('4. Chạy `node check.mjs` (build + tạo ảnh lưới review/sheet.jpg), đọc review/sheet.jpg bằng Read, sửa mọi lỗi bố cục (chữ tràn khung, trang trống, quá dày chữ, logo đè nội dung, tiêu đề mồ côi một từ). Lặp tới khi sạch, tối đa 3 vòng.');
  L.push('', '## Yêu cầu của người dùng');
  if (spec.title) L.push(`- Tên bài trình bày: ${spec.title}`);
  if (ctx.pagesTarget) L.push(`- Số trang: ĐÚNG ${ctx.pagesTarget} slide tổng cộng (tính cả bìa và trang cảm ơn)${spec.pages.mode === 'keep' ? ', bằng số trang của bản gốc' : ''}.`);
  else if (spec.pages.mode === 'keep') L.push('- Số trang: giữ nguyên cấu trúc bản gốc, mỗi mục/phần lớn của tài liệu gốc thành một slide, không gộp, không bỏ (bản gốc không có số trang cố định).');
  else L.push('- Số trang: tự quyết định cho hợp nội dung (thường 12–30 slide), mỗi trang một ý, không nhồi.');
  L.push(spec.theme === 'auto'
    ? '- Theme: tự chọn một theme hợp nhất với nội dung và khán giả trong themes.md, ghi vào "theme" của deck.json (nhã nhặn, dễ đọc; tránh theme tối nếu nội dung nghiêm túc).'
    : `- Theme đã chốt: ${spec.theme}. KHÔNG đổi theme, font, màu trong deck.json.`);
  if (ctx.hasLogo) L.push(`- Logo người dùng đưa nằm ở ${POS_LABEL[spec.logo.pos]} mọi trang: ứng dụng tự đặt. KHÔNG dùng data-nologo, KHÔNG thêm .biglogo ở bìa, và để chừa vùng ${spec.logo.pos.startsWith('top') ? 'phía trên' : 'phía dưới'} cho logo (không đặt chữ/khối đè lên).`);
  else L.push(spec.logo?.use === false ? '- Người dùng chọn KHÔNG dùng logo trong bài: không thêm logo nào vào slide (kể cả logo mặc định của template), không chừa chỗ cho logo.' : '- Không có logo: không thêm logo nào vào slide.');
  L.push(`- Chữ tiêu đề ${spec.titleUpper ? 'VIẾT HOA (ứng dụng tự bật)' : 'viết thường theo câu (ứng dụng tự đặt), đừng gõ hoa toàn bộ tiêu đề'}.`);
  L.push(`- Thanh tiến trình ${spec.showProgress ? 'hiện' : 'ẩn'}, số trang ${spec.showPageNumber ? 'hiện' : 'ẩn'}: ứng dụng tự xử lý, không cần làm gì thêm.`);
  L.push(spec.web
    ? '- Được tra cứu thêm trên web (WebSearch/WebFetch) để bổ sung số liệu, căn cứ khi tài liệu thiếu; mọi thông tin thêm phải ghi nguồn ở dòng `.src` của trang và báo trong ghi chú diễn giả. Không bịa số liệu.'
    : '- CHỈ dùng nội dung trong tài liệu gốc: không thêm sự kiện, số liệu, trích dẫn nào bên ngoài.');
  if (ctx.illus) L.push(`- ẢNH MINH HOẠ: người dùng bật ảnh do Codex vẽ. Chọn TỐI ĐA ${ctx.illus} trang thật sự cần ảnh (bìa, mở đầu phần, ẩn dụ cho một khái niệm); không bắt buộc đủ số này, không thêm cho có. Mỗi ảnh gồm HAI việc: (a) trong src/slides.html đặt khối ảnh đúng markup của skill (<div class="im" data-im="<id>" style="width:…;height:…"> cho ảnh minh hoạ, xem patterns.md; .ph[data-ph="<id>"] cho ảnh tràn), (b) thêm một mục vào jobs.json ở thư mục dự án (tạo file nếu chưa có): [{"id":"<id>","aspect":"1:1|4:3|3:4|16:9|9:16","prompt":"<tiếng Anh: chủ thể cụ thể, ẩn dụ cho nội dung trang> + đuôi phong cách theo theme ở themes.md mục 'Phong cách ảnh minh hoạ theo theme'"}]. id chỉ gồm a-z, 0-9, _ và không trùng nhau; aspect khớp tỉ lệ khung đã đặt trên slide. Prompt tuyệt đối không có chữ, số, logo trong ảnh. KHÔNG tự tạo file ảnh: sau khi bạn soạn xong, ứng dụng nhờ Codex vẽ rồi đặt vào assets/img/<id>.png trước khi build. Lúc bạn chạy node check.mjs ảnh chưa có nên khung ảnh trống là bình thường.`);
  if (spec.notes) L.push(`- Yêu cầu thêm của người dùng: ${spec.notes}`);
  L.push('', '## Quy tắc bắt buộc');
  L.push('- Chỉ được sửa: src/slides.html, src/notes.json (đúng một chuỗi cho mỗi slide, rút gọn từ nội dung để diễn giả đọc), src/custom.css (chỉ phần BÊN DƯỚI dòng `/* xuong-slide:end */`, không sửa trong khối xuong-slide), và deck.json (chỉ title, output, parts, motion; không đụng theme/fonts/logo/title_case/palette đã chốt)' + (ctx.illus ? ', và jobs.json (danh sách ảnh minh hoạ cần vẽ).' : '.'));
  L.push('- Mỗi slide đúng markup của skill; chỉ dùng icon có trong icons.json; không CSS opacity trên phần tử có data-a; không text-wrap:balance; tránh dòng cuối chỉ một từ (đừng dùng <br> hay &nbsp; tuỳ tiện).');
  L.push('- Tiêu đề dạng kết luận, một ý một trang, tối đa khoảng 6 dòng chữ mỗi trang, đổi bố cục liên tục (không quá 2 trang cùng loại liền nhau), có biểu đồ/sơ đồ/so sánh khi dữ liệu cho phép. ' + (ctx.illus ? 'Ảnh minh hoạ chỉ qua jobs.json như mục ẢNH MINH HOẠ ở trên; còn lại dùng icon, biểu đồ, sơ đồ vẽ bằng class của skill.' : 'Không tạo ảnh AI; dùng icon, biểu đồ, sơ đồ vẽ bằng class của skill.'));
  L.push('- Số liệu ví dụ/giả định phải ghi rõ "ví dụ giả định" trên slide. Không chép nguyên văn dài; viết lại ngắn gọn.');
  L.push('- Shell chỉ chạy được đúng lệnh `node check.mjs` (chạy nguyên văn, không thêm cd, pipe, ls, grep, cat): mọi lệnh khác bị chặn. Đọc/tìm/ghi file bằng Read, Glob, Grep, Write, Edit; thư mục làm việc hiện tại đã là thư mục dự án.');
  L.push('- Không hỏi lại người dùng: có gì chưa rõ thì chọn phương án hợp lý nhất và ghi trong câu trả lời cuối.');
  L.push('', 'Kết thúc bằng đúng ba dòng: (1) số slide, (2) theme đã dùng, (3) các điểm người dùng cần tự kiểm tra (số liệu, nguồn, căn cứ pháp lý).');
  return L.join('\n');
}

export function fixPrompt(problems, { illus = 0 } = {}) {
  return ['Bài trình chiếu trong thư mục này cần sửa các điểm sau, giữ nguyên phần còn lại (đã đúng):', ...problems.map((p) => `- ${p}`),
    '', 'Shell chỉ chạy được đúng `node check.mjs` (nguyên văn, không cd/pipe/ls/grep); đọc, tìm, ghi file bằng Read/Glob/Grep/Write/Edit.', 'Sau khi sửa chạy `node check.mjs`, đọc review/sheet.jpg bằng Read để kiểm lại. Vẫn chỉ được sửa src/slides.html, src/notes.json, phần dưới khối xuong-slide của src/custom.css và title/output/parts của deck.json' + (illus ? ', và jobs.json (ảnh minh hoạ do Codex vẽ, tối đa ' + illus + ' ảnh; ảnh nào được báo là không tạo được thì BỎ khối ảnh đó khỏi slide, thay bằng icon/sơ đồ/bố cục khác, đừng để khung trống; không tự tạo file ảnh)' : '') + '. notes.json phải có đúng một chuỗi cho mỗi slide. Kết thúc bằng một dòng: đã sửa gì.'].join('\n');
}

// ───────── xuất file
function runBash(script, args, { cwd, log, signal, timeoutMs }) {
  return new Promise((ok, no) => {
    const bash = findBash();
    if (!bash) return no(new Error('Không thấy bash (Git for Windows). Cài Git for Windows hoặc đặt biến XSLIDE_BASH.'));
    const ch = spawn(bash, [script, ...args], { cwd, windowsHide: true, signal });
    let tail = '';
    const feed = (c) => { tail = (tail + c).slice(-3000); };
    ch.stdout.on('data', feed); ch.stderr.on('data', feed);
    const t = setTimeout(() => { killTree(ch.pid); no(new Error('Xuất file quá lâu nên bị dừng.')); }, timeoutMs);
    ch.on('error', (e) => { clearTimeout(t); no(e); });
    ch.on('close', (code) => { clearTimeout(t); code === 0 ? ok(tail) : no(new Error(`${path.basename(script)} lỗi (mã ${code}): ${tail.trim().split('\n').slice(-3).join(' ')}`)); });
  });
}

// ───────── chạy một việc
export async function runJob(id, { signal } = {}) {
  const dir = jobs.jobDir(id);
  const spec = jobs.readSpec(id);
  if (!spec) throw new Error('Không thấy thiết lập của việc này.');
  const settings = loadSettings();
  const log = (t) => jobs.appendLog(id, t);
  const check = () => { if (signal?.aborted) throw new Cancelled(); };
  const step = (sid, within = 0, label = '') => {
    jobs.updateStatus(id, { step: sid, stepIndex: STEP_IDX[sid], progress: jobs.progressOf(STEP_IDX[sid], within), stepLabel: label || jobs.STEPS[STEP_IDX[sid]].label });
    if (!label) log(`▶ ${jobs.STEPS[STEP_IDX[sid]].label}`);
  };
  const warnings = [];
  jobs.updateStatus(id, { state: 'running', pid: process.pid, startedAt: Date.now(), error: '', warnings: [], outputs: {}, drive: null, finishedAt: null });
  log(`Bắt đầu việc ${id}.`);
  const project = path.join(dir, 'project');
  try {
    // 1. tài liệu
    step('prepare');
    const src = await prepare(id, spec, { signal, log }); check();

    // 2. khung dự án
    step('scaffold');
    fs.rmSync(project, { recursive: true, force: true });
    sk.scaffold(project, spec.theme === 'auto' ? 'misa-glass' : spec.theme);
    sk.copyReference(project);
    fs.copyFileSync(new URL('./deckcheck.mjs', import.meta.url), path.join(project, 'check.mjs'));
    fs.writeFileSync(path.join(project, '.xslide.json'), JSON.stringify({ python: sk.skillPython(), skill: sk.skillDir() }));
    const srcOut = path.join(project, 'source');
    fs.cpSync(src.dir, srcOut, { recursive: true });
    const orig = path.join(srcOut, 'original');
    fs.mkdirSync(orig, { recursive: true });
    for (const p of src.originals) { try { if (fs.statSync(p).isFile() && fs.statSync(p).size < 60 * 1024 * 1024) fs.copyFileSync(p, path.join(orig, path.basename(p))); else if (fs.statSync(p).isDirectory()) fs.cpSync(p, orig, { recursive: true }); } catch { /* bỏ qua */ } }
    // logo
    let logoRel = null, ratio = 2;
    if (logoOn(spec)) {
      const lf = path.join(dir, 'input', 'logo', spec.logo.file);
      if (fs.existsSync(lf)) {
        logoRel = `assets/logo-nguoi-dung${path.extname(lf).toLowerCase()}`;
        fs.copyFileSync(lf, path.join(project, logoRel));
        const sz = imageSize(lf);
        if (sz) ratio = sz.w / sz.h;
      } else warnings.push(`Không thấy file logo "${spec.logo.file}" — bài không có logo.`);
    }
    applyDeckOptions(project, spec, { logoRel });
    writeCustomCss(project, appBlock(spec, { ratio, hasLogo: !!logoRel }));
    check();

    // 3. Claude soạn slide
    const pagesTarget = spec.pages.mode === 'count' ? spec.pages.count : spec.pages.mode === 'keep' ? src.index.pagesHint ?? null : null;
    const ai = { model: spec.ai?.model || settings.ai.model, effort: spec.ai?.effort || settings.ai.effort };
    // ảnh minh hoạ do Codex vẽ (tuỳ chọn): chỉ chạy khi người dùng bật VÀ máy có lệnh codex; thiếu codex thì bài vẫn làm, không ảnh AI
    const illus = illusOn(spec) && !!codexBin() ? spec.illustrations.max : 0;
    if (illusOn(spec) && !illus) { warnings.push('Đã bật ảnh minh hoạ bằng Codex nhưng máy chưa có lệnh codex nên bài làm không có ảnh AI (cài Codex CLI và chạy "codex login").'); log('! Máy chưa có lệnh codex nên bỏ qua ảnh minh hoạ.'); }
    const ctx = { pagesTarget, hasLogo: !!logoRel, illus };
    step('author', 0);
    let calls = 0;
    const claudeStep = async (prompt, label) => {
      log(label);
      const r = await runClaude(prompt, { cwd: project, web: spec.web, ...ai, log, signal, onTool: () => { calls++; jobs.updateStatus(id, { progress: jobs.progressOf(STEP_IDX.author, Math.min(0.95, calls / 70)) }); } });
      check();
      if (!r.ok) throw new Error(r.error);
      log(`Claude xong${r.costUsd ? ` (${r.turns} lượt, ~$${r.costUsd.toFixed(2)})` : ''}.`);
      return r;
    };
    // Codex vẽ các ảnh còn thiếu trong jobs.json vào assets/img (lỗi/hết hạn mức → cảnh báo, ảnh thiếu do Claude gỡ ở vòng sửa)
    const imageStep = async () => {
      if (!illus) return;
      step('author', 0.85, 'Codex tạo ảnh minh hoạ');
      const r = await generateImages(project, { max: illus, signal, log }); check();
      if (r.made.length) log(`Codex đã tạo ${r.made.length} ảnh: ${r.made.join(', ')}.`);
      for (const x of r.failed) { const w = `Không tạo được ảnh minh hoạ "${x.id}": ${x.error}`; if (!warnings.includes(w)) warnings.push(w); }
    };
    await claudeStep(authorPrompt(spec, ctx), `Claude soạn slide (model ${ai.model}, mức suy nghĩ ${ai.effort})…`);
    await imageStep();

    // 4. kiểm tra: build, số trang, ghi chú, bố cục
    step('check');
    const slidesFile = path.join(project, 'src', 'slides.html');
    const verify = () => {
      const problems = [];
      if (!fs.existsSync(slidesFile)) return { problems: ['Chưa có src/slides.html.'], n: 0 };
      const n = countSlides(fs.readFileSync(slidesFile, 'utf8'));
      if (!n) problems.push('src/slides.html chưa có slide nào (mỗi slide là <section class="slide …">).');
      if (pagesTarget && n !== pagesTarget) problems.push(`Số slide hiện là ${n} nhưng yêu cầu ĐÚNG ${pagesTarget}: ${n > pagesTarget ? `bỏ/gộp bớt ${n - pagesTarget}` : `thêm ${pagesTarget - n}`} slide (giữ nội dung quan trọng), rồi cập nhật notes.json cho khớp.`);
      let notes = [];
      try { notes = readJson(path.join(project, 'src', 'notes.json')); } catch { problems.push('src/notes.json không đọc được (phải là mảng JSON, một chuỗi cho mỗi slide).'); }
      if (Array.isArray(notes) && n && notes.length !== n) problems.push(`src/notes.json có ${notes.length} mục nhưng có ${n} slide: phải đúng một chuỗi cho mỗi slide.`);
      if (illus) {
        problems.push(...readJobs(path.join(project, 'jobs.json'), illus).problems);
        for (const id of missingRefs(project)) problems.push(`Ảnh "${id}" (data-im/data-ph) chưa có file trong assets/img (Codex không tạo được hoặc chưa có trong jobs.json): bỏ khối ảnh đó khỏi slide hoặc thay bằng icon/sơ đồ/bố cục khác, đừng để khung trống.`);
      }
      return { problems, n };
    };
    let v = verify();
    applyDeckOptions(project, spec, { logoRel }); // Claude có thể đã sửa nhầm khoá đã chốt → đặt lại
    writeCustomCss(project, appBlock(spec, { ratio, hasLogo: !!logoRel }));
    let b = build(project);
    if (!b.ok) v.problems.unshift(`Build lỗi: ${b.out.split('\n').slice(-8).join(' | ')}`);
    if (v.problems.length) {
      log(`! Cần sửa: ${v.problems.join(' / ')}`);
      step('author', 0.9, 'Claude sửa theo kiểm tra');
      await claudeStep(fixPrompt(v.problems, { illus }), 'Claude sửa theo kết quả kiểm tra…');
      await imageStep();
      v = verify(); applyDeckOptions(project, spec, { logoRel }); writeCustomCss(project, appBlock(spec, { ratio, hasLogo: !!logoRel })); b = build(project);
      if (!b.ok) throw new Error(`Build vẫn lỗi sau khi sửa: ${b.out.split('\n').slice(-6).join(' | ')}`);
      for (const p of v.problems) { warnings.push(p); log(`! Còn: ${p}`); }
    }
    for (const w of b.warnings) { warnings.push(w.trim()); log(w.trim()); }
    check();
    step('check', 0.4, 'Rà bố cục từng trang');
    log('Rà bố cục từng trang…');
    let lint = await lintLayout(b.html, { signal }); check();
    if (lint.length) {
      log(`! Bố cục còn ${lint.length} điểm: ${lint.slice(0, 6).join(' / ')}`);
      step('author', 0.95, 'Claude sửa bố cục');
      await claudeStep(fixPrompt(lint.map((l) => `Lỗi bố cục: ${l}`), { illus }), 'Claude sửa lỗi bố cục…');
      await imageStep();
      applyDeckOptions(project, spec, { logoRel }); writeCustomCss(project, appBlock(spec, { ratio, hasLogo: !!logoRel }));
      b = build(project);
      if (!b.ok) throw new Error(`Build lỗi sau khi sửa bố cục: ${b.out.split('\n').slice(-6).join(' | ')}`);
      lint = await lintLayout(b.html, { signal }); check();
      for (const l of lint) warnings.push(`Bố cục: ${l}`);
      log(lint.length ? `! Còn ${lint.length} điểm bố cục (xem cảnh báo).` : '✓ Bố cục sạch.');
    } else log('✓ Bố cục sạch.');
    const deck = readJson(path.join(project, 'deck.json'));
    const slidesN = countSlides(fs.readFileSync(slidesFile, 'utf8'));
    jobs.updateStatus(id, { title: deck.title || spec.title || '', slides: slidesN, theme: deck.theme });

    // 5. xuất file
    step('export');
    const title = (deck.title || spec.title || 'Bai trinh bay').trim();
    const base = (title.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)) || 'Bai trinh bay';
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const outRoot = settings.outputDir;
    let outDir = path.join(outRoot, `${stamp}-${slugify(title) || 'bai-trinh-bay'}`);
    for (let k = 2; fs.existsSync(outDir); k++) outDir = path.join(outRoot, `${stamp}-${slugify(title) || 'bai-trinh-bay'}-${k}`);
    fs.mkdirSync(outDir, { recursive: true });
    const outputs = { dir: outDir };
    fs.copyFileSync(b.html, path.join(outDir, `${base}.html`));
    outputs.html = path.join(outDir, `${base}.html`);
    jobs.updateStatus(id, { outputs });
    log(`HTML: ${outputs.html}`);
    const htmlPath = b.html.replace(/\\/g, '/');
    if (spec.outputs.pdf) {
      step('export', 0.15, 'Xuất PDF');
      log('Xuất PDF (chụp từng trang)…');
      try { await runBash(sk.scriptPath('export_pdf.sh').replace(/\\/g, '/'), [htmlPath, outDir.replace(/\\/g, '/'), base], { cwd: project, log, signal, timeoutMs: 25 * 60 * 1000 }); }
      catch (e) { if (signal?.aborted) throw new Cancelled(); warnings.push(`Không xuất được PDF: ${e.message}`); log(`! ${e.message}`); }
      const pdf = path.join(outDir, `${base}.pdf`);
      if (fs.existsSync(pdf)) { outputs.pdf = pdf; log(`PDF: ${pdf}`); }
      check();
    }
    if (spec.outputs.pptx) {
      step('export', 0.55, 'Xuất PPTX');
      log('Xuất PPTX sửa được (chữ là text box, có hiệu ứng)…');
      try { await runBash(sk.scriptPath('export_pptx.sh').replace(/\\/g, '/'), [htmlPath, outDir.replace(/\\/g, '/'), `${base}.pptx`], { cwd: project, log, signal, timeoutMs: 40 * 60 * 1000 }); }
      catch (e) { if (signal?.aborted) throw new Cancelled(); warnings.push(`Không xuất được PPTX: ${e.message}`); log(`! ${e.message}`); }
      const pptx = path.join(outDir, `${base}.pptx`);
      if (fs.existsSync(pptx)) {
        outputs.pptx = pptx; log(`PPTX: ${pptx}`);
        const fonts = path.join(outDir, `${base}_fonts`);
        if (fs.existsSync(fonts)) outputs.fonts = fonts;
      }
      check();
    }
    fs.writeFileSync(path.join(outDir, 'xuong-slide.json'), JSON.stringify({ id, title, slides: slidesN, theme: deck.theme, createdAt: new Date().toISOString(), warnings }, null, 1));
    jobs.updateStatus(id, { outputs });

    // 6. Google Drive
    let driveInfo = null;
    if ((spec.driveUpload || settings.driveUpload) && drive.status().connected) {
      step('drive');
      const files = ['html', 'pdf', 'pptx'].filter((k) => outputs[k]).map((k) => ({ path: outputs[k], name: path.basename(outputs[k]), mime: { html: 'text/html', pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[k] }));
      try { driveInfo = await drive.uploadJob({ folderName: base, files, log, signal }); log(`Drive: ${driveInfo.folderLink}`); }
      catch (e) { if (signal?.aborted) throw new Cancelled(); warnings.push(`Không lưu được lên Google Drive: ${e.message}`); log(`! ${e.message}`); }
    } else if (spec.driveUpload) { warnings.push('Đã chọn lưu lên Google Drive nhưng chưa kết nối Drive (vào Thiết lập).'); log('! Chưa kết nối Google Drive nên bỏ qua bước lưu Drive.'); }

    const st = jobs.updateStatus(id, { state: 'done', step: 'done', stepIndex: jobs.STEPS.length, progress: 100, stepLabel: 'Xong', outputs, drive: driveInfo, warnings, finishedAt: Date.now(), pid: null });
    log(`✓ Xong: ${outDir}`);
    jobs.prune(settings.keepJobs);
    await notify(st);
    return st;
  } catch (e) {
    const cancelled = e instanceof Cancelled || signal?.aborted;
    const st = jobs.updateStatus(id, { state: cancelled ? 'cancelled' : 'error', error: cancelled ? '' : e.message, warnings, finishedAt: Date.now(), pid: null });
    log(cancelled ? '■ Đã huỷ.' : `✗ ${e.message}`);
    if (!cancelled) await notify(st);
    return st;
  }
}

async function notify(st) {
  try { const tg = await import('./telegram.mjs'); await tg.notifyJob(st); } catch { /* chưa cấu hình Telegram */ }
}
