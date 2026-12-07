// Kiểm thử tích hợp: máy chủ thật (tiến trình con) + "claude" giả + Bot API Telegram giả. Không tốn token, không chạm dữ liệu thật.
// Pipeline chạy thật phần còn lại (đọc tài liệu, dựng khung, build.py, lint bố cục bằng Chrome) nên cần skill + Chrome; thiếu thì bỏ qua.
// Xuất PDF/PPTX tắt để chạy nhanh (đã thử riêng ở lần chạy thật).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const { trySkillDir } = await import('../skill.mjs');
const { chromePath } = await import('../doctor.mjs');
const SKIP = !trySkillDir() || !chromePath() ? 'cần skill misa-html-deck và Chrome' : false;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xslide-e2e-'));
const free = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const H = { 'x-xslide': '1', 'content-type': 'application/json' };

// ───────── Bot API giả
const tgCalls = []; const updates = []; let upId = 100;
const TOKEN = '123456789:AAFakeFakeFakeFakeFakeFakeFakeFakeFak';
const fakeTg = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const m = /^\/(file\/)?bot([^/]+)\/(.+)$/.exec(req.url);
    const reply = (result) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, result })); };
    if (!m || m[2] !== TOKEN) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' })); }
    if (m[1]) { res.writeHead(200); return res.end(Buffer.from('# Tai lieu tu Telegram\n\nNoi dung bai trinh bay thu nghiem qua bot.\n\n1. Y mot\n2. Y hai\n3. Y ba\n')); }
    const method = m[3], ct = req.headers['content-type'] ?? '';
    const body = ct.includes('json') ? JSON.parse(Buffer.concat(chunks).toString() || '{}') : { multipart: true, size: Buffer.concat(chunks).length, text: Buffer.concat(chunks).toString('latin1').slice(0, 400) };
    tgCalls.push({ method, body });
    if (method === 'getMe') return reply({ id: 1, username: 'fake_bot' });
    if (method === 'getFile') return reply({ file_path: 'docs/tai-lieu.md' });
    if (method === 'getUpdates') {
      for (let i = 0; i < 10 && !updates.some((u) => u.update_id >= (body.offset ?? 0)); i++) await sleep(100);
      return reply(updates.filter((u) => u.update_id >= (body.offset ?? 0)));
    }
    return reply(method === 'sendMessage' ? { message_id: tgCalls.length } : true);
  });
});
const sent = (pred) => tgCalls.filter((c) => c.method === 'sendMessage' && pred(c.body));
const waitFor = async (fn, ms = 20000, what = 'điều kiện') => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`Quá hạn chờ ${what}`); await sleep(250); } };
const push = (u) => updates.push({ update_id: ++upId, ...u });

