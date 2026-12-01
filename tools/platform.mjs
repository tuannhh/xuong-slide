// Tiện ích chạy đa nền tảng (Windows · macOS · Linux) dùng chung cho tools/. Chép từ Xưởng phim (bẫy 27 của nó), rút gọn.
//  - isMain(import.meta.url): thay cho so sánh `file://` + argv[1] (sai trên Windows: file:///C:/…)
//  - which(bin): tìm lệnh trong PATH (Windows: .exe/.cmd, tự lần theo shim npm tới .exe/.js thật)
//  - spawnBin / spawnBinSync: chạy lệnh đã `which` (script .js → node, .cmd → cmd.exe) không cần shell
//  - killTree(pid): dừng cả cây tiến trình con
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const IS_WIN = process.platform === 'win32';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

process.env.PYTHONUTF8 ??= '1';
process.env.PYTHONIOENCODING ??= 'utf-8';

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const norm = (p) => (IS_WIN ? p.toLowerCase() : p);
export const isMain = (metaUrl) => !!process.argv[1] && norm(real(fileURLToPath(metaUrl))) === norm(real(process.argv[1]));

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const SCRIPT = /\.(c|m)?js$/i;
const SHELL = /\.(cmd|bat)$/i;

function resolveShim(p) {
  if (!SHELL.test(p)) return p;
  let txt = '';
  try { txt = fs.readFileSync(p, 'utf8'); } catch { return p; }
  const hits = [...txt.matchAll(/"%~?dp0%?\\([^"]+?\.(?:exe|c?js|mjs))"/gi)];
  if (!hits.length) return p;
  const target = path.join(path.dirname(p), hits[hits.length - 1][1]);
  return isFile(target) ? target : p;
}

export function which(bin) {
  if (!bin) return null;
  if (path.isAbsolute(bin)) return isFile(bin) ? resolveShim(bin) : null;
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter).filter(Boolean);
  const exts = IS_WIN ? ['.exe', '.cmd', '.bat', '.com'] : [''];
  for (const d of dirs) for (const e of exts) { const p = path.join(d, bin + e); if (isFile(p)) return IS_WIN ? resolveShim(p) : p; }
  return null;
}

export function cmdOf(bin, args = []) {
  if (SCRIPT.test(bin)) return [process.execPath, [bin, ...args]];
  if (IS_WIN && SHELL.test(bin)) return [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', bin, ...args]];
  return [bin, args];
}
export const spawnBin = (bin, args = [], opts = {}) => { const [c, a] = cmdOf(bin, args); return spawn(c, a, { windowsHide: true, ...opts }); };
export const spawnBinSync = (bin, args = [], opts = {}) => { const [c, a] = cmdOf(bin, args); return spawnSync(c, a, { windowsHide: true, ...opts }); };

/** Dừng tiến trình và mọi tiến trình con của nó. */
export function killTree(pid) {
  if (!pid) return;
  if (IS_WIN) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
  else { try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* đã thoát */ } } }
}

/** bash (Git Bash trên Windows) — skill chạy export_*.sh / new_deck.sh bằng bash. */
export function findBash() {
  if (!IS_WIN) return which('bash') ?? '/bin/bash';
  const cands = [process.env.XSLIDE_BASH, 'C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe', path.join(process.env.LOCALAPPDATA ?? '', 'Programs/Git/bin/bash.exe')];
  return cands.find((c) => c && isFile(c)) ?? null;
}
