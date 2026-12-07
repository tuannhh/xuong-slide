// Gom và đọc tài liệu gốc của một việc: file tải lên + đường dẫn trên máy + link tài liệu (Google, Gamma, web…) + nội dung dán vào.
//   data/jobs/<id>/input/uploads/   file tải lên từ form / Telegram
//   data/jobs/<id>/input/links/     bản tải về từ link (drive/ cho Google, web/ cho trang web)
//   data/jobs/<id>/input/paste.md   nội dung dán vào
//   data/jobs/<id>/work/source/     kết quả đọc: source.md, index.json, images/ (tools/extract.py)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fetchLink } from './links.mjs';
import { SRC_EXT, expandHome, linksOf, safeName } from './options.mjs';
import { skillPython } from './skill.mjs';
import { jobDir } from './jobs.mjs';
import { saveStream } from './upload.mjs';

const EXTRACT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'extract.py');
export const UPLOAD_MAX = 300 * 1024 * 1024;

export const uploadsDir = (id) => path.join(jobDir(id), 'input', 'uploads');
export const logoDir = (id) => path.join(jobDir(id), 'input', 'logo');

export function listUploads(id) {
  const d = uploadsDir(id);
  return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => !f.startsWith('.') && !f.endsWith('.part')).sort().map((name) => ({ name, size: fs.statSync(path.join(d, name)).size })) : [];
}

/** Lưu một file tài liệu tải lên (luồng dữ liệu thô). Chỉ nhận đuôi tài liệu/ảnh/HTML (chỉ đọc chữ); không nhận SVG. */
export async function saveUpload(id, name, req) {
  const n = safeName(name);
  if (!n || !SRC_EXT.test(n)) throw Object.assign(new Error('Chỉ nhận Word, PDF, PowerPoint, Excel, HTML, ảnh (JPG/PNG/WEBP/GIF), TXT/MD/CSV.'), { code: 400 });
  return saveStream(uploadsDir(id), n, req, UPLOAD_MAX, 'File quá 300 MB.');
}
export function removeUpload(id, name) {
  const dir = uploadsDir(id), f = path.join(dir, safeName(name));
  if (path.dirname(f) !== dir) throw new Error('tên file sai');
  fs.rmSync(f, { force: true });
}

/** Chạy extract.py bằng python của skill; trả về tóm tắt index.json. */
function extract(outDir, inputs, { signal, log }) {
  return new Promise((ok, no) => {
    const py = skillPython();
    fs.mkdirSync(outDir, { recursive: true });
    const ch = spawn(py, ['-X', 'utf8', '-I', EXTRACT, '--out', outDir, ...inputs], { windowsHide: true, signal });
    let err = '';
    ch.stderr.on('data', (c) => { err += c; });
    ch.on('error', no);
    ch.on('close', (code) => {
      if (code !== 0) return no(new Error(`Đọc tài liệu lỗi: ${err.trim().split('\n').slice(-2).join(' ') || `mã ${code}`}`));
      try { ok(JSON.parse(fs.readFileSync(path.join(outDir, 'index.json'), 'utf8'))); } catch (e) { no(e); }
    });
  });
}

/**
 * Gom mọi nguồn → work/source/. Trả { index, empty }. Ném lỗi nếu không có nguồn nào đọc được.
 * log(text) ghi nhật ký của việc.
 */
export async function prepare(id, spec, { signal, log }) {
  const dir = jobDir(id);
  const inputs = [];
  const up = uploadsDir(id);
  if (listUploads(id).length) inputs.push(up);
  for (const p of spec.sources.localPaths) {
    const abs = path.resolve(expandHome(p));
    if (!fs.existsSync(abs)) { log(`! Không thấy trên máy: ${p}`); continue; }
    inputs.push(abs);
  }
  const webFiles = new Map(); // tên file → link, để cảnh báo link web gần như không có chữ (tính chung cả trang lẫn tài liệu HTML nhúng của link đó)
  for (const link of linksOf(spec)) {
    log(`Tải tài liệu từ link: ${link}`);
    try {
      const r = await fetchLink(link, path.join(dir, 'input', 'links'), { log, signal });
      inputs.push(...r.paths);
      if (r.web) for (const p of r.paths) webFiles.set(path.basename(p), link);
    } catch (e) { if (signal?.aborted) throw e; log(`! ${e.message}`); }
  }
  if (spec.sources.paste.trim()) {
    const f = path.join(dir, 'input', 'paste', 'noi-dung-dan-vao.md');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, spec.sources.paste);
    inputs.push(f);
  }
  if (!inputs.length) throw new Error('Chưa lấy được tài liệu nào: thêm file, đường dẫn, link tài liệu hoặc dán nội dung.');
  log('Đọc tài liệu (văn bản + ảnh)…');
  const out = path.join(dir, 'work', 'source');
  fs.rmSync(out, { recursive: true, force: true });
  const index = await extract(out, inputs, { signal, log });
  const errors = index.files.filter((f) => f.error);
  for (const f of errors) log(`! ${f.name}: ${f.error}`);
  const webChars = new Map();
  for (const f of index.files) if (!f.error && webFiles.has(f.name)) webChars.set(webFiles.get(f.name), (webChars.get(webFiles.get(f.name)) ?? 0) + f.chars);
  for (const [link, chars] of webChars) if (chars < 300) log(`! Trang ${link} chỉ đọc được ${chars} ký tự: có thể trang cần đăng nhập hoặc nội dung nạp bằng JavaScript. Nên xuất tài liệu ra PDF/PPTX/HTML rồi đính kèm file, hoặc dán nội dung.`);
  const usable = index.files.filter((f) => !f.error && (f.chars > 0 || f.type === 'image'));
  if (!usable.length) throw new Error(`Không đọc được nội dung nào từ tài liệu đã đưa vào${errors.length ? `: ${errors.map((f) => `${f.name} (${f.error})`).join('; ')}` : ''}.`);
  log(`Đã đọc ${usable.length} tài liệu, ${index.chars.toLocaleString('vi-VN')} ký tự${index.images.length ? `, ${index.images.length} ảnh` : ''}${index.pagesHint ? `, bản gốc ${index.pagesHint} trang` : ''}.`);
  return { index, dir: out, originals: inputs };
}
