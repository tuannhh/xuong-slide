// Chạy TRONG thư mục dự án của một việc (đổi tên thành check.mjs khi chép vào): Claude chỉ được phép chạy đúng lệnh này.
//   node check.mjs           build (python build.py) → ảnh lưới review/sheet.jpg để Claude xem bằng công cụ Read
//   node check.mjs layout    như trên + rà lỗi bố cục từng trang (tiêu đề mồ côi, chữ tràn khung, icon đè chữ) — chậm hơn
// Đọc .xslide.json ({ python, skill }) do pipeline ghi; không nhận đối số nào khác để Claude không chạy được việc ngoài ý muốn.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const cfg = JSON.parse(fs.readFileSync('.xslide.json', 'utf8'));
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...opts });

const b = run(cfg.python, ['-X', 'utf8', 'build.py']);
const out = `${b.stdout ?? ''}${b.stderr ?? ''}`.trim();
if (b.status !== 0) { console.log(`✗ Build lỗi:\n${out.split('\n').slice(-25).join('\n')}`); process.exit(1); }
const warn = out.split('\n').filter((l) => /^\s*!|cảnh báo|warning/i.test(l));
const m = /=> (.+?\.html)/.exec(out);
const html = m ? m[1].trim() : null;
const count = (/Trang:\s*(\d+)/.exec(out) ?? [])[1];
console.log(`✓ Build xong${count ? `: ${count} trang` : ''}.${warn.length ? `\nCảnh báo:\n${warn.join('\n')}` : ''}`);
if (!html || !fs.existsSync(html)) { console.log('✗ Không thấy file HTML sau khi build.'); process.exit(1); }

fs.mkdirSync('review', { recursive: true });
const s = run(process.execPath, [path.join(cfg.skill, 'scripts/contact_sheet.mjs'), html, 'review/sheet.jpg', '3', '640'], { timeout: 6 * 60 * 1000 });
if (s.status !== 0 || !fs.existsSync('review/sheet.jpg')) console.log(`! Không chụp được ảnh lưới: ${(s.stderr || s.stdout || '').trim().split('\n').slice(-3).join(' ')}`);
else console.log('Ảnh lưới mọi trang: review/sheet.jpg (xem bằng công cụ Read để rà bố cục: chữ tràn, trang trống, logo đè chữ).');

if (process.argv[2] === 'layout') {
  const l = run(process.execPath, [path.join(cfg.skill, 'scripts/check_layout.mjs'), html], { timeout: 12 * 60 * 1000 });
  console.log(`Rà bố cục:\n${(l.stdout || l.stderr || '').trim().split('\n').slice(-60).join('\n')}`);
}
