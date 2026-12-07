// Ảnh minh hoạ bằng Codex: kiểm bằng codex giả (fixtures/fake-codex.mjs) — không bao giờ gọi codex thật hay tốn hạn mức.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xslide-codex-'));
process.env.XSLIDE_DATA_DIR = path.join(tmp, 'data');
process.env.XSLIDE_CONFIG_DIR = path.join(tmp, 'conf');
process.env.XSLIDE_OUTPUT_DIR = path.join(tmp, 'out');
process.env.CODEX_HOME = path.join(tmp, 'codex-home');
process.env.XSLIDE_CODEX_BIN = path.join(ROOT, 'tools', 'test', 'fixtures', 'fake-codex.mjs');
process.env.XSLIDE_CLAUDE_BIN = path.join(ROOT, 'tools', 'test', 'fixtures', 'fake-claude.mjs');
const LOG = path.join(tmp, 'codex-calls.jsonl');
process.env.FAKE_CODEX_LOG = LOG;
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const codex = await import('../codex.mjs');
const { cleanSpec, illusOn, SPEC_DEFAULT } = await import('../options.mjs');
const { authorPrompt, fixPrompt } = await import('../pipeline.mjs');
const { trySkillDir } = await import('../skill.mjs');

const calls = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const resetCalls = () => fs.rmSync(LOG, { force: true });
const project = (jobs) => { const p = fs.mkdtempSync(path.join(tmp, 'p-')); if (jobs !== undefined) fs.writeFileSync(path.join(p, 'jobs.json'), typeof jobs === 'string' ? jobs : JSON.stringify(jobs)); return p; };

test('spec.illustrations: mặc định tắt, max kẹp 1–8, dữ liệu rác không làm hỏng', () => {
  assert.deepEqual(SPEC_DEFAULT().illustrations, { use: false, max: 4 });
  assert.equal(illusOn(cleanSpec({})), false);
  assert.deepEqual(cleanSpec({ illustrations: { use: true, max: 99 } }).illustrations, { use: true, max: 8 });
  assert.deepEqual(cleanSpec({ illustrations: { use: true, max: -3 } }).illustrations, { use: true, max: 1 });
  assert.deepEqual(cleanSpec({ illustrations: { use: 'yes', max: 'abc' } }).illustrations, { use: false, max: 4 }, 'use phải là boolean thật; max rác về mặc định');
  assert.equal(illusOn(cleanSpec({ illustrations: { use: true } })), true);
});

test('readJobs: bỏ id sai/trùng/thiếu prompt, aspect lạ về 1:1, vượt max thì cắt và báo', () => {
  const p = project([
    { id: 'a_1', aspect: '16:9', prompt: ' hình A ' }, { id: 'a_1', prompt: 'trùng' }, { id: '../x', prompt: 'thoát thư mục' },
    { id: 'Hoa', prompt: 'chữ hoa không hợp lệ' }, { id: 'b', aspect: '2:7', prompt: 'aspect lạ' }, { id: 'c', prompt: '' }, { id: 'd', prompt: 'ok' },
  ]);
  const r = codex.readJobs(path.join(p, 'jobs.json'), 2);
  assert.deepEqual(r.jobs.map((j) => [j.id, j.aspect, j.prompt]), [['a_1', '16:9', 'hình A'], ['b', '1:1', 'aspect lạ']]);
  assert.ok(r.problems.some((x) => /"\.\.\/x"/.test(x)) && r.problems.some((x) => /"Hoa"/.test(x)) && r.problems.some((x) => /"c" thiếu prompt/.test(x)));
  assert.ok(r.problems.some((x) => /tối đa 2/.test(x)), 'báo vượt giới hạn');
  assert.deepEqual(codex.readJobs(path.join(p, 'khong-co.json')), { jobs: [], problems: [] }, 'không có file = không có việc');
  assert.match(codex.readJobs(path.join(project('{hỏng'), 'jobs.json')).problems[0], /không đọc được/);
  assert.match(codex.readJobs(path.join(project('{"a":1}'), 'jobs.json')).problems[0], /mảng JSON/);
});

