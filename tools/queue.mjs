// Hàng đợi chạy việc: mỗi lúc MỘT việc (Claude + Chrome xuất file khá nặng, chạy song song dễ tranh tài nguyên).
// Việc thật nằm ở CLI: ở đây chỉ spawn `node tools/deck.mjs run <mã>` rồi canh tiến trình con.
// Trạng thái nằm trong data/jobs/<id>/status.json (state = queued → running → done|error|cancelled), nên khởi động lại máy chủ
// không mất danh sách: recover() đọc lại các việc `queued`.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, killTree } from './platform.mjs';
import * as jobs from './jobs.mjs';

const DECK = path.join(ROOT, 'tools', 'deck.mjs');
export const isAlive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export function createRunner() {
  const waiting = [];     // mã việc đang chờ, theo thứ tự
  let child = null, running = null;

  // việc đang chạy ở tiến trình khác (vd máy chủ cũ chưa tắt) cũng tính là bận
  const busyElsewhere = () => jobs.listJobs().some((j) => j.state === 'running' && j.id !== running && isAlive(j.pid));

  function pump() {
    if (child || !waiting.length || busyElsewhere()) return;
    const id = waiting.shift();
    if (!jobs.exists(id) || jobs.readStatus(id).state !== 'queued') return pump();
    running = id;
    const c = spawn(process.execPath, [DECK, 'run', id], { cwd: ROOT, stdio: 'ignore', windowsHide: true, env: { ...process.env, XSLIDE_CHILD: '1' } });
    child = c;
    jobs.updateStatus(id, { state: 'running', pid: c.pid, startedAt: Date.now() });
    const end = (why) => {
      if (child !== c) return;
      child = null; running = null;
      try {
        const st = jobs.exists(id) ? jobs.readStatus(id) : null;
        if (st && ['running', 'queued'].includes(st.state)) {
          jobs.updateStatus(id, { state: 'error', error: why, pid: null, finishedAt: Date.now() });
          jobs.appendLog(id, `✗ ${why}`);
        }
      } catch { /* thư mục việc đã bị xoá */ }
      pump();
    };
    c.on('error', (e) => end(`Không chạy được tiến trình xử lý: ${e.message}`));
    c.on('close', (code) => end(`Tiến trình xử lý dừng đột ngột (mã ${code}). Xem nhật ký.`));
  }

  return {
    pump,
    get runningId() { return running; },
    /** Xếp việc vào hàng (đổi trạng thái → queued). */
    add(id) {
      jobs.updateStatus(id, { state: 'queued', error: '', progress: 0, step: '', stepIndex: -1, stepLabel: 'Đang chờ đến lượt', queuedAt: Date.now(), finishedAt: null, outputs: {}, drive: null, warnings: [] });
      if (!waiting.includes(id)) waiting.push(id);
      jobs.appendLog(id, waiting.length > 1 || child ? `Xếp hàng (đứng thứ ${waiting.length + (child ? 1 : 0)}).` : 'Xếp hàng.');
      pump();
    },
    /** Nạp lại các việc `queued` sau khi khởi động. */
    restore(ids) { for (const id of ids) if (!waiting.includes(id)) waiting.push(id); pump(); },
    position: (id) => (running === id ? 0 : waiting.indexOf(id) + 1),
    /** Huỷ: đang chạy → dừng cả cây tiến trình; đang chờ → rút khỏi hàng. */
    cancel(id) {
      const i = waiting.indexOf(id);
      if (i >= 0) waiting.splice(i, 1);
      const st = jobs.readStatus(id);
      if (!st || !['queued', 'running'].includes(st.state)) return false;
      if (running === id && child) killTree(child.pid);
      else if (st.pid && isAlive(st.pid)) killTree(st.pid);
      jobs.updateStatus(id, { state: 'cancelled', pid: null, finishedAt: Date.now(), stepLabel: 'Đã huỷ' });
      jobs.appendLog(id, '✗ Đã huỷ.');
      return true;
    },
    remove(id) { const i = waiting.indexOf(id); if (i >= 0) waiting.splice(i, 1); },
    stopAll() { if (child) killTree(child.pid); },
  };
}
