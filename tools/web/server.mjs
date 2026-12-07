#!/usr/bin/env node
// Trang web của Xưởng slide (chạy tại máy): điền form → xếp hàng → Claude soạn slide → HTML/PDF/PPTX (+ Google Drive, + báo Telegram).
//   node tools/web/server.mjs        → http://localhost:4760      (start.cmd mở luôn trang)
// Máy chủ chỉ là lớp mỏng: tạo việc (tools/jobs.mjs), xếp hàng và spawn CLI `node tools/deck.mjs run <mã>` (tools/queue.mjs).
// Nghe ở 127.0.0.1; mọi lệnh ghi yêu cầu header x-xslide + cùng nguồn (origin) để trang web khác không gọi lén được.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { IS_WIN, ROOT, isMain } from '../platform.mjs';
import { DATA_DIR, PORT, AI_EFFORTS, AI_MODELS, loadSettings, saveSettings } from '../config.mjs';
import { LOGO_EXT, LOGO_POSITIONS, PAGES_MAX, PAGES_MIN, SPEC_DEFAULT, cleanSpec, hasSources, safeName } from '../options.mjs';
import * as jobs from '../jobs.mjs';
import * as src from '../sources.mjs';
import * as drive from '../drive.mjs';
import * as tg from '../telegram.mjs';
import * as autostart from '../autostart.mjs';
import { checks as doctorChecks } from '../doctor.mjs';
import { codexBin } from '../codex.mjs';
import { fonts, themes, trySkillDir } from '../skill.mjs';
import { claudeBin } from '../claude.mjs';
import { saveStream } from '../upload.mjs';
import { createRunner, isAlive } from '../queue.mjs';

