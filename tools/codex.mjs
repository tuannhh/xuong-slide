// Tạo ảnh minh hoạ bằng Codex CLI của người dùng (tuỳ chọn): dùng skill imagegen + hạn mức ảnh của tài khoản Codex trên máy,
// không cần khoá API. Mỗi ảnh một lần chạy `codex exec` riêng (prompt qua stdin), sandbox chỉ-đọc, thư mục làm việc là một thư mục rỗng
// ngoài dự án; ảnh do Codex lưu ở ~/.codex/generated_images/<thread_id>/ nên ta đọc thread_id từ sự kiện JSON rồi chép ảnh về assets/img.
//  - mô hình/mức suy nghĩ lấy theo ~/.codex/config.toml của máy (không ép); đặt XSLIDE_CODEX_MODEL để ghi đè
//  - lỗi (hết hạn mức, chưa đăng nhập, quá giờ…) không làm hỏng việc: trả về danh sách lỗi, pipeline ghi cảnh báo và nhờ Claude bỏ ảnh đó
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { which, killTree, cmdOf } from './platform.mjs';

export const codexBin = () => process.env.XSLIDE_CODEX_BIN || which('codex');
export const codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

export const ASPECTS = ['1:1', '4:3', '3:4', '16:9', '9:16'];
export const ILLUS_MAX_DEFAULT = 4;
const ID_RE = /^[a-z0-9][a-z0-9_]{0,39}$/;
const IMG_RE = /\.(png|jpe?g|webp)$/i;
const NO_TEXT = 'absolutely no text, no letters, no numbers, no logos, no watermark';
const QUOTA_RE = /usage limit|quota|rate.?limit|too many requests|credits?|hết hạn mức/i;
const AUTH_RE = /not logged in|log ?in|unauthori[sz]ed|auth|expired|401/i;

/** Đọc và làm sạch jobs.json do Claude viết: [{id, aspect, prompt}], id hợp lệ + duy nhất, tối đa max mục. Trả { jobs, problems }. */
export function readJobs(file, max = ILLUS_MAX_DEFAULT) {
  const problems = [];
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fs.existsSync(file) ? { jobs: [], problems: ['jobs.json không đọc được (phải là mảng JSON [{"id","aspect","prompt"}]).'] } : { jobs: [], problems: [] }; }
  if (!Array.isArray(raw)) return { jobs: [], problems: ['jobs.json phải là mảng JSON [{"id","aspect","prompt"}].'] };
  const seen = new Set(), out = [];
  for (const j of raw) {
    const id = String(j?.id ?? '').trim();
    const prompt = String(j?.prompt ?? '').replace(/\u0000/g, '').trim().slice(0, 1500);
    if (!ID_RE.test(id)) { problems.push(`jobs.json: id ảnh "${id}" không hợp lệ (chỉ a-z, 0-9, _; tối đa 40 ký tự).`); continue; }
    if (!prompt) { problems.push(`jobs.json: ảnh "${id}" thiếu prompt.`); continue; }
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, aspect: ASPECTS.includes(j?.aspect) ? j.aspect : '1:1', prompt });
  }
  if (out.length > max) problems.push(`jobs.json có ${out.length} ảnh nhưng chỉ được tối đa ${max}: bỏ bớt ${out.length - max} ảnh (giữ ảnh quan trọng nhất).`);
  return { jobs: out.slice(0, max), problems };
}

/** Ảnh đã có trong assets/img cho id này (png/jpg/webp)? */
export const imageFor = (imgDir, id) => ['png', 'jpg', 'jpeg', 'webp'].map((e) => path.join(imgDir, `${id}.${e}`)).find((p) => fs.existsSync(p)) ?? null;

/** Prompt gửi Codex: ép dùng skill imagegen, đúng một ảnh, không đụng file, không chữ trong ảnh. */
export function codexPrompt(job) {
  const p = job.prompt.includes('no text') ? job.prompt : `${job.prompt.replace(/[.\s]+$/, '')}. ${NO_TEXT}`;
  return `Dùng skill imagegen (công cụ tạo ảnh có sẵn) để tạo đúng MỘT ảnh, tỉ lệ khung hình ${job.aspect}. Không tạo thêm ảnh nào khác, không sửa hay ghi file nào, không cần giải thích; xong chỉ trả lời "xong".\n\nMô tả ảnh (giữ nguyên tiếng Anh):\n${p}`;
}

const newestImage = (dir) => {
  try {
    return fs.readdirSync(dir).filter((f) => IMG_RE.test(f)).map((f) => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t)[0]?.f ?? null;
  } catch { return null; }
};

