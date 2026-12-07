// Kiểm tra máy đã đủ công cụ để dựng slide chưa: node ≥ 22, skill misa-html-deck + Python của skill, Chrome/Edge, bash, claude.
//   node tools/doctor.mjs        (cũng là nút "Kiểm tra máy" trên trang Thiết lập; thêm --json để máy đọc)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findBash, isMain, which } from './platform.mjs';
import { claudeBin } from './claude.mjs';
import { codexBin } from './codex.mjs';
import { trySkillDir, skillPython } from './skill.mjs';

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

export function chromePath() {
  const c = process.env.CHROME ? [process.env.CHROME] : process.platform === 'win32'
    ? [path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'), path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'), path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'), path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe')]
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return c.find(exists) ?? null;
}

export function checks() {
  const out = [];
  const add = (id, label, ok, detail, fix = '', optional = false) => out.push({ id, label, ok: !!ok, detail: String(detail ?? ''), fix, ...(optional ? { optional: true } : {}) });
  const major = +process.versions.node.split('.')[0];
  add('node', 'Node.js ≥ 22', major >= 22, `v${process.versions.node}`, 'Cài Node 22 trở lên (cần cho chụp trang bằng Chrome).');
  const sk = trySkillDir();
  add('skill', 'Skill misa-html-deck', sk, sk ?? 'chưa thấy', 'Cài skill vào ~/.claude/skills/misa-html-deck (github.com/tuannhh/html-presentation-skill-claude) hoặc đặt XSLIDE_SKILL.');
  let py = null, pyErr = '';
  try { py = skillPython(); } catch (e) { pyErr = e.message; }
  let libs = '';
  if (py) {
    const r = spawnSync(py, ['-X', 'utf8', '-I', '-c', 'import importlib.util as u;print(",".join(m for m in ("pymupdf","pptx","PIL") if not u.find_spec(m)))'], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
    libs = r.stdout.trim();
  }
  add('python', 'Python của skill (đọc PDF/PPTX, build)', py && !libs, py ? (libs ? `thiếu thư viện: ${libs}` : py) : pyErr, 'Chạy scripts/setup.sh trong thư mục skill một lần.');
  const chrome = chromePath();
  add('chrome', 'Chrome hoặc Edge (chụp trang cho PDF/PPTX)', chrome, chrome ?? 'chưa thấy', 'Cài Google Chrome hoặc đặt biến CHROME trỏ tới chrome.exe.');
  const bash = findBash();
  add('bash', 'bash (Git for Windows) cho export_pdf.sh / export_pptx.sh', bash, bash ?? 'chưa thấy', 'Cài Git for Windows hoặc đặt XSLIDE_BASH.');
  const cl = claudeBin();
  add('claude', 'Claude Code (lệnh claude)', cl, cl ?? 'chưa thấy', 'npm i -g @anthropic-ai/claude-code, rồi chạy "claude" và gõ /login một lần.');
  add('node-path', 'node có trong PATH (script xuất file gọi "node")', which('node'), which('node') ?? 'không có trong PATH', 'Thêm thư mục chứa node vào PATH của người dùng.');
  const cx = codexBin();
  add('codex', 'Codex CLI (tuỳ chọn — vẽ ảnh minh hoạ bằng hạn mức ảnh của Codex)', cx, cx ?? 'chưa thấy (không bắt buộc)', 'npm i -g @openai/codex rồi chạy "codex login" một lần. Không có Codex thì bài vẫn làm bình thường, chỉ không có ảnh AI.', true);
  return out;
}

if (isMain(import.meta.url)) {
  const c = checks();
  if (process.argv.includes('--json')) console.log(JSON.stringify(c, null, 1));
  else { for (const x of c) console.log(`${x.ok ? '✓' : x.optional ? '–' : '✗'} ${x.label}: ${x.detail}${x.ok ? '' : `\n    → ${x.fix}`}`); }
  process.exit(c.every((x) => x.ok || x.optional) ? 0 : 1);
}
