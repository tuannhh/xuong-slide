// "codex" giả để kiểm thử bước tạo ảnh minh hoạ mà không tốn hạn mức thật. Giống `codex exec --json … -` : đọc prompt từ stdin, in sự kiện JSON
// (thread.started → agent_message → turn.completed) và ghi một PNG hợp lệ vào $CODEX_HOME/generated_images/<thread_id>/.
//   FAKE_CODEX_FAIL=quota        mọi lần: báo hết hạn mức (turn.failed, thoát mã 1)
//   FAKE_CODEX_FAIL_MATCH=<chuỗi> chỉ lần nào prompt có chuỗi này thì lỗi thường (không ảnh)
//   FAKE_CODEX_LOG=<file>         ghi thêm một dòng JSON mỗi lần chạy (đối số + prompt) để test kiểm tra
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const argv = process.argv.slice(2);
let prompt = '';
try { prompt = fs.readFileSync(0, 'utf8'); } catch { /* không có stdin */ }
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, `${JSON.stringify({ argv, prompt })}\n`);

const thread = crypto.randomUUID();
out({ type: 'thread.started', thread_id: thread });
out({ type: 'turn.started' });
if (process.env.FAKE_CODEX_FAIL === 'quota') {
  out({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again later." } });
  process.exit(1);
}
if (process.env.FAKE_CODEX_FAIL_MATCH && prompt.includes(process.env.FAKE_CODEX_FAIL_MATCH)) {
  out({ type: 'turn.failed', error: { message: 'image generation failed (giả lập)' } });
  process.exit(1);
}
const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const dir = path.join(home, 'generated_images', thread);
fs.mkdirSync(dir, { recursive: true });
// PNG 8×8 màu xanh
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGNQaHiAFTEMLQkAUvNgAXmMo0oAAAAASUVORK5CYII=';
fs.writeFileSync(path.join(dir, `exec-${crypto.randomUUID()}.png`), Buffer.from(PNG, 'base64'));
out({ type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: 'xong' } });
out({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
