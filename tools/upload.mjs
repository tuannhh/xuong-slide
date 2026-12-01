// Ghi một luồng tải lên (dữ liệu thô từ trình duyệt) vào file: ghi ra .part rồi đổi tên, chặn quá cỡ.
// Chép từ Xưởng phim (tools/web/upload.mjs). Dùng cho tài liệu gốc và file logo.
import fs from 'node:fs';
import path from 'node:path';

export async function saveStream(destDir, name, req, max, tooBig) {
  if (+req.headers['content-length'] > max) throw Object.assign(new Error(tooBig), { code: 413 });
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, name), tmp = `${dest}.part`;
  await new Promise((ok, no) => {
    let size = 0;
    const w = fs.createWriteStream(tmp);
    req.on('data', (c) => { size += c.length; if (size > max) { req.destroy(); w.destroy(); no(Object.assign(new Error(tooBig), { code: 413 })); } });
    req.on('error', no);
    w.on('error', no);
    w.on('finish', ok);
    req.pipe(w);
  }).catch((e) => { fs.rmSync(tmp, { force: true }); throw e; });
  fs.renameSync(tmp, dest);
  return { name, size: fs.statSync(dest).size };
}

/** Giống saveStream nhưng nhận dữ liệu đã có trong bộ nhớ (Telegram tải về). */
export function saveBuffer(destDir, name, buf) {
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, name), tmp = `${dest}.part`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dest);
  return { name, size: buf.length };
}
