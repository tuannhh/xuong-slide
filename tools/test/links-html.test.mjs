// Link tài liệu (Google/Gamma/web), file HTML đính kèm và công tắc "dùng logo trong bài".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xslide-links-'));
process.env.XSLIDE_DATA_DIR = path.join(tmp, 'data');
process.env.XSLIDE_CONFIG_DIR = path.join(tmp, 'conf');
const { isPrivateAddress, fetchLink, isDriveLink, LinkError } = await import('../links.mjs');
const { cleanSpec, hasSources, linksOf, logoOn, isUrl } = await import('../options.mjs');
const { parseArgs, specFromArgs, createFromSpec } = await import('../deck.mjs');
const { appBlock, authorPrompt } = await import('../pipeline.mjs');
const { SPEC_DEFAULT } = await import('../options.mjs');
const { trySkillDir } = await import('../skill.mjs');
const jobs = await import('../jobs.mjs');

const PAGE = '<!doctype html><html><head><meta charset="utf-8"><title>Bài Gamma thử</title><style>.x{}</style><script>boom()</script></head><body><nav>Menu</nav><h1>Chuyên đề thuế</h1><p>Doanh nghiệp siêu nhỏ cần lưu hóa đơn đầy đủ để giải trình khi cơ quan thuế yêu cầu.</p><ul><li>Hóa đơn đầu vào</li><li>Hóa đơn đầu ra</li></ul></body></html>';
const DECK = '<!doctype html><html><head><meta charset="utf-8"><title>Deck thử</title></head><body><section class="slide cover"><h1>Mở đầu</h1></section><section class="slide"><h2>Ý chính một</h2><p>Nội dung một</p></section><section class="slide"><h2>Ý chính hai</h2></section></body></html>';

let server, base;
test.before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (u.pathname === '/deck.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(DECK); }
    if (u.pathname === '/go') { res.writeHead(302, { location: '/page' }); return res.end(); }
    if (u.pathname === '/loop') { res.writeHead(302, { location: '/loop' }); return res.end(); }
    if (u.pathname === '/login') { res.writeHead(403); return res.end('no'); }
    if (u.pathname === '/data.bin') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end('abc'); }
    if (u.pathname === '/note.txt') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end('ghi chú thô'); }
    if (u.pathname === '/zip') { res.writeHead(200, { 'content-type': 'application/zip' }); return res.end('PK'); }
    if (u.pathname === '/big') { res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': String(80 * 1024 * 1024) }); return res.end('x'); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());
const allow = (on) => { if (on) process.env.XSLIDE_ALLOW_PRIVATE_LINKS = '1'; else delete process.env.XSLIDE_ALLOW_PRIVATE_LINKS; };

test('isUrl / isDriveLink: nhận http(s), từ chối ftp, file:, javascript:, link kèm mật khẩu', () => {
  for (const l of ['https://gamma.app/docs/abc', 'http://example.com/a?b=1', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit']) assert.ok(isUrl(l), l);
  for (const l of ['ftp://x.com/a', 'file:///C:/x.html', 'javascript:alert(1)', 'https://u:p@x.com/', 'abc', '']) assert.ok(!isUrl(l), l);
  assert.ok(isDriveLink('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/edit'));
  assert.ok(!isDriveLink('https://gamma.app/docs/abc'));
});

test('isPrivateAddress chặn localhost, mạng LAN, link-local, IPv6 nội bộ; cho phép địa chỉ công khai', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.5', '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1']) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111']) assert.ok(!isPrivateAddress(ip), ip);
});

test('fetchLink: mặc định KHÔNG tải địa chỉ nội bộ (SSRF)', async () => {
  allow(false);
  await assert.rejects(fetchLink(`${base}/page`, path.join(tmp, 'ssrf')), /nội bộ/);
  await assert.rejects(fetchLink('http://169.254.169.254/latest/meta-data', path.join(tmp, 'ssrf')), /nội bộ/);
  await assert.rejects(fetchLink('http://localhost:1/x', path.join(tmp, 'ssrf')), /nội bộ/);
  assert.ok(!fs.existsSync(path.join(tmp, 'ssrf')), 'không tạo file nào');
});