test('codexPrompt: ép skill imagegen, một ảnh, tỉ lệ khung, luôn có đuôi "không chữ"', () => {
  const t = codex.codexPrompt({ id: 'x', aspect: '4:3', prompt: 'a calm lighthouse. flat vector' });
  assert.match(t, /skill imagegen/); assert.match(t, /MỘT ảnh/); assert.match(t, /4:3/); assert.match(t, /no text, no letters/);
  assert.equal((codex.codexPrompt({ id: 'x', aspect: '1:1', prompt: 'x, no text at all' }).match(/no text/g) ?? []).length, 1, 'đã có "no text" thì không thêm lần nữa');
});

test('generateImages: tạo ảnh thiếu vào assets/img, prompt qua stdin, sandbox chỉ-đọc, chạy lại không tạo lại', async () => {
  resetCalls();
  const p = project([{ id: 'hinh_a', aspect: '1:1', prompt: 'a lighthouse' }, { id: 'hinh_b', aspect: '4:3', prompt: 'a coin stack' }]);
  const logs = [];
  const r = await codex.generateImages(p, { max: 4, log: (t) => logs.push(t) });
  assert.deepEqual(r.made.sort(), ['hinh_a', 'hinh_b']); assert.deepEqual(r.failed, []);
  for (const id of ['hinh_a', 'hinh_b']) { const f = path.join(p, 'assets', 'img', `${id}.png`); assert.ok(fs.statSync(f).size > 50, id); assert.deepEqual([...fs.readFileSync(f).subarray(1, 4)], [0x50, 0x4e, 0x47], 'PNG thật'); }
  assert.ok(!fs.existsSync(path.join(p, '.codex-work')), 'dọn thư mục làm việc tạm');
  const c = calls();
  assert.equal(c.length, 2);
  for (const x of c) {
    for (const flag of ['exec', '--json', '--ephemeral', '--skip-git-repo-check']) assert.ok(x.argv.includes(flag), flag);
    assert.equal(x.argv[x.argv.indexOf('-s') + 1], 'read-only', 'sandbox chỉ-đọc');
    assert.equal(x.argv.at(-1), '-', 'prompt đi qua stdin, không nằm trong dòng lệnh');
    assert.ok(!x.argv.some((a) => /lighthouse|coin/.test(a)));
    assert.match(x.prompt, /imagegen/);
  }
  assert.ok(c.some((x) => /lighthouse/.test(x.prompt) && /1:1/.test(x.prompt)) && c.some((x) => /coin/.test(x.prompt) && /4:3/.test(x.prompt)));
  resetCalls();
  const again = await codex.generateImages(p, { max: 4 });
  assert.deepEqual(again.made, []); assert.equal(calls().length, 0, 'ảnh đã có thì không gọi Codex nữa');
});

test('generateImages: một ảnh lỗi thường thì các ảnh khác vẫn xong', async () => {
  const p = project([{ id: 'ok_1', prompt: 'fine one' }, { id: 'xau', prompt: 'MAKE-IT-FAIL' }, { id: 'ok_2', prompt: 'fine two' }]);
  process.env.FAKE_CODEX_FAIL_MATCH = 'MAKE-IT-FAIL';
  try { var r = await codex.generateImages(p, { max: 4, concurrency: 1 }); } finally { delete process.env.FAKE_CODEX_FAIL_MATCH; }
  assert.deepEqual(r.made.sort(), ['ok_1', 'ok_2']);
  assert.equal(r.failed.length, 1); assert.equal(r.failed[0].id, 'xau'); assert.match(r.failed[0].error, /image generation failed/);
  assert.ok(!fs.existsSync(path.join(p, 'assets', 'img', 'xau.png')));
});

