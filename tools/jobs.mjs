// Kho "việc" (job) trên đĩa: data/jobs/<id>/{spec.json, status.json, log.txt, input/, work/, project/}.
// Server, CLI, bot Telegram đều đọc/ghi qua file này nên tiến trình nào cũng thấy cùng một trạng thái.
// Ghi status.json nguyên tử (.tmp → đổi tên) vì server đọc trong khi CLI con đang ghi.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { JOBS_DIR, readJsonFile, writeJsonAtomic } from './config.mjs';

export const ID_RE = /^\d{8}-\d{6}-[a-z0-9]{4}$/;
export const STEPS = [
  { id: 'prepare', label: 'Chuẩn bị tài liệu', weight: 8 },
  { id: 'scaffold', label: 'Dựng khung bài trình chiếu', weight: 4 },
  { id: 'author', label: 'Claude soạn slide', weight: 48 },
  { id: 'check', label: 'Kiểm tra bố cục, số trang', weight: 14 },
  { id: 'export', label: 'Xuất HTML, PDF, PPTX', weight: 22 },
  { id: 'drive', label: 'Lưu lên Google Drive', weight: 4 },
];
export const STATES = ['draft', 'queued', 'running', 'done', 'error', 'cancelled'];

export const jobDir = (id) => {
  if (!ID_RE.test(String(id))) throw Object.assign(new Error('Mã việc không hợp lệ.'), { code: 400 });
  return path.join(JOBS_DIR, id);
};
const pad = (n, w = 2) => String(n).padStart(w, '0');
export function newId(now = new Date()) {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${d}-${crypto.randomBytes(3).toString('hex').slice(0, 4)}`;
}

export function createJob(spec, { state = 'draft', source = 'web' } = {}) {
  const id = newId();
  const dir = jobDir(id);
  fs.mkdirSync(path.join(dir, 'input', 'uploads'), { recursive: true });
  writeJsonAtomic(path.join(dir, 'spec.json'), spec);
  const st = { id, state, source, title: spec.title || '', createdAt: Date.now(), step: '', stepIndex: -1, progress: 0, error: '', warnings: [], outputs: {}, drive: null, pid: null };
  writeJsonAtomic(path.join(dir, 'status.json'), st);
  return st;
}
export const exists = (id) => ID_RE.test(String(id)) && fs.existsSync(path.join(JOBS_DIR, id, 'status.json'));
export const readSpec = (id) => readJsonFile(path.join(jobDir(id), 'spec.json'), null);
export const writeSpec = (id, spec) => writeJsonAtomic(path.join(jobDir(id), 'spec.json'), spec);
export const readStatus = (id) => readJsonFile(path.join(jobDir(id), 'status.json'), null);
export function updateStatus(id, patch) {
  const cur = readStatus(id) ?? { id };
  const next = { ...cur, ...patch };
  writeJsonAtomic(path.join(jobDir(id), 'status.json'), next);
  return next;
}

/** Phần trăm tiến độ theo bước (trọng số STEPS) + phần đã xong trong bước hiện tại (0..1). */
export function progressOf(stepIndex, within = 0) {
  const total = STEPS.reduce((a, s) => a + s.weight, 0);
  let done = 0;
  STEPS.forEach((s, i) => { if (i < stepIndex) done += s.weight; else if (i === stepIndex) done += s.weight * Math.max(0, Math.min(1, within)); });
  return Math.round((100 * done) / total);
}

export const logFile = (id) => path.join(jobDir(id), 'log.txt');
export function appendLog(id, text) {
  const line = `${new Date().toLocaleTimeString('vi-VN')}  ${String(text).replace(/\r?\n/g, '\n          ')}\n`;
  try { fs.appendFileSync(logFile(id), line); } catch { /* thư mục việc đã bị xoá */ }
}
/** Đọc nhật ký từ byte `from`; trả { text, next } để trang hỏi tiếp từ `next`. */
export function readLog(id, from = 0) {
  const f = logFile(id);
  if (!fs.existsSync(f)) return { text: '', next: 0 };
  const size = fs.statSync(f).size;
  const start = Math.max(0, Math.min(from, size));
  const len = Math.min(size - start, 200 * 1024);
  const fd = fs.openSync(f, 'r');
  try {
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    return { text: buf.toString('utf8'), next: start + len };
  } finally { fs.closeSync(fd); }
}

export function listJobs() {
  if (!fs.existsSync(JOBS_DIR)) return [];
  return fs.readdirSync(JOBS_DIR).filter((d) => ID_RE.test(d)).sort().reverse().map((d) => readStatus(d)).filter(Boolean);
}

export function deleteJob(id) {
  const dir = jobDir(id);
  if (path.dirname(dir) !== JOBS_DIR) throw new Error('đường dẫn sai');
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Giữ `keep` việc mới nhất đã kết thúc; xoá thư mục làm việc của việc cũ hơn (file kết quả trong thư mục output vẫn còn). */
export function prune(keep) {
  const finished = listJobs().filter((j) => ['done', 'error', 'cancelled'].includes(j.state));
  for (const j of finished.slice(keep)) { try { deleteJob(j.id); } catch { /* bỏ qua */ } }
}

/** Việc đang chạy mà tiến trình đã chết (máy tắt, bị kill) → báo lỗi gián đoạn. Trả danh sách việc `queued` để chạy lại. */
export function recover(isAlive) {
  const requeue = [];
  for (const j of listJobs()) {
    if (j.state === 'running' && !(j.pid && isAlive(j.pid))) {
      updateStatus(j.id, { state: 'error', error: 'Bị gián đoạn (máy tắt hoặc tiến trình bị dừng). Bấm "Làm lại" để chạy lại.', pid: null });
      appendLog(j.id, '✗ Bị gián đoạn.');
    } else if (j.state === 'queued') requeue.push(j.id);
  }
  return requeue;
}