test('fetchLink: trang web → .html; theo chuyển hướng; HTML dạng slide; đoán đuôi theo URL khi server không khai báo', async () => {
  allow(true);
  const d = path.join(tmp, 'ok');
  const a = await fetchLink(`${base}/page`, d);
  assert.equal(a.web, true); assert.equal(path.extname(a.paths[0]), '.html'); assert.match(fs.readFileSync(a.paths[0], 'utf8'), /Chuyên đề thuế/);
  const b = await fetchLink(`${base}/go`, d);
  assert.match(fs.readFileSync(b.paths[0], 'utf8'), /Chuyên đề thuế/, 'theo 302');
  const c = await fetchLink(`${base}/deck.html`, d);
  assert.equal(path.basename(c.paths[0]).endsWith('.html'), true); assert.ok(!/\.html\.html$/.test(c.paths[0]));
  const e = await fetchLink(`${base}/note.txt`, d);
  assert.equal(path.extname(e.paths[0]), '.txt');
});

test('fetchLink: lỗi rõ ràng — cần đăng nhập, loại lạ, vòng chuyển hướng, quá lớn, link sai', async () => {
  allow(true);
  const d = path.join(tmp, 'err');
  await assert.rejects(fetchLink(`${base}/login`, d), /đăng nhập/);
  await assert.rejects(fetchLink(`${base}/zip`, d), /chưa đọc được/);
  await assert.rejects(fetchLink(`${base}/data.bin`, d), /chưa đọc được/, 'octet-stream không có đuôi nhận diện');
  await assert.rejects(fetchLink(`${base}/loop`, d), /chuyển hướng quá nhiều/);
  await assert.rejects(fetchLink(`${base}/big`, d), /quá lớn/);
  await assert.rejects(fetchLink(`${base}/nope`, d), /404/);
  await assert.rejects(fetchLink('ftp://x/y', d), LinkError);
  allow(false);
});

test('spec: links (Google/Gamma/web), logo.use, linksOf đọc cả việc cũ, hasSources', () => {
  const s = cleanSpec({ sources: { links: ['https://gamma.app/docs/abc'] }, logo: { file: 'l.png', use: false } });
  assert.deepEqual(s.sources.links, ['https://gamma.app/docs/abc']); assert.equal(s.logo.use, false); assert.ok(hasSources(s));
  assert.equal(cleanSpec({ logo: { file: 'l.png' } }).logo.use, true, 'mặc định dùng logo');
  assert.equal(cleanSpec({ logo: { use: 'false' } }).logo.use, true, 'chỉ nhận boolean thật');
  assert.deepEqual(linksOf({ sources: { driveLinks: ['https://drive.google.com/x'] } }), ['https://drive.google.com/x']);
  assert.ok(hasSources({ sources: { paste: '', uploads: [], localPaths: [], driveLinks: ['https://drive.google.com/x'] } }));
  assert.ok(!logoOn({ logo: { file: '', use: true } })); assert.ok(!logoOn({ logo: { file: 'l.png', use: false } })); assert.ok(logoOn({ logo: { file: 'l.png', use: true } })); assert.ok(logoOn({ logo: { file: 'l.png' } }));
});

test('CLI: --from tự phân loại link/đường dẫn; --no-logo tắt logo nhưng giữ file', () => {
  const s = specFromArgs(parseArgs(['--from', 'https://gamma.app/docs/abc', '--from', 'D:\\a.html', '--from', 'https://example.com/x', '--logo', 'D:\\l.png', '--no-logo']).opt);
  assert.deepEqual(s.sources.links, ['https://gamma.app/docs/abc', 'https://example.com/x']); assert.deepEqual(s.sources.localPaths, ['D:\\a.html']);
  assert.equal(s.logo.use, false); assert.equal(s.logo.file, 'l.png');
});

