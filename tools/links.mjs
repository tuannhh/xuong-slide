// Tải tài liệu từ một "link tài liệu": Google Docs/Slides/Sheets/Drive (qua drive.mjs) hoặc bất kỳ địa chỉ http(s) công khai
// (Gamma, trang web, link thẳng tới PDF/Word/PowerPoint/Excel/HTML/ảnh). Trang web lưu thành .html rồi extract.py đọc chữ.
// Không chạy mã của trang: chỉ tải về và đọc chữ. Chặn địa chỉ nội bộ (SSRF): localhost, mạng LAN, link-local, kể cả sau khi chuyển hướng.
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import * as drive from './drive.mjs';
import { isUrl, safeName } from './options.mjs';

export const LINK_MAX_BYTES = 40 * 1024 * 1024;
const TIMEOUT_MS = 60_000, MAX_REDIRECTS = 5;
const UA = 'Mozilla/5.0 (compatible; XuongSlide/1.0)';

export class LinkError extends Error {}

export { isUrl };
export const isDriveLink = (link) => !!drive.parseLink(link);

// ───────── chặn địa chỉ nội bộ
const privateV4 = (ip) => { const [a, b] = ip.split('.').map(Number); return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; };
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) return privateV4(ip);
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return privateV4(mapped[1]);
    return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x);
  }
  return true;
}
async function assertPublic(url) {
  if (process.env.XSLIDE_ALLOW_PRIVATE_LINKS === '1') return; // chỉ để kiểm thử với máy chủ giả ở localhost
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw new LinkError(`Không tìm thấy địa chỉ ${host}.`); });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new LinkError(`Không tải link trỏ về máy nội bộ/mạng nội bộ: ${host}`);
}

// ───────── loại nội dung → đuôi file
const MIME_EXT = {
  'text/html': '.html', 'application/xhtml+xml': '.html', 'application/pdf': '.pdf', 'text/plain': '.txt', 'text/markdown': '.md', 'text/csv': '.csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif',
};
const KNOWN_EXT = /\.(pdf|docx|pptx|xlsx|csv|txt|md|markdown|html?|jpe?g|png|webp|gif|bmp)$/i;

function pickName(url, res, ext) {
  const cd = res.headers.get('content-disposition') ?? '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) ?? /filename="?([^";]+)"?/i.exec(cd);
  let name = '';
  try { name = m ? decodeURIComponent(m[1]) : decodeURIComponent(path.posix.basename(url.pathname)); } catch { name = path.posix.basename(url.pathname); }
  name = safeName(name);
  const host = url.hostname.replace(/^www\./, '');
  if (!name || name === '.' || (ext === '.html' && !/\.html?$/i.test(name))) name = safeName(`${host} ${name}`.trim() || host);
  if (!KNOWN_EXT.test(name) || (ext && path.extname(name).toLowerCase() !== ext && !(ext === '.html' && /\.htm$/i.test(name)))) name = name.replace(KNOWN_EXT, '') + ext;
  return name.slice(0, 120);
}

async function readLimited(res, signal) {
  const len = +res.headers.get('content-length');
  if (len > LINK_MAX_BYTES) throw new LinkError(`Tài liệu quá lớn (${Math.round(len / 1048576)} MB, tối đa ${LINK_MAX_BYTES / 1048576} MB).`);
  const chunks = []; let n = 0;
  for await (const c of res.body) {
    signal?.throwIfAborted();
    n += c.length;
    if (n > LINK_MAX_BYTES) throw new LinkError(`Tài liệu quá lớn (tối đa ${LINK_MAX_BYTES / 1048576} MB).`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

const ENTITY = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const unescapeHtml = (t) => t.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|quot|apos|amp);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITY[e.toLowerCase()]));

/**
 * Google Sites ("Nhúng" → "Mã nhúng") không đặt nội dung trong trang mà trong thuộc tính data-code="…" của khung nhúng (HTML đã mã hoá thực thể),
 * nên đọc trang chỉ ra tiêu đề. Lấy các data-code là một tài liệu HTML hoàn chỉnh và lưu thành file riêng (chỉ đọc chữ, không bao giờ chạy).
 */
export function embeddedDocs(html) {
  const out = [];
  for (const m of html.matchAll(/\bdata-code="([^"]{2000,})"/g)) {
    const doc = unescapeHtml(m[1]);
    if (/^\s*<(!doctype html|html)\b/i.test(doc)) out.push(doc);
    if (out.length >= 3) break;
  }
  return out;
}

/** Tải một địa chỉ web công khai về `dir`; trả danh sách đường dẫn file đã lưu (trang + các tài liệu HTML nhúng nếu có). */
async function fetchWeb(link, dir, { signal }) {
  let url = new URL(String(link).trim());
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS);
  let res;
  for (let hop = 0; ; hop++) {
    await assertPublic(url);
    res = await fetch(url, { redirect: 'manual', signal: sig, headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/pdf,*/*;q=0.8', 'accept-language': 'vi,en;q=0.8' } })
      .catch((e) => { if (signal?.aborted) throw e; throw new LinkError(e.name === 'TimeoutError' ? 'Quá thời gian chờ khi tải link.' : `Không kết nối được tới ${url.hostname}.`); });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      if (hop >= MAX_REDIRECTS) throw new LinkError('Link chuyển hướng quá nhiều lần.');
      url = new URL(res.headers.get('location'), url);
      if (!isUrl(url.href)) throw new LinkError('Link chuyển hướng tới địa chỉ không hợp lệ.');
      continue;
    }
    break;
  }
  if (res.status === 401 || res.status === 403) throw new LinkError('Link cần đăng nhập hoặc chưa chia sẻ công khai nên không tải được. Hãy tải tài liệu về rồi đính kèm file, hoặc đặt quyền "ai có link cũng xem được".');
  if (!res.ok) throw new LinkError(`Tải link lỗi (${res.status}).`);
  const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  let ext = MIME_EXT[type];
  if (!ext && (!type || type === 'application/octet-stream')) { const e = path.extname(url.pathname).toLowerCase(); ext = KNOWN_EXT.test(e) ? e : ''; }
  if (!ext) throw new LinkError(`Loại nội dung chưa đọc được (${type || 'không rõ'}). Hãy tải file về rồi đính kèm.`);
  const body = await readLimited(res, signal);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, pickName(url, res, ext));
  fs.writeFileSync(dest, body);
  const paths = [dest];
  if (ext === '.html' || ext === '.htm') embeddedDocs(body.toString('utf8')).forEach((doc, i) => { const p = dest.replace(/.html?$/i, `-nhung-${i + 1}.html`); fs.writeFileSync(p, doc); paths.push(p); });
  return paths;
}

/**
 * Tải tư liệu từ một link về `dir`; trả { paths, web } — paths để đưa vào bước đọc tài liệu,
 * web = true khi là trang/tệp web thường (không phải Google), để cảnh báo nếu trang gần như không có chữ.
 */
export async function fetchLink(link, dir, { log = () => {}, signal } = {}) {
  if (isDriveLink(link)) return { paths: await drive.fetchMaterial(link, path.join(dir, 'drive'), { log, signal }), web: false };
  if (!isUrl(link)) throw new LinkError(`Link không hợp lệ: ${link}`);
  return { paths: await fetchWeb(link, path.join(dir, 'web'), { signal }), web: true };
}
