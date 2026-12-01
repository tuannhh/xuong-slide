// Làm việc với skill `misa-html-deck`: tìm skill trên máy, liệt kê theme/font, dựng khung dự án (thay cho new_deck.sh để không
// phụ thuộc bash), sao tài liệu tham chiếu của skill vào dự án để Claude đọc mà không cần quyền ghi vào thư mục skill.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const home = os.homedir();

export function skillDir() {
  const cands = [process.env.XSLIDE_SKILL,
    path.join(home, '.claude/skills/misa-html-deck'), path.join(home, '.codex/skills/misa-html-deck'),
    path.join(home, '.agents/skills/misa-html-deck'), path.join(home, '.copilot/skills/misa-html-deck')];
  const dir = cands.find((c) => c && isFile(path.join(c, 'template/build.py')));
  if (!dir) throw new Error('Không thấy skill misa-html-deck. Cài skill (github.com/tuannhh/html-presentation-skill-claude) vào ~/.claude/skills/misa-html-deck hoặc đặt biến XSLIDE_SKILL.');
  return dir;
}
export const trySkillDir = () => { try { return skillDir(); } catch { return null; } };

/** python của skill (venv: có sẵn pymupdf, python-pptx, pillow) dùng cho build.py và extract.py. */
export function skillPython() {
  const dir = skillDir();
  const venv = [path.join(dir, '.venv/Scripts/python.exe'), path.join(dir, '.venv/bin/python')].find(isFile);
  if (venv) return venv;
  throw new Error(`Skill chưa có môi trường Python (${path.join(dir, '.venv')}). Chạy scripts/setup.sh của skill một lần.`);
}

const readThemes = () => JSON.parse(fs.readFileSync(path.join(skillDir(), 'template/themes/themes.json'), 'utf8'));
export function themes() {
  return Object.entries(readThemes()).filter(([k]) => !k.startsWith('_'))
    .map(([id, t]) => ({ id, label: t.label ?? id, palette: t.palette ?? [], dark: !!t.dark, fonts: t.fonts ?? {}, bg: t.bg ?? '' }));
}
export function fonts() {
  const j = JSON.parse(fs.readFileSync(path.join(skillDir(), 'fonts/fonts.json'), 'utf8'));
  return Object.entries(j).filter(([k]) => !k.startsWith('_')).map(([key, f]) => ({ key, family: f.family }));
}

/** Dựng khung dự án từ template của skill (giống scripts/new_deck.sh, viết bằng Node). */
export function scaffold(dir, theme) {
  const sk = skillDir();
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`Thư mục ${dir} đã có nội dung`);
  if (!isFile(path.join(sk, 'template/themes', `${theme}.css`))) throw new Error(`Skill không có theme "${theme}"`);
  fs.mkdirSync(dir, { recursive: true });
  fs.cpSync(path.join(sk, 'template'), dir, { recursive: true });
  for (const x of ['themes', 'dist', 'assets/fonts']) fs.rmSync(path.join(dir, x), { recursive: true, force: true });
  const f = path.join(dir, 'deck.json');
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  c.theme = theme;
  fs.writeFileSync(f, JSON.stringify(c, null, 1));
}

/** Chép SKILL.md + reference/ của skill vào <dir>/skill-ref/: Claude chỉ cần đọc, không cần quyền vào thư mục skill. */
export function copyReference(dir) {
  const sk = skillDir(), out = path.join(dir, 'skill-ref');
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(path.join(sk, 'SKILL.md'), path.join(out, 'SKILL.md'));
  if (isDir(path.join(sk, 'reference'))) fs.cpSync(path.join(sk, 'reference'), path.join(out, 'reference'), { recursive: true });
}

export const scriptPath = (name) => path.join(skillDir(), 'scripts', name);