test('logo tắt: không có khối CSS logo; câu lệnh cho Claude dặn không thêm logo kể cả logo mặc định', () => {
  const on = appBlock({ ...SPEC_DEFAULT(), logo: { file: 'l.png', pos: 'top-left', use: true } }, { ratio: 2, hasLogo: true });
  assert.match(on, /#logo\{/);
  const off = appBlock({ ...SPEC_DEFAULT(), logo: { file: 'l.png', pos: 'top-left', use: false } }, { ratio: 2, hasLogo: false });
  assert.doesNotMatch(off, /#logo/);
  const p = authorPrompt({ ...SPEC_DEFAULT(), logo: { file: 'l.png', pos: 'top-left', use: false } }, { pagesTarget: null, hasLogo: false });
  assert.match(p, /KHÔNG dùng logo trong bài/); assert.doesNotMatch(p, /Logo người dùng đưa/);
  assert.match(authorPrompt({ ...SPEC_DEFAULT() }, { pagesTarget: null, hasLogo: false }), /Không có logo/);
});

const SKILL = !!trySkillDir();
test('đọc HTML: tải từ link, chia slide, bỏ script/style/nav (cần skill)', { skip: !SKILL }, async () => {
  allow(true);
  const { prepare } = await import('../sources.mjs');
  const st = createFromSpec({ sources: { links: [`${base}/page`, `${base}/deck.html`] } }, { state: 'draft', source: 'cli' });
  const logs = [];
  const r = await prepare(st.id, jobs.readSpec(st.id), { log: (t) => logs.push(t) });
  const md = fs.readFileSync(path.join(r.dir, 'source.md'), 'utf8');
  assert.match(md, /Chuyên đề thuế/); assert.match(md, /Hóa đơn đầu ra/); assert.match(md, /- Hóa đơn đầu vào/);
  assert.doesNotMatch(md, /boom\(\)|Menu/, 'không lấy script/nav');
  assert.match(md, /### Slide 1[\s\S]*Mở đầu[\s\S]*### Slide 2[\s\S]*Ý chính một[\s\S]*### Slide 3/, 'HTML dạng slide chia theo từng slide');
  assert.equal(r.index.files.find((f) => f.name.includes('deck')).pages, 3, 'số slide = số trang gợi ý');
  assert.equal(r.index.pagesHint, 3, 'chỉ một file có số trang (deck) → gợi ý giữ nguyên 3 trang, như PDF/PPTX');
  assert.ok(logs.some((l) => /Tải tài liệu từ link/.test(l)));
  allow(false);
});

test('đọc HTML đính kèm (upload): đọc được chữ và đếm slide (cần skill)', { skip: !SKILL }, async () => {
  const { prepare, uploadsDir } = await import('../sources.mjs');
  const st = createFromSpec({ sources: { uploads: ['bai.html'] } }, { state: 'draft', source: 'cli' });
  fs.mkdirSync(uploadsDir(st.id), { recursive: true });
  fs.writeFileSync(path.join(uploadsDir(st.id), 'bai.html'), DECK);
  const r = await prepare(st.id, jobs.readSpec(st.id), { log() {} });
  assert.equal(r.index.pagesHint, 3, 'một file HTML dạng slide → gợi ý giữ nguyên 3 trang');
  assert.match(fs.readFileSync(path.join(r.dir, 'source.md'), 'utf8'), /Ý chính hai/);
});

test('trang gần như không có chữ: ghi cảnh báo cho người dùng (cần skill)', { skip: !SKILL }, async () => {
  allow(true);
  const srv = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<html><body><div id="app"></div><script>render()</script><p>Đang tải…</p></body></html>'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const { prepare } = await import('../sources.mjs');
    const st = createFromSpec({ sources: { links: [`http://127.0.0.1:${srv.address().port}/app`, `${base}/page`] } }, { state: 'draft', source: 'cli' });
    const logs = [];
    await prepare(st.id, jobs.readSpec(st.id), { log: (t) => logs.push(t) });
    assert.ok(logs.some((l) => /JavaScript|đăng nhập/.test(l) && /ký tự/.test(l)), logs.join('\n'));
  } finally { srv.close(); allow(false); }
});

test('Google Sites: lấy tài liệu HTML nhúng trong data-code (thực thể HTML), bỏ qua data-code nhỏ/không phải HTML', async () => {
  const { embeddedDocs } = await import('../links.mjs');
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inner = `<!DOCTYPE html><html lang="vi"><head><title>Đề án</title></head><body><section class="slide"><h1>Ý "chính" &amp; số 5 &#272;</h1><p>${'Nội dung dài. '.repeat(200)}</p></section></body></html>`;
  const page = `<div data-code="${esc(inner)}"></div><div data-code="${esc('<b>ngắn</b>')}"></div><div data-code="${esc(`<script>${'x'.repeat(2500)}</script>`)}"></div>`;
  const docs = embeddedDocs(page);
  assert.equal(docs.length, 1, 'chỉ nhận tài liệu HTML hoàn chỉnh đủ lớn');
  assert.equal(docs[0], inner, 'giải mã đúng MỘT lớp thực thể (như trình duyệt): &amp;amp; về &amp;, &amp;#272; về &#272;');
  assert.deepEqual(embeddedDocs('<p>không có khung nhúng</p>'), []);
});
