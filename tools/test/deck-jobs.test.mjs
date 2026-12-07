// Kiểm tra CLI (parseArgs/specFromArgs/createFromSpec), kho việc (jobs) và đọc tài liệu (extract.py).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xslide-deck-'));
process.env.XSLIDE_DATA_DIR = path.join(tmp, 'data');
process.env.XSLIDE_CONFIG_DIR = path.join(tmp, 'conf');
const { parseArgs, specFromArgs, createFromSpec } = await import('../deck.mjs');
const jobs = await import('../jobs.mjs');
const { trySkillDir, skillPython } = await import('../skill.mjs');
const { cleanSpec } = await import('../options.mjs');

test('parseArgs: cờ bool, cờ lặp, vị trí', () => {
  const { pos, opt } = parseArgs(['abc', '--from', 'a.docx', '--from', 'b.pdf', '--upper', '--pages', '12', '--no-progress']);
  assert.deepEqual(pos, ['abc']); assert.deepEqual(opt.from, ['a.docx', 'b.pdf']);
  assert.equal(opt.upper, true); assert.equal(opt.pages, '12'); assert.equal(opt['no-progress'], true);
  assert.throws(() => parseArgs(['--title']), /Thiếu giá trị/);
});

test('specFromArgs: đủ các lựa chọn của form', () => {
  const { opt } = parseArgs(['--from', 'D:\\x\\a.docx', '--from', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view', '--text', 'nội dung', '--title', 'Tên',
    '--logo', 'D:\\l.png', '--logo-pos', 'bottom-left', '--pages', 'keep', '--theme', 'auto', '--accent', '#112233', '--font-head', 'inter', '--upper', '--no-progress', '--no-page-number', '--no-web', '--notes', 'ghi chú', '--no-pdf', '--drive', '--model', 'opus', '--effort', 'high']);
  const s = specFromArgs(opt);
  assert.deepEqual(s.sources.localPaths, ['D:\\x\\a.docx']); assert.equal(s.sources.links.length, 1); assert.equal(s.sources.paste, 'nội dung');
  assert.equal(s.title, 'Tên'); assert.equal(s.logo.file, 'l.png'); assert.equal(s.logo.pos, 'bottom-left');
  assert.deepEqual(s.pages, { mode: 'keep', count: 20 }); assert.equal(s.accent, '#112233'); assert.equal(s.fonts.head, 'inter');
  assert.equal(s.titleUpper, true); assert.equal(s.showProgress, false); assert.equal(s.showPageNumber, false); assert.equal(s.web, false);
  assert.deepEqual(s.outputs, { html: true, pdf: false, pptx: true }); assert.equal(s.driveUpload, true); assert.deepEqual(s.ai, { model: 'opus', effort: 'high' });
  assert.deepEqual(specFromArgs(parseArgs(['--pages', '30']).opt).pages, { mode: 'count', count: 30 });
  assert.deepEqual(specFromArgs(parseArgs([]).opt).illustrations, { use: false, max: 4 });
  assert.deepEqual(specFromArgs(parseArgs(['--ai-images']).opt).illustrations, { use: true, max: 4 });
  assert.deepEqual(specFromArgs(parseArgs(['--ai-images-max', '6']).opt).illustrations, { use: true, max: 6 });
});

test('createFromSpec: tạo việc nháp, chép logo, từ chối logo SVG', () => {
  const logo = path.join(tmp, 'logo.png'); fs.writeFileSync(logo, 'png');
  const st = createFromSpec({ sources: { paste: 'xin chào' }, logo: { pos: 'top-center' } }, { logoFile: logo });
  assert.match(st.id, jobs.ID_RE); assert.equal(st.state, 'draft'); assert.equal(st.source, 'cli');
  assert.ok(fs.existsSync(path.join(jobs.jobDir(st.id), 'input', 'logo', 'logo.png')));
  assert.equal(jobs.readSpec(st.id).logo.pos, 'top-center');
  const svg = path.join(tmp, 'logo.svg'); fs.writeFileSync(svg, '<svg/>');
  assert.throws(() => createFromSpec({}, { logoFile: svg }), /PNG, JPG hoặc WEBP/);
  assert.throws(() => createFromSpec({}, { logoFile: path.join(tmp, 'none.png') }), /Không thấy file logo/);
});

