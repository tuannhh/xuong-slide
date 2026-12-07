// Thiết lập một việc ("spec") — form web, bot Telegram và CLI đều đi qua cleanSpec(): không tin dữ liệu từ bên ngoài,
// chỉ nhận giá trị hợp lệ, cắt độ dài, màu phải #RRGGBB, theme/font phải có trong skill.
import os from 'node:os';
import path from 'node:path';
import { fonts as skillFonts, themes as skillThemes } from './skill.mjs';

export const LOGO_POSITIONS = [
  { id: 'top-left', label: 'Góc trên bên trái' },
  { id: 'top-center', label: 'Giữa phía trên' },
  { id: 'top-right', label: 'Góc trên bên phải' },
  { id: 'bottom-left', label: 'Góc dưới bên trái' },
  { id: 'bottom-center', label: 'Giữa phía dưới' },
  { id: 'bottom-right', label: 'Góc dưới bên phải' },
];
export const PAGE_MODES = ['auto', 'keep', 'count'];
export const PAGES_MIN = 3, PAGES_MAX = 80;
export const ILLUS_MAX = 8; // số ảnh minh hoạ tối đa cho mỗi bài (mỗi ảnh ~1 phút và tốn hạn mức ảnh của Codex)
export const SRC_EXT = /\.(pdf|docx?|pptx|xlsx|csv|txt|md|markdown|html?|jpe?g|png|webp|gif|bmp)$/i; // HTML chỉ được đọc chữ (extract.py), không bao giờ hiển thị/chạy
export const LOGO_EXT = /\.(png|jpe?g|webp)$/i; // không nhận SVG: build.py đọc logo bằng Pillow và SVG có thể chứa mã

export const SPEC_DEFAULT = () => ({
  title: '',
  sources: { paste: '', localPaths: [], links: [], uploads: [] },   // links: Google Docs/Drive, Gamma, trang web, link thẳng tới file
  logo: { file: '', pos: 'top-right', use: true },                  // use=false: giữ file logo nhưng không chèn vào bài
  pages: { mode: 'auto', count: 20 },
  illustrations: { use: false, max: 4 },                            // use=true: Codex (nếu máy có) vẽ ảnh minh hoạ, tối đa max ảnh (1–8)
  fonts: { head: '', body: '' },   // '' = theo theme
  titleUpper: false,
  showProgress: true,
  showPageNumber: true,
  theme: 'auto',                   // 'auto' = Claude chọn theo nội dung
  accent: '',
  web: true,                       // cho Claude tìm thêm thông tin trên web
  notes: '',
  outputs: { html: true, pdf: true, pptx: true },
  driveUpload: false,
  ai: null,                        // { model, effort } ghi đè thiết lập máy
});

/** Link hợp lệ để nhận vào form/CLI/Telegram: http hoặc https, không kèm tài khoản:mật khẩu. */
export function isUrl(link) {
  try { const u = new URL(String(link).trim()); return /^https?:$/.test(u.protocol) && !!u.hostname && !u.username && !u.password; } catch { return false; }
}

const bad = (msg) => Object.assign(new Error(msg), { code: 400 });
const str = (v, max) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
export const expandHome = (p) => (p === '~' || /^~[\\/]/.test(p) ? path.join(os.homedir(), p.slice(1)) : p);

/** Tên file an toàn: bỏ \ / : * ? " < > |, ký tự điều khiển, dấu chấm đầu; tối đa 120 ký tự. */
export const safeName = (s) => String(s ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[.\s]+/, '').slice(0, 120);

