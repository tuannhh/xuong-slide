#!/usr/bin/env node
// CLI của Xưởng slide: xử lý thật nằm ở đây, form web và bot Telegram chỉ tạo việc rồi gọi lệnh này.
//   node tools/deck.mjs new --from tai-lieu.docx [tuỳ chọn]   tạo việc và chạy ngay (in nhật ký ra màn hình)
//   node tools/deck.mjs run <mã việc>                         chạy (hoặc chạy lại) một việc đã có
//   node tools/deck.mjs list | status <mã> | log <mã> | cancel <mã>
//   node tools/deck.mjs themes | fonts | doctor
//   node tools/deck.mjs autostart on|off|status|boot-on|boot-off|restart
// Tuỳ chọn của `new` (đúng các lựa chọn trên form):
//   --from <đường dẫn | link tài liệu: Google Docs/Drive, Gamma, trang web, link thẳng tới file>   lặp lại được; --text "nội dung" | --paste-file f.md
//   --title "Tên" --logo logo.png --logo-pos top-right|top-left|top-center|bottom-left|bottom-center|bottom-right  --no-logo (không dùng logo trong bài)
//   --pages auto|keep|<số>    --theme <id|auto> --accent #RRGGBB --font-head <khoá> --font-body <khoá>
//   --upper (tiêu đề viết hoa)  --no-progress  --no-page-number  --no-web  --notes "yêu cầu thêm"
//   --ai-images [--ai-images-max <1-8>] (nhờ Codex vẽ ảnh minh hoạ, cần máy có lệnh codex)
//   --no-pdf --no-pptx  --drive (lưu Google Drive)  --model sonnet|opus|haiku --effort low|medium|high|xhigh|max
//   --spec spec.json (nạp trọn bộ thiết lập)  --no-run (chỉ tạo việc, in mã)
import fs from 'node:fs';
import path from 'node:path';
import { isMain, killTree } from './platform.mjs';
import { cleanSpec, SPEC_DEFAULT, LOGO_EXT, isUrl, safeName, expandHome } from './options.mjs';
import * as jobs from './jobs.mjs';
import { runJob } from './pipeline.mjs';
import { fonts, themes } from './skill.mjs';
import { loadSettings } from './config.mjs';

const FLAG_BOOL = new Set(['no-logo', 'ai-images', 'upper','no-progress', 'no-page-number', 'no-web', 'no-pdf', 'no-pptx', 'drive', 'no-run', 'json']);
const FLAG_MULTI = new Set(['from']);

export function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const k = a.slice(2);
    if (FLAG_BOOL.has(k)) { opt[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined) throw new Error(`Thiếu giá trị cho --${k}`);
    if (FLAG_MULTI.has(k)) (opt[k] ??= []).push(v); else opt[k] = v;
  }
  return { pos, opt };
}

/** Dựng spec từ cờ dòng lệnh (hoặc --spec file.json làm nền). */
export function specFromArgs(opt) {
  const base = opt.spec ? JSON.parse(fs.readFileSync(opt.spec, 'utf8')) : {};
  const s = { ...SPEC_DEFAULT(), ...base, sources: { ...SPEC_DEFAULT().sources, ...(base.sources ?? {}) } };
  if (!Array.isArray(s.sources.links)) s.sources.links = [];
  for (const f of opt.from ?? []) (isUrl(f) ? s.sources.links : s.sources.localPaths).push(f);
  if (opt.text) s.sources.paste = [s.sources.paste, opt.text].filter(Boolean).join('\n\n');
  if (opt['paste-file']) s.sources.paste = [s.sources.paste, fs.readFileSync(opt['paste-file'], 'utf8')].filter(Boolean).join('\n\n');
  if (opt.title) s.title = opt.title;
  if (opt.logo) s.logo = { ...(s.logo ?? {}), file: safeName(path.basename(opt.logo)) };
  if (opt['logo-pos']) s.logo = { ...(s.logo ?? {}), pos: opt['logo-pos'] };
  if (opt['no-logo']) s.logo = { ...(s.logo ?? {}), use: false };
  if (opt['ai-images'] || opt['ai-images-max']) s.illustrations = { ...(s.illustrations ?? {}), use: true, ...(opt['ai-images-max'] ? { max: +opt['ai-images-max'] } : {}) };
  if (opt.pages) s.pages = /^\d+$/.test(opt.pages) ? { mode: 'count', count: +opt.pages } : { mode: opt.pages, count: s.pages?.count ?? 20 };
  if (opt.theme) s.theme = opt.theme;
  if (opt.accent) s.accent = opt.accent;
  if (opt['font-head'] || opt['font-body']) s.fonts = { ...(s.fonts ?? {}), ...(opt['font-head'] ? { head: opt['font-head'] } : {}), ...(opt['font-body'] ? { body: opt['font-body'] } : {}) };
  if (opt.upper) s.titleUpper = true;
  if (opt['no-progress']) s.showProgress = false;
  if (opt['no-page-number']) s.showPageNumber = false;
  if (opt['no-web']) s.web = false;
  if (opt.notes) s.notes = opt.notes;
  if (opt['no-pdf'] || opt['no-pptx']) s.outputs = { html: true, pdf: !opt['no-pdf'], pptx: !opt['no-pptx'] };
  if (opt.drive) s.driveUpload = true;
  if (opt.model || opt.effort) s.ai = { model: opt.model ?? '', effort: opt.effort ?? '' };
  return s;
}