test('generateImages: hết hạn mức thì dừng ngay, không thử các ảnh còn lại', async () => {
  resetCalls();
  const p = project([{ id: 'a', prompt: 'one' }, { id: 'b', prompt: 'two' }, { id: 'c', prompt: 'three' }]);
  process.env.FAKE_CODEX_FAIL = 'quota';
  try { var r = await codex.generateImages(p, { max: 4, concurrency: 1 }); } finally { delete process.env.FAKE_CODEX_FAIL; }
  assert.deepEqual(r.made, []); assert.deepEqual(r.failed.map((x) => x.id), ['a', 'b', 'c']);
  assert.equal(calls().length, 1, 'chỉ gọi một lần rồi dừng');
  assert.match(r.failed[0].error, /usage limit/); assert.match(r.failed[2].error, /hết hạn mức/);
});

test('generateImages: huỷ giữa chừng thì không chép ảnh, không báo lỗi giả', async () => {
  const p = project([{ id: 'a', prompt: 'one' }]);
  const ac = new AbortController(); ac.abort();
  const r = await codex.generateImages(p, { max: 4, signal: ac.signal });
  assert.deepEqual(r.made, []); assert.deepEqual(r.failed, []);
});

test('thiếu lệnh codex: runCodexImage trả lỗi rõ ràng, không ném', async () => {
  const keep = process.env.XSLIDE_CODEX_BIN, keepPath = process.env.PATH;
  process.env.XSLIDE_CODEX_BIN = ''; process.env.PATH = '';
  try { assert.equal(codex.codexBin(), null); const r = await codex.runCodexImage({ id: 'a', aspect: '1:1', prompt: 'x' }, { workDir: path.join(tmp, 'w') }); assert.equal(r.ok, false); assert.match(r.error, /codex/); }
  finally { process.env.XSLIDE_CODEX_BIN = keep; process.env.PATH = keepPath; }
});

test('missingRefs: chỉ id data-im/data-ph chưa có file', () => {
  const p = project();
  fs.mkdirSync(path.join(p, 'src'), { recursive: true }); fs.mkdirSync(path.join(p, 'assets', 'img'), { recursive: true });
  fs.writeFileSync(path.join(p, 'src', 'slides.html'), '<div data-im="co"></div><div class="ph" data-ph="thieu"></div><div data-im="co"></div><div data-im="webp_co"></div>');
  fs.writeFileSync(path.join(p, 'assets', 'img', 'co.png'), 'x'); fs.writeFileSync(path.join(p, 'assets', 'img', 'webp_co.webp'), 'x');
  assert.deepEqual(codex.missingRefs(p), ['thieu']);
  assert.deepEqual(codex.missingRefs(project()), [], 'chưa có slides.html thì không có gì thiếu');
});

test('prompt Claude: bật ảnh minh hoạ thì cho phép jobs.json và dặn cách làm; tắt thì vẫn cấm ảnh AI', () => {
  const spec = cleanSpec({});
  const on = authorPrompt(spec, { pagesTarget: null, hasLogo: false, illus: 3 }), off = authorPrompt(spec, { pagesTarget: null, hasLogo: false, illus: 0 });
  assert.match(on, /ẢNH MINH HOẠ/); assert.match(on, /TỐI ĐA 3/); assert.match(on, /jobs\.json/); assert.match(on, /KHÔNG tự tạo file ảnh/); assert.doesNotMatch(on, /Không tạo ảnh AI/);
  assert.doesNotMatch(off, /ẢNH MINH HOẠ/); assert.doesNotMatch(off, /jobs\.json/); assert.match(off, /Không tạo ảnh AI/);
  assert.match(fixPrompt(['x'], { illus: 2 }), /jobs\.json[^]*BỎ khối ảnh/); assert.doesNotMatch(fixPrompt(['x']), /jobs\.json/);
});