export function cleanSpec(raw, ctx = {}) {
  const d = SPEC_DEFAULT(), r = raw && typeof raw === 'object' ? raw : {};
  const themeIds = ctx.themeIds ?? skillThemes().map((t) => t.id);
  const fontKeys = ctx.fontKeys ?? skillFonts().map((f) => f.key);
  const s = {
    title: str(r.title, 200),
    sources: {
      paste: String(r.sources?.paste ?? '').replace(/\u0000/g, '').slice(0, 400000),
      localPaths: (Array.isArray(r.sources?.localPaths) ? r.sources.localPaths : []).slice(0, 20).map((p) => str(p, 500)).filter(Boolean),
      // chấp nhận cả tên cũ `driveLinks` (việc/thiết lập lưu trước khi đổi sang "Link tài liệu")
      links: [...new Set((Array.isArray(r.sources?.links) ? r.sources.links : Array.isArray(r.sources?.driveLinks) ? r.sources.driveLinks : []).slice(0, 20).map((p) => str(p, 1000)).filter(Boolean))],
      uploads: (Array.isArray(r.sources?.uploads) ? r.sources.uploads : []).slice(0, 50).map(safeName).filter(Boolean),
    },
    logo: { file: safeName(r.logo?.file), pos: r.logo?.pos, use: bool(r.logo?.use, d.logo.use) },
    pages: { mode: r.pages?.mode, count: Math.round(+r.pages?.count) },
    illustrations: { use: bool(r.illustrations?.use, d.illustrations.use), max: Math.min(ILLUS_MAX, Math.max(1, Math.round(+r.illustrations?.max) || d.illustrations.max)) },
    fonts: { head: str(r.fonts?.head, 40), body: str(r.fonts?.body, 40) },
    titleUpper: bool(r.titleUpper, d.titleUpper),
    showProgress: bool(r.showProgress, d.showProgress),
    showPageNumber: bool(r.showPageNumber, d.showPageNumber),
    theme: str(r.theme, 40) || d.theme,
    accent: str(r.accent, 7),
    web: bool(r.web, d.web),
    notes: str(r.notes, 4000),
    outputs: { html: true, pdf: bool(r.outputs?.pdf, true), pptx: bool(r.outputs?.pptx, true) },
    driveUpload: bool(r.driveUpload, d.driveUpload),
    ai: null,
  };
  if (!LOGO_POSITIONS.some((p) => p.id === s.logo.pos)) s.logo.pos = d.logo.pos;
  if (!PAGE_MODES.includes(s.pages.mode)) s.pages.mode = 'auto';
  if (s.pages.mode === 'count' && !(s.pages.count >= PAGES_MIN && s.pages.count <= PAGES_MAX)) throw bad(`Số trang mong muốn phải từ ${PAGES_MIN} đến ${PAGES_MAX}.`);
  if (!(s.pages.count >= PAGES_MIN && s.pages.count <= PAGES_MAX)) s.pages.count = d.pages.count;
  for (const k of ['head', 'body']) if (s.fonts[k] && !fontKeys.includes(s.fonts[k])) throw bad(`Font "${s.fonts[k]}" không có trong skill.`);
  if (s.theme !== 'auto' && !themeIds.includes(s.theme)) throw bad(`Theme "${s.theme}" không có trong skill.`);
  if (s.accent && !/^#[0-9a-fA-F]{6}$/.test(s.accent)) throw bad('Màu nhấn phải dạng #RRGGBB.');
  for (const l of s.sources.links) if (!isUrl(l)) throw bad(`Link tài liệu không hợp lệ (cần bắt đầu bằng http:// hoặc https://): ${l}`);
  for (const p of s.sources.localPaths) if (!path.isAbsolute(expandHome(p))) throw bad(`Cần đường dẫn đầy đủ trên máy (ví dụ D:\\Tai-lieu\\bai.docx): ${p}`);
  if (r.ai && typeof r.ai === 'object') s.ai = { model: str(r.ai.model, 80), effort: str(r.ai.effort, 12) };
  return s;
}

/** Link của một việc (đọc được cả việc cũ lưu bằng `driveLinks`). */
export const linksOf = (s) => s.sources?.links ?? s.sources?.driveLinks ?? [];
/** Có nguồn nội dung nào chưa (dán, file tải lên, đường dẫn, link tài liệu)? */
export const hasSources = (s) => !!(s.sources.paste.trim() || s.sources.uploads.length || s.sources.localPaths.length || linksOf(s).length);
/** Có dùng logo trong bài không: có file logo và công tắc không tắt. */
/** Người dùng bật "ảnh minh hoạ bằng Codex" (có chạy được hay không còn tuỳ máy có codex). */
export const illusOn = (s) => s.illustrations?.use === true;
export const logoOn = (s) => !!s.logo?.file && s.logo.use !== false;