let port, base, srv, srvOut = '';
const api = async (m, p, body, headers = H) => { const r = await fetch(`${base}${p}`, { method: m, headers, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };

before(async () => {
  if (SKIP) return;
  const tgPort = await free(); await new Promise((ok) => fakeTg.listen(tgPort, '127.0.0.1', ok));
  port = await free(); base = `http://localhost:${port}`;
  srv = spawn(process.execPath, [path.join(ROOT, 'tools', 'web', 'server.mjs')], {
    cwd: ROOT, windowsHide: true,
    env: { ...process.env, PORT: String(port), XSLIDE_DATA_DIR: path.join(tmp, 'data'), XSLIDE_CONFIG_DIR: path.join(tmp, 'conf'), XSLIDE_OUTPUT_DIR: path.join(tmp, 'out'),
      XSLIDE_CLAUDE_BIN: path.join(ROOT, 'tools', 'test', 'fixtures', 'fake-claude.mjs'), XSLIDE_TELEGRAM_BASE: `http://127.0.0.1:${tgPort}`, FAKE_BAD: '1' },
  });
  srv.stdout.on('data', (c) => { srvOut += c; }); srv.stderr.on('data', (c) => { srvOut += c; });
  await waitFor(() => /http:\/\/localhost/.test(srvOut), 15000, 'máy chủ khởi động');
});
after(() => { srv?.kill(); fakeTg.close(); });

test('bảo vệ: Host lạ 403, ghi không có x-xslide 403, Origin lạ 403, tệp ngoài danh sách trắng 404', { skip: SKIP }, async () => {
  const code = await new Promise((ok) => http.get({ host: '127.0.0.1', port, path: '/api/meta', headers: { host: 'evil.example.com' } }, (r) => { r.resume(); ok(r.statusCode); }));
  assert.equal(code, 403);
  assert.equal((await api('POST', '/api/jobs', { spec: {} }, { 'content-type': 'application/json' })).status, 403);
  assert.equal((await api('POST', '/api/jobs', { spec: {} }, { ...H, origin: 'http://evil.example.com' })).status, 403);
  assert.equal((await fetch(`${base}/package.json`)).status, 404);
  assert.equal((await fetch(`${base}/../../etc/passwd`)).status, 404);
  assert.equal((await fetch(`${base}/`)).status, 200);
  assert.match((await (await fetch(`${base}/app.js`)).text()), /textContent/);
});

test('tài sản MDS: chỉ phục vụ đúng tệp trong web/mds và web/ui, đúng kiểu nội dung; không đi ra ngoài thư mục', { skip: SKIP }, async () => {
  const get = (p) => fetch(`${base}${p}`);
  for (const [p, type] of [['/mds/tokens.css', 'text/css'], ['/mds/themes/green.css', 'text/css'], ['/mds/icons.js', 'text/javascript'], ['/ui/mds-ui.js', 'text/javascript'], ['/ui/theme.js', 'text/javascript'], ['/mds/fonts/InterVariable.woff2', 'font/woff2']]) {
    const r = await get(p); assert.equal(r.status, 200, p); assert.ok((r.headers.get('content-type') ?? '').startsWith(type), `${p}: ${r.headers.get('content-type')}`);
  }
  for (const p of ['/mds/', '/mds', '/mds/../package.json', '/mds/%2e%2e/package.json', '/ui/../tools/config.mjs', '/mds/LICENSE-icons.txt', '/mds/themes/nope.css']) assert.equal((await get(p)).status, 404, p);
});

test('meta: đủ theme, font, 6 vị trí logo, giới hạn số trang, 6 bước', { skip: SKIP }, async () => {
  const { body } = await api('GET', '/api/meta');
  assert.ok(body.themes.length >= 15); assert.ok(body.fonts.length >= 6); assert.equal(body.logoPositions.length, 6);
  assert.deepEqual(body.pages, { min: 3, max: 80 }); assert.equal(body.steps.length, 6); assert.equal(typeof body.codex, 'boolean', 'meta cho biết máy có codex hay không');
});

test('thiết lập: sai thư mục/model/keepJobs bị từ chối', { skip: SKIP }, async () => {
  assert.equal((await api('PUT', '/api/settings', { outputDir: 'tuong-doi' })).status, 400);
  assert.equal((await api('PUT', '/api/settings', { ai: { model: 'bad model!', effort: 'medium' } })).status, 400);
  assert.equal((await api('PUT', '/api/settings', { keepJobs: 2 })).status, 400);
  assert.equal((await api('PUT', '/api/settings', { keepJobs: 50 })).body.keepJobs, 50);
});

test('tạo việc: thiếu nguồn, upload sai đuôi/SVG, xoá file, logo sai', { skip: SKIP }, async () => {
  assert.equal((await api('POST', '/api/jobs', { spec: { pages: { mode: 'count', count: 2 } } })).status, 400);
  const c = await api('POST', '/api/jobs', { spec: {}, start: true });
  assert.equal(c.status, 400, 'start không có tài liệu → 400 và không để lại bản nháp rác');
  const { id } = (await api('POST', '/api/jobs', { spec: { title: 'nháp' } })).body;
  const up = (name, data = 'x') => fetch(`${base}/api/jobs/${id}/upload?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-xslide': '1' }, body: data });
  assert.equal((await up('a.exe')).status, 400); assert.equal((await up('a.svg')).status, 400); assert.equal((await up('../../x.md')).status, 200, 'tên bị làm sạch, không thoát thư mục');
  const j = (await api('GET', `/api/jobs/${id}`)).body;
  assert.deepEqual(j.uploads.map((u) => u.name), ['x.md']); assert.deepEqual(j.spec.sources.uploads, ['x.md']);
  assert.equal((await api('DELETE', `/api/jobs/${id}/upload?name=x.md`)).body.uploads.length, 0);
  assert.equal((await up('bai-giang.html', '<section class="slide"><h1>Xin chào</h1></section>')).status, 200, 'file HTML đính kèm được nhận (chỉ đọc chữ)');
  assert.deepEqual((await api('GET', `/api/jobs/${id}`)).body.uploads.map((u) => u.name), ['bai-giang.html']);
  assert.equal((await api('DELETE', `/api/jobs/${id}/upload?name=bai-giang.html`)).body.uploads.length, 0);
  // link tài liệu: nhận Google/Gamma/web, từ chối giao thức lạ; việc cũ lưu bằng driveLinks vẫn hiện đúng
  const put = (links) => api('PUT', `/api/jobs/${id}/spec`, { spec: { title: 'nháp', sources: { links }, logo: { use: false } } });
  const okLinks = ['https://gamma.app/docs/abc', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit'];
  const pr = await put(okLinks); assert.equal(pr.status, 200); assert.deepEqual((await api('GET', `/api/jobs/${id}`)).body.spec.sources.links, okLinks);
  assert.equal((await api('GET', `/api/jobs/${id}`)).body.spec.logo.use, false, 'công tắc logo được lưu');
  assert.equal((await put(['ftp://x.com/a'])).status, 400);
  assert.equal((await put([])).status, 200, 'gỡ link để việc lại không có nguồn');
  assert.equal((await fetch(`${base}/api/jobs/${id}/logo?name=l.svg`, { method: 'POST', headers: { 'x-xslide': '1' }, body: '<svg/>' })).status, 400);
  assert.equal((await api('POST', `/api/jobs/${id}/start`)).status, 400);
  assert.equal((await api('GET', '/api/jobs/..%2f..%2fx')).status, 404);
  assert.equal((await api('DELETE', `/api/jobs/${id}`)).status, 200);
});

test('pipeline đầu-cuối: nhiều nguồn, ép đúng số trang (vòng sửa), logo, tuỳ chọn, hàng đợi 1 việc/lúc, tải file, huỷ', { skip: SKIP, timeout: 280000 }, async () => {
  // việc A: tải file + dán, count=7, logo, tắt PDF/PPTX
  const spec = { title: '', sources: { paste: 'Đoạn nội dung dán thêm.' }, pages: { mode: 'count', count: 7 }, logo: { file: 'logo.png', pos: 'bottom-right' },
    titleUpper: true, showProgress: false, showPageNumber: false, web: false, outputs: { html: true, pdf: false, pptx: false }, ai: { model: 'sonnet', effort: 'low' }, theme: 'ocean-fresh' };
  const a = (await api('POST', '/api/jobs', { spec, source: 'web' })).body.id;
  assert.equal((await fetch(`${base}/api/jobs/${a}/upload?name=tai-lieu.md`, { method: 'POST', headers: { 'x-xslide': '1' }, body: '# Tài liệu\n\nNội dung A.\n' })).status, 200);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  assert.equal((await fetch(`${base}/api/jobs/${a}/logo?name=logo.png`, { method: 'POST', headers: { 'x-xslide': '1' }, body: png })).status, 200);
  // việc B và C xếp hàng sau A
  const mk = async (t) => { const id = (await api('POST', '/api/jobs', { spec: { title: t, sources: { paste: `Nội dung ${t}` }, pages: { mode: 'auto' }, outputs: { html: true, pdf: false, pptx: false }, web: false } })).body.id; return id; };
  const b = await mk('B'), c = await mk('C');
  assert.ok(['queued', 'running'].includes((await api('POST', `/api/jobs/${a}/start`)).body.state));
  await api('POST', `/api/jobs/${b}/start`); await api('POST', `/api/jobs/${c}/start`);
  await waitFor(async () => (await api('GET', `/api/jobs/${a}`)).body.state === 'running', 15000, 'A chạy');
  const mid = { b: (await api('GET', `/api/jobs/${b}`)).body, c: (await api('GET', `/api/jobs/${c}`)).body };
  assert.equal(mid.b.state, 'queued'); assert.equal(mid.c.state, 'queued'); assert.ok(mid.b.position >= 1 && mid.c.position > mid.b.position, 'B, C chờ theo thứ tự');
  assert.equal((await api('POST', `/api/jobs/${c}/cancel`)).body.state, 'cancelled', 'huỷ việc đang chờ');
  assert.equal((await api('DELETE', `/api/jobs/${b}`)).status, 409, 'không xoá được việc đang chờ');

  const doneA = await waitFor(async () => { const j = (await api('GET', `/api/jobs/${a}`)).body; return ['done', 'error'].includes(j.state) ? j : null; }, 200000, 'A xong');
  const logA = (await api('GET', `/api/jobs/${a}/log?from=0`)).body.text;
  assert.equal(doneA.state, 'done', `${doneA.error}\n${logA}`);
  assert.equal(doneA.slides, 7, 'đúng 7 trang dù fake-claude lần đầu soạn thiếu 1 (vòng sửa)');
  assert.match(logA, /Cần sửa: Số slide hiện là 6 nhưng yêu cầu ĐÚNG 7/); assert.match(logA, /Claude sửa theo kết quả kiểm tra/);
  assert.equal(doneA.warnings.length, 0, doneA.warnings.join('|'));
  const css = fs.readFileSync(path.join(tmp, 'data', 'jobs', a, 'project', 'src', 'custom.css'), 'utf8');
  assert.match(css, /#foot \.parts\{display:none\}/); assert.match(css, /#foot \.pg\{display:none\}/); assert.match(css, /#logo\{[^}]*bottom/);
  const deck = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'jobs', a, 'project', 'deck.json'), 'utf8'));
  assert.equal(deck.theme, 'ocean-fresh'); assert.equal(deck.title_case, 'upper'); assert.equal(deck.logo, 'assets/logo-nguoi-dung.png');
  const dl = await fetch(`${base}/api/jobs/${a}/file?kind=html`);
  assert.equal(dl.status, 200); assert.match(dl.headers.get('content-disposition'), /attachment/);
  const html = await dl.text(); assert.equal((html.match(/<section\b[^>]*\bclass="[^"]*\bslide\b/g) ?? []).length, 7);
  assert.equal((await fetch(`${base}/api/jobs/${a}/file?kind=pdf`)).status, 404, 'đã tắt PDF');
  assert.equal((await fetch(`${base}/api/jobs/${a}/file?kind=exe`)).status, 404);
  assert.equal((await fetch(`${base}/api/jobs/${a}/sheet`)).status, 404, 'ảnh lưới chỉ có khi Claude thật chạy check.mjs; claude giả không chạy');

  // việc B (auto) tự chạy sau A
  const doneB = await waitFor(async () => { const j = (await api('GET', `/api/jobs/${b}`)).body; return ['done', 'error'].includes(j.state) ? j : null; }, 120000, 'B xong');
  assert.equal(doneB.state, 'done', doneB.error);
  assert.equal(doneB.slides, 6, 'chế độ auto: không ép số trang (fake-claude mặc định 6)');
  assert.equal((await api('GET', `/api/jobs/${c}`)).body.state, 'cancelled');
  // chạy lại việc đã xong → xếp hàng lại, và xoá được khi xong
  assert.ok(['queued', 'running'].includes((await api('POST', `/api/jobs/${c}/retry`)).body.state));
  assert.equal((await api('POST', `/api/jobs/${c}/cancel`)).body.state, 'cancelled', 'huỷ việc đang chạy');
  await sleep(1500);
  assert.equal((await api('GET', `/api/jobs/${c}`)).body.state, 'cancelled');
  assert.equal((await api('DELETE', `/api/jobs/${c}`)).status, 200);
});

test('Telegram: liên kết bằng mã, chat lạ bị bỏ qua, gửi file → bản nháp → chọn số trang → bắt đầu → báo xong', { skip: SKIP, timeout: 200000 }, async () => {
  assert.equal((await api('PUT', '/api/telegram', { token: 'sai-dinh-dang' })).status, 400);
  assert.equal((await api('PUT', '/api/telegram', { token: '123456789:ZZFakeFakeFakeFakeFakeFakeFakeFakeFak' })).status, 400, 'token sai bị Telegram từ chối');
  const st = (await api('PUT', '/api/telegram', { token: TOKEN })).body;
  assert.equal(st.configured, true); assert.equal(st.bot, 'fake_bot'); assert.match(st.code, /^\d{6}$/); assert.equal(st.linked, false);
  const cmds = tgCalls.find((x) => x.method === 'setMyCommands'); assert.ok(cmds.body.commands.some((x) => x.command === 'trangthai'));
  // mã sai / chat lạ
  push({ message: { chat: { id: 777, first_name: 'Lạ' }, text: '/start 000000' } });
  await waitFor(() => sent((b) => b.chat_id === 777).length, 8000, 'trả lời mã sai');
  assert.equal((await api('GET', '/api/telegram')).body.linked, false);
  push({ message: { chat: { id: 555, first_name: 'Chủ', last_name: 'Máy' }, text: `/start ${st.code}` } });
  await waitFor(async () => (await api('GET', '/api/telegram')).body.linked, 8000, 'liên kết');
  assert.equal((await api('GET', '/api/telegram')).body.chatName, 'Chủ Máy');
  assert.equal((await api('GET', '/api/telegram')).body.code, '', 'mã không còn lộ sau khi liên kết');
  // chat lạ gửi file → không tạo việc, không trả lời
  const jobsBefore = (await api('GET', '/api/jobs')).body.jobs.length, replies = sent((b) => b.chat_id === 888).length;
  push({ message: { chat: { id: 888 }, document: { file_id: 'f', file_name: 'x.md', file_size: 10 } } });
  await sleep(1500);
  assert.equal((await api('GET', '/api/jobs')).body.jobs.length, jobsBefore); assert.equal(sent((b) => b.chat_id === 888).length, replies);
  // chủ gửi file lạ đuôi → báo không đọc được
  push({ message: { chat: { id: 555 }, document: { file_id: 'f0', file_name: 'x.exe', file_size: 10 } } });
  await waitFor(() => sent((b) => b.chat_id === 555 && /Chưa đọc được loại file/.test(b.text)).length, 8000, 'từ chối .exe');
  // chủ gửi file hợp lệ → bản nháp
  push({ message: { chat: { id: 555 }, document: { file_id: 'f1', file_name: 'tai-lieu.md', file_size: 200 } } });
  const draftMsg = await waitFor(() => sent((b) => /Đã nhận:/.test(b.text ?? '')).at(-1), 10000, 'bản nháp');
  const goData = draftMsg.body.reply_markup.inline_keyboard.flat().find((x) => x.callback_data.startsWith('go:')).callback_data;
  const id = goData.slice(3);
  const d = (await api('GET', `/api/jobs/${id}`)).body;
  assert.equal(d.state, 'draft'); assert.equal(d.source, 'telegram'); assert.deepEqual(d.uploads.map((u) => u.name), ['tai-lieu.md']);
  // chọn 9 trang rồi bắt đầu
  push({ callback_query: { id: 'cb1', data: `pg:${id}:9`, message: { message_id: 7, chat: { id: 555 } } } });
  await waitFor(async () => (await api('GET', `/api/jobs/${id}`)).body.spec.pages.count === 9, 8000, 'chọn 9 trang');
  assert.equal((await api('GET', `/api/jobs/${id}`)).body.spec.pages.mode, 'count');
  push({ callback_query: { id: 'cb2', data: `go:${id}`, message: { message_id: 7, chat: { id: 555 } } } });
  const done = await waitFor(async () => { const j = (await api('GET', `/api/jobs/${id}`)).body; return ['done', 'error'].includes(j.state) ? j : null; }, 150000, 'việc Telegram xong');
  assert.equal(done.state, 'done', done.error); assert.equal(done.slides, 9);
  await waitFor(() => sent((b) => /Slide xong/.test(b.text ?? '')).length, 15000, 'báo xong');
  // lệnh
  push({ message: { chat: { id: 555 }, text: '/danhsach' } });
  await waitFor(() => sent((b) => b.chat_id === 555 && b.text.includes(id)).length, 8000, '/danhsach');
  push({ message: { chat: { id: 555 }, text: `/lay ${id} html` } });
  await waitFor(() => tgCalls.some((x) => x.method === 'sendDocument' && x.body.multipart), 8000, '/lay gửi file');
  // thông báo tắt được
  assert.equal((await api('PUT', '/api/telegram', { notify: { done: false } })).body.notify.done, false);
  assert.equal((await api('POST', '/api/telegram/unlink')).body.linked, false);
  assert.equal((await api('DELETE', '/api/telegram')).body.configured, false);
});

test('không rò bí mật: telegram.json không có trong phản hồi API, giao diện không dùng innerHTML', { skip: SKIP }, async () => {
  const all = JSON.stringify([(await api('GET', '/api/meta')).body, (await api('GET', '/api/telegram')).body, (await api('GET', '/api/drive')).body, (await api('GET', '/api/settings')).body]);
  assert.ok(!all.includes(TOKEN)); assert.ok(!/refresh_token|client_secret/.test(all));
  assert.ok(!/\.(inner|outer)HTML\s*[+]?=|insertAdjacentHTML|document\.write/.test(fs.readFileSync(path.join(ROOT, 'web', 'app.js'), 'utf8')), 'dữ liệu động chỉ qua textContent');
});