// ───── cả dây chuyền (cần skill thật để build; Claude và Codex đều là bản giả)
const full = { skip: !trySkillDir(), timeout: 240000 };
async function runWith(extra, env = {}) {
  const jobs = await import('../jobs.mjs'), { runJob } = await import('../pipeline.mjs');
  Object.assign(process.env, env);
  try {
    const spec = cleanSpec({ sources: { paste: '# Tài liệu thử\n\nNội dung ngắn để dựng slide thử nghiệm.' }, pages: { mode: 'count', count: 6 }, outputs: { html: true, pdf: false, pptx: false }, web: false, ...extra });
    const st = jobs.createJob(spec, { state: 'queued', source: 'test' });
    const done = await runJob(st.id);
    return { done, project: path.join(jobs.jobDir(st.id), 'project'), log: fs.readFileSync(path.join(jobs.jobDir(st.id), 'log.txt'), 'utf8') };
  } finally { for (const k of Object.keys(env)) delete process.env[k]; }
}

test('dây chuyền: bật ảnh minh hoạ → Claude khai báo, Codex vẽ, ảnh nằm trong bài (không cảnh báo)', full, async () => {
  resetCalls();
  const { done, project: p, log } = await runWith({ illustrations: { use: true, max: 4 } });
  assert.equal(done.state, 'done', done.error);
  assert.equal(calls().length, 2, 'Codex được gọi đúng 2 lần (2 ảnh Claude khai báo)');
  for (const id of ['hinh_a', 'hinh_b']) assert.ok(fs.existsSync(path.join(p, 'assets', 'img', `${id}.png`)), id);
  const html = fs.readFileSync(path.join(p, 'dist', fs.readdirSync(path.join(p, 'dist')).find((f) => f.endsWith('.html'))), 'utf8');
  assert.ok(/data:image\/(png|jpeg|webp)/.test(html), 'ảnh được nhúng vào file HTML');
  assert.deepEqual(done.warnings.filter((w) => /ảnh/i.test(w)), [], 'không có cảnh báo về ảnh');
  assert.match(log, /Codex tạo 2 ảnh/);
});

test('dây chuyền: Codex hết hạn mức → bài vẫn xong, Claude gỡ khung ảnh trống, có cảnh báo', full, async () => {
  resetCalls();
  const { done, project: p, log } = await runWith({ illustrations: { use: true, max: 4 } }, { FAKE_CODEX_FAIL: 'quota' });
  assert.equal(done.state, 'done', done.error);
  assert.ok(done.warnings.some((w) => /Không tạo được ảnh minh hoạ/.test(w) && /usage limit|hết hạn mức/.test(w)), done.warnings.join(' | '));
  assert.doesNotMatch(fs.readFileSync(path.join(p, 'src', 'slides.html'), 'utf8'), /data-im=/, 'khung ảnh bị gỡ ở vòng sửa');
  assert.match(log, /chưa có file trong assets\/img/);
  assert.deepEqual(done.warnings.filter((w) => /thiếu ảnh/.test(w)), [], 'không còn tham chiếu ảnh thiếu');
});

test('dây chuyền: tắt (mặc định) thì không gọi Codex và prompt không nhắc ảnh', full, async () => {
  resetCalls();
  const { done, project: p } = await runWith({});
  assert.equal(done.state, 'done', done.error);
  assert.equal(calls().length, 0);
  assert.ok(!fs.existsSync(path.join(p, 'jobs.json')));
});

test('dây chuyền: bật nhưng máy không có codex → cảnh báo, làm bài như thường, không ảnh AI', full, async () => {
  resetCalls();
  const keep = process.env.XSLIDE_CODEX_BIN, keepPath = process.env.PATH;
  process.env.XSLIDE_CODEX_BIN = ''; process.env.PATH = path.dirname(process.execPath);
  try {
    const { done } = await runWith({ illustrations: { use: true, max: 2 } });
    assert.equal(done.state, 'done', done.error);
    assert.ok(done.warnings.some((w) => /chưa có lệnh codex/.test(w)), done.warnings.join(' | '));
  } finally { process.env.XSLIDE_CODEX_BIN = keep; process.env.PATH = keepPath; }
  assert.equal(calls().length, 0);
});
