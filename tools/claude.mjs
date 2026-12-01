// Chạy Claude Code ngầm (`claude -p`) để soạn slide. Chép cách dựng từ Xưởng phim (tools/web/ai.mjs + server.mjs), rút gọn:
//  - quyền: acceptEdits + danh sách công cụ cho phép hẹp (Read/Write/Edit/Glob/Grep + đúng một lệnh Bash: `node check.mjs`);
//    WebSearch/WebFetch chỉ khi người dùng bật "tìm thêm thông tin trên web" (chế độ chỉ dùng tài liệu: bỏ hẳn khỏi danh sách)
//  - chạy trong thư mục dự án của việc; tài liệu gốc nằm trong đó (source/), không dán vào dòng lệnh
//  - bỏ các biến CLAUDE*/ANTHROPIC_BASE_URL của phiên Claude Code đang mở trang (nếu có) để `claude -p` dùng đăng nhập riêng của máy
import { spawn } from 'node:child_process';
import { which, killTree, cmdOf } from './platform.mjs';

export const claudeBin = () => process.env.XSLIDE_CLAUDE_BIN || which('claude');

export const claudeArgs = (prompt, { web = true, model = '', effort = '' } = {}) => ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits',
  '--allowedTools', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash(node check.mjs:*)', ...(web ? ['WebSearch', 'WebFetch'] : []),
  ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];

function cleanEnv() {
  const env = { ...process.env };
  if (env.CLAUDECODE || env.CLAUDE_CODE_ENTRYPOINT)
    for (const k of Object.keys(env)) if ((/^CLAUDE/.test(k) && k !== 'CLAUDE_CONFIG_DIR' && k !== 'CLAUDE_CODE_OAUTH_TOKEN') || k === 'ANTHROPIC_BASE_URL') delete env[k];
  return env;
}

const short = (s, n = 160) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
function toolLine(name, input = {}) {
  const f = input.file_path ?? input.path ?? input.pattern ?? '';
  const rel = String(f).replace(/\\/g, '/').split('/').slice(-3).join('/');
  if (name === 'Read') return `  ▸ Đọc ${rel}`;
  if (name === 'Write') return `  ▸ Viết ${rel}`;
  if (name === 'Edit') return `  ▸ Sửa ${rel}`;
  if (name === 'Bash') return `  ▸ Chạy ${short(input.command, 100)}`;
  if (name === 'WebSearch') return `  ▸ Tìm web: ${short(input.query, 100)}`;
  if (name === 'WebFetch') return `  ▸ Đọc web: ${short(input.url, 100)}`;
  return `  ▸ ${name} ${rel}`;
}

/**
 * Chạy một lượt Claude. log(text) nhận từng dòng tiến trình. onTool(name) báo mỗi lần Claude gọi công cụ (để tính tiến độ).
 * Trả { ok, result, error, costUsd, turns, ms }. Huỷ bằng signal (dừng cả cây tiến trình).
 */
export function runClaude(prompt, { cwd, web = true, model = '', effort = '', log = () => {}, onTool = () => {}, signal, timeoutMs = 45 * 60 * 1000 }) {
  const bin = claudeBin();
  if (!bin) return Promise.reject(new Error('Máy chưa có lệnh claude. Cài Claude Code (npm i -g @anthropic-ai/claude-code) rồi chạy "claude" và /login một lần.'));
  return new Promise((ok) => {
    const [cmd, args] = cmdOf(bin, claudeArgs(prompt, { web, model: model || process.env.XSLIDE_CLAUDE_MODEL || '', effort }));
    const t0 = Date.now();
    const ch = spawn(cmd, args, { cwd, env: cleanEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '', final = null, errText = '', done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); ok({ ms: Date.now() - t0, ...r }); };
    const onAbort = () => { killTree(ch.pid); finish({ ok: false, error: 'Đã huỷ.', cancelled: true }); };
    const timer = setTimeout(() => { killTree(ch.pid); finish({ ok: false, error: `Claude chạy quá ${Math.round(timeoutMs / 60000)} phút nên bị dừng.` }); }, timeoutMs);
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    ch.stdout.setEncoding('utf8');
    ch.stdout.on('data', (c) => {
      buf += c;
      const lines = buf.split('\n'); buf = lines.pop();
      for (const line of lines) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type === 'assistant') {
          for (const b of m.message?.content ?? []) {
            if (b.type === 'text' && b.text?.trim()) log(`Claude: ${short(b.text, 400)}`);
            else if (b.type === 'tool_use') { onTool(b.name); log(toolLine(b.name, b.input)); }
          }
        } else if (m.type === 'result') {
          final = m;
          // lệnh bị chặn vì ngoài danh sách cho phép (vd Bash khác `node check.mjs`) — ghi lại để biết Claude đã bị từ chối gì
          const den = Array.isArray(m.permission_denials) ? m.permission_denials : [];
          if (den.length) log(`! Bị chặn ${den.length} lệnh ngoài danh sách cho phép: ${den.slice(0, 4).map((d) => `${d.tool_name} ${short(d.tool_input?.command ?? d.tool_input?.file_path ?? '', 60)}`).join(' | ')}`);
        }
      }
    });
    ch.stderr.on('data', (c) => { errText += c; if (errText.length > 4000) errText = errText.slice(-4000); });
    ch.on('error', (e) => finish({ ok: false, error: e.message }));
    ch.on('close', (code) => {
      if (final && !final.is_error) return finish({ ok: true, result: final.result ?? '', costUsd: final.total_cost_usd ?? 0, turns: final.num_turns ?? 0 });
      const msg = final?.result || errText.trim().split('\n').slice(-2).join(' ') || `claude thoát với mã ${code}`;
      const login = /authenticat|oauth|log ?in|api key|credit|expired/i.test(msg);
      finish({ ok: false, error: login ? 'Lệnh claude trên máy này chưa đăng nhập hoặc phiên đăng nhập hết hạn. Mở Terminal, chạy "claude", gõ /login rồi bấm "Làm lại".' : short(msg, 400), login });
    });
  });
}