const WEB = path.join(ROOT, 'web');
const LAST_LOGO = path.join(DATA_DIR, 'last-logo');   // logo dùng gần nhất: form tự điền lại, bản nháp từ Telegram dùng lại
const STATIC = { '/': ['index.html', 'text/html; charset=utf-8'], '/index.html': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'] };
// Tài sản giao diện MDS: web/mds (token, theme, font, icon — sinh bởi tools/web/sync-mds.mjs) và web/ui (control JS viết tay).
// Chỉ phục vụ đúng các tệp có thật trong hai thư mục này lúc khởi động, đuôi nằm trong danh sách dưới đây (không ghép đường dẫn từ yêu cầu).
const MDS_MIME = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' };
const addStaticDir = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name), rel = path.relative(WEB, full).split(path.sep).join('/');
    if (e.isDirectory()) addStaticDir(full);
    else if (MDS_MIME[path.extname(e.name)]) STATIC[`/${rel}`] = [rel, MDS_MIME[path.extname(e.name)]];
  }
};
addStaticDir(path.join(WEB, 'mds')); addStaticDir(path.join(WEB, 'ui'));
const IMG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const FILE_MIME = { html: 'text/html; charset=utf-8', pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
const LOGO_MAX = 10 * 1024 * 1024;

const runner = createRunner();

// ───────── tiện ích HTTP
const send = (res, code, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const fail = (res, code, msg) => send(res, code, { error: msg });
const readBody = (req) => new Promise((ok, no) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 2_500_000) { no(Object.assign(new Error('Nội dung gửi lên quá lớn.'), { code: 413 })); req.destroy(); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(Object.assign(new Error('JSON không hợp lệ.'), { code: 400 })); } });
});
const sendFile = (res, file, type, download = '') => {
  const st = fs.statSync(file);
  res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...(download ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(download)}` } : {}) });
  fs.createReadStream(file).pipe(res);
};
const inside = (file, dir) => { const r = path.relative(path.resolve(dir), path.resolve(file)); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };

// ───────── cách nhìn một việc (gửi ra trang)
function jobView(st, { full = false } = {}) {
  const v = { ...st, position: runner.position(st.id) };
  if (full) {
    v.spec = jobs.readSpec(st.id);
    v.uploads = src.listUploads(st.id);
    v.logoOk = !!v.spec?.logo?.file && fs.existsSync(path.join(src.logoDir(st.id), v.spec.logo.file));
  }
  return v;
}
const needJob = (id, res) => {
  if (!jobs.ID_RE.test(id) || !jobs.exists(id)) { fail(res, 404, 'Không thấy việc này.'); return null; }
  return jobs.readStatus(id);
};
const formOf = (spec) => { const { sources, title, ...rest } = spec; return rest; }; // nhớ thiết lập (không nhớ tài liệu/tên bài)
const lastLogoFile = (name) => { const n = safeName(name); return n && LOGO_EXT.test(n) ? path.join(LAST_LOGO, n) : ''; };

function adoptLastLogo(id, spec) {
  if (!spec.logo.file) return;
  const from = lastLogoFile(spec.logo.file), to = path.join(src.logoDir(id), spec.logo.file);
  if (from && fs.existsSync(from) && !fs.existsSync(to)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
}

function startJob(id) {
  const st = jobs.readStatus(id), spec = jobs.readSpec(id);
  if (!hasSources(spec) && !src.listUploads(id).length) throw Object.assign(new Error('Chưa có tài liệu: thêm file, đường dẫn, link tài liệu hoặc dán nội dung.'), { code: 400 });
  if (!['draft', 'error', 'cancelled', 'done'].includes(st.state)) throw Object.assign(new Error('Việc này đang chờ hoặc đang chạy.'), { code: 409 });
  if (spec.driveUpload && !drive.status().connected) jobs.appendLog(id, '! Chưa kết nối Google Drive: bỏ qua bước lưu lên Drive.');
  runner.add(id);
  return jobs.readStatus(id);
}

// ───────── định tuyến
const handler = async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const p = decodeURIComponent(url.pathname);
    const host = String(req.headers.host ?? '').split(':')[0];
    if (!['localhost', '127.0.0.1'].includes(host)) return fail(res, 403, 'Chỉ dùng tại máy.');
    if (req.method !== 'GET') {
      const origin = req.headers.origin;
      if (req.headers['x-xslide'] !== '1' || (origin && new URL(origin).host !== req.headers.host)) return fail(res, 403, 'Yêu cầu không hợp lệ.');
    }
    if (req.method === 'GET' && STATIC[p]) {
      const [f, type] = STATIC[p], file = path.join(WEB, f);
      return fs.existsSync(file) ? sendFile(res, file, type) : fail(res, 404, 'Thiếu file giao diện.');
    }

    // —— thông tin chung cho form
    if (req.method === 'GET' && p === '/api/meta') {
      const sk = trySkillDir();
      const settings = loadSettings();
      return send(res, 200, {
        skill: !!sk, claude: !!claudeBin(), codex: !!codexBin(), platform: process.platform, port: PORT, root: ROOT, steps: jobs.STEPS.map(({ id, label }) => ({ id, label })),
        themes: sk ? themes() : [], fonts: sk ? fonts() : [],
        logoPositions: LOGO_POSITIONS, pages: { min: PAGES_MIN, max: PAGES_MAX },
        models: AI_MODELS, efforts: AI_EFFORTS, defaults: SPEC_DEFAULT(), settings,
        form: settings.form,
        lastLogo: settings.form?.logo?.file && lastLogoFile(settings.form.logo.file) && fs.existsSync(lastLogoFile(settings.form.logo.file)) ? settings.form.logo.file : '',
      });
    }
    if (req.method === 'GET' && p === '/api/last-logo') {
      const f = lastLogoFile(url.searchParams.get('name') ?? '');
      return f && fs.existsSync(f) ? sendFile(res, f, IMG_MIME[path.extname(f).toLowerCase()] ?? 'application/octet-stream') : fail(res, 404, 'Không có logo.');
    }
    if (req.method === 'GET' && p === '/api/doctor') return send(res, 200, doctorChecks());

    // —— thiết lập theo máy
    if (p === '/api/settings') {
      if (req.method === 'GET') return send(res, 200, loadSettings());
      if (req.method === 'PUT') {
        const b = await readBody(req), patch = {};
        if (b.outputDir !== undefined) patch.outputDir = b.outputDir;
        if (b.ai && typeof b.ai === 'object') patch.ai = { model: b.ai.model, effort: b.ai.effort };
        if (typeof b.driveUpload === 'boolean') patch.driveUpload = b.driveUpload;
        if (b.keepJobs !== undefined) { const k = Math.round(+b.keepJobs); if (!(k >= 5 && k <= 500)) return fail(res, 400, 'Số việc giữ lại phải từ 5 đến 500.'); patch.keepJobs = k; }
        return send(res, 200, saveSettings(patch));
      }
    }

    // —— danh sách + tạo việc
    if (p === '/api/jobs' && req.method === 'GET') return send(res, 200, { jobs: jobs.listJobs().slice(0, 60).map((j) => jobView(j)), running: runner.runningId });
    if (p === '/api/jobs' && req.method === 'POST') {
      const b = await readBody(req);
      const spec = cleanSpec(b.spec);
      const source = ['web', 'telegram'].includes(b.source) ? b.source : 'web';
      const st = jobs.createJob(spec, { state: 'draft', source });
      adoptLastLogo(st.id, spec);
      if (source === 'web') saveSettings({ form: formOf(spec) });
      if (b.start) { try { startJob(st.id); } catch (e) { jobs.deleteJob(st.id); throw e; } }
      return send(res, 200, { id: st.id, job: jobView(jobs.readStatus(st.id), { full: true }) });
    }

    // —— một việc
    const m = /^\/api\/jobs\/([\w-]+)(?:\/([a-z]+))?$/.exec(p);
    if (m) {
      const [, id, act] = m;
      const st = needJob(id, res);
      if (!st) return;
      if (req.method === 'GET' && !act) return send(res, 200, jobView(st, { full: true }));
      if (req.method === 'GET' && act === 'log') { const r = jobs.readLog(id, +(url.searchParams.get('from') ?? 0)); return send(res, 200, { ...r, state: st.state }); }
      if (req.method === 'GET' && act === 'sheet') {
        const f = path.join(jobs.jobDir(id), 'project', 'review', 'sheet.jpg');
        return fs.existsSync(f) ? sendFile(res, f, 'image/jpeg') : fail(res, 404, 'Chưa có ảnh xem trước.');
      }
      if (req.method === 'GET' && act === 'logo') {
        const lf = jobs.readSpec(id)?.logo?.file, f = lf ? path.join(src.logoDir(id), lf) : '';
        return f && fs.existsSync(f) ? sendFile(res, f, IMG_MIME[path.extname(f).toLowerCase()] ?? 'application/octet-stream') : fail(res, 404, 'Không có logo.');
      }
      if (req.method === 'GET' && act === 'file') {
        const kind = url.searchParams.get('kind') ?? '', f = st.outputs?.[kind];
        if (!FILE_MIME[kind] || !f || !fs.existsSync(f)) return fail(res, 404, 'Chưa có file này.');
        if (st.outputs.dir && !inside(f, st.outputs.dir)) return fail(res, 403, 'File ngoài thư mục kết quả.');
        return sendFile(res, f, FILE_MIME[kind], path.basename(f));
      }
      const draft = st.state === 'draft';
      if (req.method === 'PUT' && act === 'spec') {
        if (!draft) return fail(res, 409, 'Việc đã bắt đầu, không sửa thiết lập được.');
        const old = jobs.readSpec(id), spec = cleanSpec({ ...(await readBody(req)).spec });
        spec.sources.uploads = src.listUploads(id).map((u) => u.name);
        if (spec.logo.file === '' && old.logo.file) fs.rmSync(src.logoDir(id), { recursive: true, force: true });
        jobs.writeSpec(id, spec);
        jobs.updateStatus(id, { title: spec.title });
        return send(res, 200, { ok: true });
      }
      if (act === 'upload') {
        if (!draft) return fail(res, 409, 'Việc đã bắt đầu, không thêm file được.');
        const name = url.searchParams.get('name') ?? '';
        if (req.method === 'POST') {
          const r = await src.saveUpload(id, name, req);
          const spec = jobs.readSpec(id); if (!spec.sources.uploads.includes(r.name)) { spec.sources.uploads.push(r.name); jobs.writeSpec(id, spec); }
          return send(res, 200, { ...r, uploads: src.listUploads(id) });
        }
        if (req.method === 'DELETE') {
          src.removeUpload(id, name);
          const spec = jobs.readSpec(id); spec.sources.uploads = spec.sources.uploads.filter((n) => n !== safeName(name)); jobs.writeSpec(id, spec);
          return send(res, 200, { uploads: src.listUploads(id) });
        }
      }
      if (act === 'logo') {
        if (!draft) return fail(res, 409, 'Việc đã bắt đầu, không đổi logo được.');
        if (req.method === 'POST') {
          const name = safeName(url.searchParams.get('name') ?? '');
          if (!name || !LOGO_EXT.test(name)) return fail(res, 400, 'Logo phải là PNG, JPG hoặc WEBP (không nhận SVG).');
          fs.rmSync(src.logoDir(id), { recursive: true, force: true });
          const r = await saveStream(src.logoDir(id), name, req, LOGO_MAX, 'Logo quá 10 MB.');
          const spec = jobs.readSpec(id); spec.logo.file = name; jobs.writeSpec(id, spec);
          fs.rmSync(LAST_LOGO, { recursive: true, force: true }); fs.mkdirSync(LAST_LOGO, { recursive: true }); // chỉ giữ logo gần nhất
          fs.copyFileSync(path.join(src.logoDir(id), name), path.join(LAST_LOGO, name));
          if (jobs.readStatus(id).source === 'web') { const s = loadSettings(); saveSettings({ form: { ...s.form, logo: { ...(s.form.logo ?? {}), file: name, pos: spec.logo.pos } } }); }
          return send(res, 200, { ...r, name });
        }
        if (req.method === 'DELETE') {
          fs.rmSync(src.logoDir(id), { recursive: true, force: true });
          const spec = jobs.readSpec(id); spec.logo.file = ''; jobs.writeSpec(id, spec);
          return send(res, 200, { ok: true });
        }
      }
      if (req.method === 'POST' && (act === 'start' || act === 'retry')) return send(res, 200, jobView(startJob(id), { full: true }));
      if (req.method === 'POST' && act === 'cancel') return runner.cancel(id) ? send(res, 200, jobView(jobs.readStatus(id))) : fail(res, 409, 'Việc này không đang chạy.');
      if (req.method === 'POST' && act === 'open') {
        const dir = st.outputs?.dir || loadSettings().outputDir;
        if (!fs.existsSync(dir)) return fail(res, 404, 'Chưa có thư mục kết quả.');
        spawn(IS_WIN ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
        return send(res, 200, { ok: true, dir });
      }
      if (req.method === 'DELETE' && !act) {
        if (['queued', 'running'].includes(st.state)) return fail(res, 409, 'Việc đang chờ/đang chạy — huỷ trước rồi mới xoá.');
        runner.remove(id);
        jobs.deleteJob(id);
        return send(res, 200, { ok: true });
      }
    }

    // —— tự khởi động cùng Windows
    if (p === '/api/autostart') {
      if (req.method === 'PUT') { const b = await readBody(req); return send(res, 200, { ...(b.on ? autostart.enable() : autostart.disable()), boot: autostart.bootStatus() }); }
      return send(res, 200, { ...autostart.status(), boot: autostart.bootStatus() });
    }
    if (p === '/api/autostart/boot' && req.method === 'PUT') {
      try { const b = await readBody(req); return send(res, 200, b.on ? await autostart.bootEnable() : await autostart.bootDisable()); }
      catch (e) { return fail(res, 400, e.message); }
    }

    // —— Telegram
    if (p === '/api/telegram') {
      try {
        if (req.method === 'GET') return send(res, 200, tg.status());
        if (req.method === 'DELETE') return send(res, 200, tg.forget());
        if (req.method === 'PUT') { const b = await readBody(req); return send(res, 200, b.token !== undefined ? await tg.setToken(b.token) : tg.setNotify(b.notify)); }
      } catch (e) { return fail(res, e.code === 400 ? 400 : 502, e.message); }
    }
    if (p === '/api/telegram/unlink' && req.method === 'POST') return send(res, 200, tg.unlink());
    if (p === '/api/telegram/test' && req.method === 'POST') {
      const ok = await tg.send('✓ Xưởng slide kết nối được với điện thoại của bạn.');
      return ok ? send(res, 200, { ok: true }) : fail(res, 400, tg.status().error || 'Chưa liên kết chat Telegram.');
    }

    // —— Google Drive
    if (p.startsWith('/api/drive')) {
      if (req.method === 'GET' && p === '/api/drive') return send(res, 200, drive.status());
      if (req.method === 'GET' && p === '/api/drive/callback') {
        let to;
        try { to = await drive.handleCallback(url.searchParams); to += `${to.includes('?') ? '&' : '?'}drive=ok`; }
        catch (e) { to = `${e.back ?? '#/settings'}${(e.back ?? '').includes('?') ? '&' : '?'}drive_err=${encodeURIComponent(e.message)}`; }
        res.writeHead(302, { location: `http://localhost:${PORT}/${to}`, 'cache-control': 'no-store' });
        return res.end();
      }
      try {
        if (req.method === 'PUT' && p === '/api/drive/client') { drive.saveClient(await readBody(req)); return send(res, 200, drive.status()); }
        if (req.method === 'DELETE' && p === '/api/drive/client') { await drive.disconnect(); drive.forgetClient(); return send(res, 200, drive.status()); }
        if (req.method === 'POST' && p === '/api/drive/connect') { const b = await readBody(req); return send(res, 200, { url: drive.authUrl(PORT, '#/settings', { read: !!b.read || drive.status().canRead }) }); }
        if (req.method === 'POST' && p === '/api/drive/disconnect') { await drive.disconnect(); return send(res, 200, drive.status()); }
      } catch (e) { if (e instanceof drive.DriveError) return fail(res, 400, e.message); throw e; }
    }
    fail(res, 404, 'Không có.');
  } catch (e) {
    fail(res, typeof e.code === 'number' && e.code >= 400 && e.code < 600 ? e.code : 500, e.message);
  }
};