test('jobs: mã sai bị chặn (không ghép đường dẫn), tiến độ theo trọng số, nhật ký đọc theo byte', () => {
  for (const bad of ['../x', '20260101-000000-zz', '', 'a/b', '20260101-000000-abcd/../..']) assert.throws(() => jobs.jobDir(bad), /không hợp lệ/);
  assert.equal(jobs.progressOf(0, 0), 0);
  assert.equal(jobs.progressOf(jobs.STEPS.length, 0), 100);
  assert.ok(jobs.progressOf(2, 0.5) > jobs.progressOf(2, 0));
  const st = jobs.createJob(cleanSpec({}, { themeIds: [], fontKeys: [] }), { state: 'draft', source: 'web' });
  jobs.appendLog(st.id, 'dòng một'); jobs.appendLog(st.id, 'dòng hai\nxuống dòng');
  const a = jobs.readLog(st.id, 0); assert.match(a.text, /dòng một/); assert.match(a.text, /dòng hai\n\s+xuống dòng/);
  assert.equal(jobs.readLog(st.id, a.next).text, '');
  jobs.appendLog(st.id, 'ba'); assert.match(jobs.readLog(st.id, a.next).text, /ba/);
  assert.equal(jobs.readLog(st.id, 999999).text, '');
  jobs.deleteJob(st.id); assert.equal(jobs.exists(st.id), false);
});

test('jobs.recover: running đã chết → error; running còn sống giữ nguyên; queued được xếp lại', () => {
  const mk = (state, pid) => { const s = jobs.createJob(cleanSpec({}, { themeIds: [], fontKeys: [] }), { state }); jobs.updateStatus(s.id, { pid }); return s.id; };
  const dead = mk('running', 99999991), alive = mk('running', 4242), queued = mk('queued', null);
  const rq = jobs.recover((pid) => pid === 4242);
  assert.equal(jobs.readStatus(dead).state, 'error'); assert.match(jobs.readStatus(dead).error, /gián đoạn/);
  assert.equal(jobs.readStatus(alive).state, 'running');
  assert.ok(rq.includes(queued) && !rq.includes(dead));
});

test('jobs.prune giữ N việc đã kết thúc mới nhất, không đụng việc đang chạy/nháp', async () => {
  const mk = (state) => jobs.createJob(cleanSpec({}, { themeIds: [], fontKeys: [] }), { state }).id;
  const before = jobs.listJobs().length;
  const done = []; for (let i = 0; i < 4; i++) { done.push(mk('done')); await new Promise((r) => setTimeout(r, 1100)); }
  const run = mk('running'), draft = mk('draft');
  const finishedBefore = jobs.listJobs().filter((j) => ['done', 'error', 'cancelled'].includes(j.state)).length;
  jobs.prune(2);
  const left = jobs.listJobs();
  assert.equal(left.filter((j) => ['done', 'error', 'cancelled'].includes(j.state)).length, 2);
  assert.ok(left.some((j) => j.id === run) && left.some((j) => j.id === draft));
  assert.ok(left.length <= before + 8 && finishedBefore >= 4);
  assert.ok(jobs.exists(done[3]), 'việc mới nhất còn');
});

test('extract.py đọc md/txt/csv, trả index.json (cần skill)', { skip: !trySkillDir() }, () => {
  const inDir = path.join(tmp, 'in'); fs.mkdirSync(inDir);
  fs.writeFileSync(path.join(inDir, 'a.md'), '# Tiêu đề\nNội dung tiếng Việt có dấu.\n');
  fs.writeFileSync(path.join(inDir, 'b.csv'), 'cot1,cot2\n1,2\n');
  const out = path.join(tmp, 'out');
  const r = spawnSync(skillPython(), ['-X', 'utf8', '-I', path.join(import.meta.dirname, '..', 'extract.py'), '--out', out, inDir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const idx = JSON.parse(fs.readFileSync(path.join(out, 'index.json'), 'utf8'));
  assert.equal(idx.files.length, 2); assert.ok(idx.chars > 20); assert.equal(idx.pagesHint ?? null, null);
  assert.match(fs.readFileSync(path.join(out, 'source.md'), 'utf8'), /tiếng Việt có dấu/);
});