/** Tạo việc từ spec đã làm sạch; logoFile (đường dẫn) được chép vào input/logo. */
export function createFromSpec(raw, { logoFile = '', state = 'draft', source = 'cli' } = {}) {
  const spec = cleanSpec(raw);
  if (logoFile) {
    if (!LOGO_EXT.test(logoFile)) throw Object.assign(new Error('Logo phải là PNG, JPG hoặc WEBP.'), { code: 400 });
    if (!fs.existsSync(logoFile)) throw new Error(`Không thấy file logo: ${logoFile}`);
    spec.logo.file = safeName(path.basename(logoFile));
  }
  const st = jobs.createJob(spec, { state, source });
  if (logoFile) {
    const d = path.join(jobs.jobDir(st.id), 'input', 'logo');
    fs.mkdirSync(d, { recursive: true });
    fs.copyFileSync(logoFile, path.join(d, spec.logo.file));
  }
  return st;
}

const fmtJob = (j) => `${j.id}  ${j.state.padEnd(9)}  ${String(j.progress ?? 0).padStart(3)}%  ${j.title || '(chưa có tên)'}${j.error ? `  ✗ ${j.error.slice(0, 80)}` : ''}`;

async function runForeground(id) {
  const ac = new AbortController();
  const stop = () => ac.abort();
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  // in nhật ký ra màn hình khi chạy
  let at = 0;
  const timer = setInterval(() => { const r = jobs.readLog(id, at); if (r.text) { process.stdout.write(r.text); at = r.next; } }, 700);
  jobs.updateStatus(id, { state: 'running', pid: process.pid });
  const st = await runJob(id, { signal: ac.signal });
  clearInterval(timer);
  const r = jobs.readLog(id, at); if (r.text) process.stdout.write(r.text);
  return st;
}

async function main() {
  const [cmd = 'help', ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  switch (cmd) {
    case 'new': {
      if (opt.logo) opt.logo = path.resolve(expandHome(opt.logo));
      const st = createFromSpec(specFromArgs(opt), { logoFile: opt.logo ?? '', source: 'cli' });
      console.log(`Đã tạo việc ${st.id}`);
      if (opt['no-run']) return;
      const r = await runForeground(st.id);
      if (r.state === 'done') { console.log(`\n✓ Xong. Kết quả: ${r.outputs.dir}`); for (const k of ['html', 'pdf', 'pptx']) if (r.outputs[k]) console.log(`  ${k.toUpperCase()}: ${r.outputs[k]}`); if (r.warnings?.length) console.log(`  Cảnh báo:\n   - ${r.warnings.join('\n   - ')}`); return; }
      console.error(`\n✗ ${r.state === 'cancelled' ? 'Đã huỷ' : r.error}`); process.exit(1);
      return;
    }
    case 'run': {
      if (!pos[0] || !jobs.exists(pos[0])) throw new Error('Cần mã việc có thật (xem: deck.mjs list).');
      const r = await runForeground(pos[0]);
      if (r.state !== 'done') process.exit(1);
      return;
    }
    case 'list': { const l = jobs.listJobs(); console.log(l.length ? l.map(fmtJob).join('\n') : '(chưa có việc nào)'); return; }
    case 'status': { if (!jobs.exists(pos[0])) throw new Error('Không thấy việc này.'); console.log(JSON.stringify(jobs.readStatus(pos[0]), null, 1)); return; }
    case 'log': { if (!jobs.exists(pos[0])) throw new Error('Không thấy việc này.'); process.stdout.write(jobs.readLog(pos[0], 0).text); return; }
    case 'cancel': {
      if (!jobs.exists(pos[0])) throw new Error('Không thấy việc này.');
      const st = jobs.readStatus(pos[0]);
      if (st.pid) killTree(st.pid);
      jobs.updateStatus(pos[0], { state: 'cancelled', pid: null, finishedAt: Date.now() });
      console.log('Đã huỷ.'); return;
    }
    case 'themes': for (const t of themes()) console.log(`${t.id.padEnd(16)} ${t.dark ? '[tối] ' : ''}${t.label}`); return;
    case 'fonts': for (const f of fonts()) console.log(`${f.key.padEnd(16)} ${f.family}`); return;
    case 'settings': console.log(JSON.stringify(loadSettings(), null, 1)); return;
    case 'doctor': { const { checks } = await import('./doctor.mjs'); const c = checks(); for (const x of c) console.log(`${x.ok ? '✓' : '✗'} ${x.label}: ${x.detail}${x.ok ? '' : `\n    → ${x.fix}`}`); process.exit(c.every((x) => x.ok || x.optional) ? 0 : 1); return; }
    case 'autostart': {
      const a = await import('./autostart.mjs');
      const sub = pos[0] ?? 'status';
      const r = sub === 'on' ? a.enable() : sub === 'off' ? a.disable() : sub === 'restart' ? { restarted: a.restart() } : sub === 'boot-on' ? await a.bootEnable() : sub === 'boot-off' ? await a.bootDisable() : { ...a.status(), boot: a.bootStatus() };
      console.log(JSON.stringify(r, null, 2)); return;
    }
    default:
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  }
}

if (isMain(import.meta.url)) main().catch((e) => { console.error(`✗ ${e.message}`); process.exit(1); });