/** Một lần `codex exec`: trả { ok, file, error, quota }. file = ảnh Codex đã lưu (chưa chép). */
export function runCodexImage(job, { workDir, signal, timeoutMs = 8 * 60 * 1000, log = () => {} }) {
  const bin = codexBin();
  if (!bin) return Promise.resolve({ ok: false, error: 'Máy chưa có lệnh codex.' });
  fs.mkdirSync(workDir, { recursive: true });
  return new Promise((ok) => {
    const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-C', workDir, ...(process.env.XSLIDE_CODEX_MODEL ? ['-m', process.env.XSLIDE_CODEX_MODEL] : []), '-'];
    const [cmd, a] = cmdOf(bin, args);
    const ch = spawn(cmd, a, { cwd: workDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const t0 = Date.now();
    let buf = '', thread = '', last = '', errText = '', failed = '', done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); ok(r); };
    const onAbort = () => { killTree(ch.pid); finish({ ok: false, error: 'Đã huỷ.', cancelled: true }); };
    const timer = setTimeout(() => { killTree(ch.pid); finish({ ok: false, error: `Codex tạo ảnh quá ${Math.round(timeoutMs / 60000)} phút nên bị dừng.` }); }, timeoutMs);
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    ch.stdin.on('error', () => { /* tiến trình đã thoát */ });
    ch.stdin.end(codexPrompt(job));
    ch.stdout.setEncoding('utf8');
    ch.stdout.on('data', (c) => {
      buf += c;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type === 'thread.started' && m.thread_id) thread = String(m.thread_id);
        else if (m.type === 'item.completed' && m.item?.type === 'agent_message') last = String(m.item.text ?? '');
        else if (m.type === 'turn.failed' || m.type === 'error') failed = String(m.error?.message ?? m.message ?? JSON.stringify(m)).slice(0, 400);
      }
    });
    ch.stderr.on('data', (c) => { errText = (errText + c).slice(-3000); });
    ch.on('error', (e) => finish({ ok: false, error: e.message }));
    ch.on('close', (code) => {
      // thread_id chỉ chứa [0-9a-f-]; kiểm lại trước khi ghép đường dẫn
      const dir = /^[0-9a-zA-Z-]{8,64}$/.test(thread) ? path.join(codexHome(), 'generated_images', thread) : '';
      const file = dir ? newestImage(dir) : null;
      if (file && fs.statSync(file).mtimeMs >= t0 - 2000) return finish({ ok: true, file, ms: Date.now() - t0 });
      const msg = failed || errText.trim().split('\n').filter((l) => !/Reading additional input/i.test(l)).slice(-2).join(' ') || last || `codex thoát với mã ${code}, không thấy ảnh`;
      finish({ ok: false, error: msg.replace(/\s+/g, ' ').slice(0, 300), quota: QUOTA_RE.test(msg), login: AUTH_RE.test(msg) && !QUOTA_RE.test(msg) });
    });
  });
}

/**
 * Tạo các ảnh còn thiếu trong jobs.json vào <project>/assets/img/<id>.<đuôi>. Chạy tối đa `concurrency` ảnh cùng lúc;
 * hết hạn mức hoặc chưa đăng nhập thì dừng, không thử tiếp. Trả { made: [id], failed: [{id, error}], problems }.
 */
export async function generateImages(project, { max = ILLUS_MAX_DEFAULT, signal, log = () => {}, concurrency = 2, timeoutMs } = {}) {
  const { jobs, problems } = readJobs(path.join(project, 'jobs.json'), max);
  const imgDir = path.join(project, 'assets', 'img');
  fs.mkdirSync(imgDir, { recursive: true });
  const todo = jobs.filter((j) => !imageFor(imgDir, j.id));
  const made = [], failed = [];
  if (!todo.length) return { made, failed, problems, total: jobs.length };
  log(`Codex tạo ${todo.length} ảnh minh hoạ (mỗi ảnh khoảng 1 phút)…`);
  let next = 0, stop = '';
  const worker = async (w) => {
    while (!stop && !signal?.aborted) {
      const j = todo[next++];
      if (!j) return;
      log(`  ▸ Codex vẽ "${j.id}" (${j.aspect})…`);
      const r = await runCodexImage(j, { workDir: path.join(project, '.codex-work', String(w)), signal, timeoutMs, log });
      if (r.cancelled) return;
      if (r.ok) {
        const ext = path.extname(r.file).toLowerCase() === '.jpeg' ? '.jpg' : path.extname(r.file).toLowerCase();
        fs.copyFileSync(r.file, path.join(imgDir, `${j.id}${ext}`));
        made.push(j.id); log(`  ✓ "${j.id}" xong (${Math.round(r.ms / 1000)} giây)`);
      } else {
        failed.push({ id: j.id, error: r.error }); log(`  ! "${j.id}" không tạo được: ${r.error}`);
        if (r.quota) stop = 'Codex báo hết hạn mức tạo ảnh nên dừng các ảnh còn lại.';
        else if (r.login) stop = 'Codex chưa đăng nhập hoặc phiên hết hạn (mở Terminal chạy "codex login") nên dừng các ảnh còn lại.';
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, todo.length)) }, (_, w) => worker(w)));
  if (stop) { log(`! ${stop}`); for (const j of todo.slice(next)) failed.push({ id: j.id, error: stop }); }
  fs.rmSync(path.join(project, '.codex-work'), { recursive: true, force: true });
  return { made, failed, problems, total: jobs.length };
}

/** id ảnh mà slides.html tham chiếu (data-im / data-ph) nhưng chưa có file trong assets/img. */
export function missingRefs(project) {
  const f = path.join(project, 'src', 'slides.html');
  if (!fs.existsSync(f)) return [];
  const html = fs.readFileSync(f, 'utf8'), imgDir = path.join(project, 'assets', 'img');
  const ids = new Set([...html.matchAll(/\bdata-(?:im|ph)="([^"]+)"/g)].map((m) => m[1]));
  return [...ids].filter((id) => !imageFor(imgDir, id));
}