const server = http.createServer(handler);
let sweeper = null;

/** Mở máy chủ: chạy thẳng `node tools/web/server.mjs`, hoặc tools/boot.mjs gọi (chạy nền khi bật máy). */
export function main() {
  const listen = () => server.listen(PORT, '127.0.0.1', () => {
    console.log(`Xưởng slide: http://localhost:${PORT}${trySkillDir() ? '' : '  (CHƯA thấy skill misa-html-deck — chạy: node tools/deck.mjs doctor)'}`);
    // việc đang chạy dở khi tắt máy → báo lỗi gián đoạn; việc đang chờ → xếp lại
    runner.restore(jobs.recover(isAlive));
    sweeper = setInterval(() => runner.pump(), 5000); // việc chạy ở tiến trình khác kết thúc thì nhận việc kế tiếp
    tg.start({ port: PORT });
    if (process.env.XSLIDE_BOOT) tg.notifyBoot().catch(() => {});
  });
  let waiting = false;
  server.on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    // bản tự mở khi bật máy: đứng chờ, bản kia tắt thì tự nhận cổng
    if (process.env.XSLIDE_AUTOSTART) {
      if (!waiting) console.log(`Cổng ${PORT} đang có Xưởng slide khác — chờ cổng trống để tự nhận…`);
      waiting = true;
      return void setTimeout(listen, 10000);
    }
    console.log(`Cổng ${PORT} đã có Xưởng slide đang chạy — mở http://localhost:${PORT}. (Muốn chạy bản này: tắt bản kia trước.)`);
    process.exit(0);
  });
  listen();
}
export { server, runner, sweeper };
if (isMain(import.meta.url)) main();
