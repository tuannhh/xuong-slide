// Bot Telegram của Xưởng slide: điều khiển từ điện thoại + báo khi xong/lỗi. Cách làm lấy từ bot của Xưởng phim
// (tools/web/telegram.mjs): hỏi tin bằng long polling (getUpdates) nên không cần mở cổng, không cần IP tĩnh.
// Cấu hình lưu theo MÁY ở ~/.config/xuong-slide/telegram.json (quyền 600, ngoài repo, chứa mã bot):
//   { token, botName, chatId, chatName, code, notify: { done, error, boot }, offset }
// Liên kết: gửi "/start <mã 6 số>" (mã hiện ở trang Thiết lập) → chat đó thành chủ bot; chat khác bị bỏ qua.
// Gửi một file Word/PDF/PPTX/Excel/HTML/văn bản, link tài liệu (Google, Gamma, web…) hoặc đoạn chữ dài cho bot → bot lập "bản nháp" việc với thiết lập
// của lần tạo gần nhất trên form, hiện nút chọn số trang + Bắt đầu. Bắt đầu = gọi API của chính máy chủ (127.0.0.1 + x-xslide).
// Nút bấm (callback_data ≤ 64 byte) mang mã việc (17 ký tự), không mang dữ liệu khác.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONF_DIR, PORT, loadSettings, writeJsonAtomic, readJsonFile } from './config.mjs';
import * as jobs from './jobs.mjs';
import { SRC_EXT, isUrl, linksOf, logoOn, safeName } from './options.mjs';
import { saveBuffer } from './upload.mjs';

const FILE = path.join(CONF_DIR, 'telegram.json');
const BASE = process.env.XSLIDE_TELEGRAM_BASE || 'https://api.telegram.org';
const SEND_MAX = 49 * 1024 * 1024;   // bot chỉ gửi được file ≤ 50 MB
const GET_MAX = 20 * 1024 * 1024;    // bot chỉ tải được file ≤ 20 MB
const TOKEN_RE = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/;
const NOTIFY_DEFAULT = { done: true, error: true, boot: true };
export const COMMANDS = [
  ['giup', 'Cách dùng bot'], ['trangthai', 'Việc đang chạy'], ['danhsach', 'Các việc gần đây'], ['lay', 'Gửi file kết quả: /lay [mã] [pdf|pptx|html]'], ['huy', 'Huỷ việc đang chạy'], ['huybo', 'Bỏ bản nháp đang chuẩn bị'],
];

let gen = 0, polling = false, lastError = '', abort = null, ctx = { port: PORT };
const drafts = new Map(); // chatId → { id, at }

const read = () => readJsonFile(FILE, {});
const write = (c) => { writeJsonAtomic(FILE, c, 0o600); return c; };
const update = (patch) => write({ ...read(), ...patch });
const newCode = () => String(crypto.randomInt(100000, 1000000));
const sleep = (ms, signal) => new Promise((ok) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
class TgError extends Error { constructor(msg, code) { super(msg); this.code = code; } }

async function call(method, params = {}, { token = read().token, timeout = 20000, form = null } = {}) {
  if (!token) throw new TgError('Chưa có mã bot Telegram.', 0);
  const signal = AbortSignal.timeout(timeout);
  const r = await fetch(`${BASE}/bot${token}/${method}`, form ? { method: 'POST', body: form, signal } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal });
  const j = await r.json().catch(() => ({ ok: false, description: `HTTP ${r.status}` }));
  if (!j.ok) throw new TgError(j.description || `Telegram báo lỗi ${r.status}`, j.error_code ?? r.status);
  return j.result;
}

// ───────── trạng thái + thiết lập (trang Thiết lập gọi)
export function status() {
  const c = read();
  return { configured: !!c.token, bot: c.botName ?? '', linked: !!c.chatId, chatName: c.chatName ?? '', code: c.token && !c.chatId ? c.code : '', notify: { ...NOTIFY_DEFAULT, ...c.notify }, polling, error: lastError };
}
export async function setToken(raw) {
  const token = String(raw ?? '').trim();
  if (!TOKEN_RE.test(token)) throw new TgError('Mã bot không đúng dạng. Mã do @BotFather gửi có dạng 123456789:ABC… (số, dấu hai chấm, rồi một chuỗi dài).', 400);
  let me;
  try { me = await call('getMe', {}, { token }); }
  catch (e) { throw new TgError(e.code === 401 || e.code === 404 ? 'Telegram không nhận mã bot này — chép lại mã từ @BotFather.' : `Không gọi được Telegram: ${e.message}`, 400); }
  const old = read(), same = old.token === token;
  write({ ...old, token, botName: me.username, chatId: same ? old.chatId : null, chatName: same ? old.chatName : '', code: newCode(), offset: same ? old.offset : 0 });
  await call('setMyCommands', { commands: COMMANDS.map(([command, description]) => ({ command, description })) }, { token }).catch(() => {});
  restart();
  return status();
}
export function setNotify(n) {
  const cur = { ...NOTIFY_DEFAULT, ...read().notify };
  for (const k of Object.keys(NOTIFY_DEFAULT)) if (typeof n?.[k] === 'boolean') cur[k] = n[k];
  update({ notify: cur });
  return status();
}
export function unlink() { update({ chatId: null, chatName: '', code: newCode() }); return status(); }
export function forget() { gen++; abort?.abort(); polling = false; lastError = ''; fs.rmSync(FILE, { force: true }); return status(); }

// ───────── gửi tin / file
const btn = (text, data) => ({ text, callback_data: data });
const markup = (buttons) => (buttons?.length ? { reply_markup: { inline_keyboard: buttons } } : {});
export async function send(text, buttons = null) {
  const c = read();
  if (!c.token || !c.chatId) return false;
  try { await call('sendMessage', { chat_id: c.chatId, text: String(text).slice(0, 4000), disable_web_page_preview: true, ...markup(buttons) }); return true; }
  catch (e) { lastError = `Gửi tin lỗi: ${e.message}`; return false; }
}
async function reply(chatId, text, buttons = null) {
  try { return await call('sendMessage', { chat_id: chatId, text: String(text).slice(0, 4000), disable_web_page_preview: true, ...markup(buttons) }); }
  catch (e) { lastError = `Gửi tin lỗi: ${e.message}`; return null; }
}
async function sendDocument(chatId, file, caption = '') {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption.slice(0, 1000));
  form.append('document', new Blob([fs.readFileSync(file)]), path.basename(file));
  return call('sendDocument', {}, { form, timeout: 120000 });
}

const STATE_VI = { draft: 'bản nháp', queued: 'đang chờ', running: 'đang chạy', done: 'xong', error: 'lỗi', cancelled: 'đã huỷ' };
const line = (j) => `${j.id}  ${STATE_VI[j.state] ?? j.state}${j.state === 'running' ? ` ${j.progress ?? 0}%` : ''}  ${j.title || '(chưa có tên)'}`;

/** Báo việc xong / lỗi lên điện thoại (gọi từ pipeline, chạy được cả khi chỉ có CLI, không cần server). */
export async function notifyJob(st) {
  const c = read();
  if (!c.token || !c.chatId) return;
  const n = { ...NOTIFY_DEFAULT, ...c.notify };
  if (st.state === 'done' && n.done) {
    const o = st.outputs ?? {};
    await send(`✓ Slide xong: ${st.title || st.id}\n${st.slides ? `${st.slides} trang · ` : ''}${st.theme ?? ''}\nThư mục: ${o.dir ?? ''}${st.drive?.folderLink ? `\nGoogle Drive: ${st.drive.folderLink}` : ''}${st.warnings?.length ? `\n\nCần xem lại:\n- ${st.warnings.slice(0, 5).join('\n- ')}` : ''}`,
      [[btn('Gửi PDF', `get:${st.id}:pdf`), btn('Gửi PPTX', `get:${st.id}:pptx`), btn('Gửi HTML', `get:${st.id}:html`)]]);
    for (const k of ['pdf', 'pptx']) if (o[k] && fs.existsSync(o[k]) && fs.statSync(o[k]).size <= SEND_MAX) { try { await sendDocument(c.chatId, o[k]); } catch (e) { lastError = `Gửi file lỗi: ${e.message}`; } }
  } else if (st.state === 'error' && n.error) await send(`✗ Việc ${st.id} lỗi: ${st.error}\nDòng "Làm lại" trên trang http://localhost:${ctx.port}`);
}
export async function notifyBoot() {
  if (read().chatId && ({ ...NOTIFY_DEFAULT, ...read().notify }).boot) await send(`🟢 Xưởng slide đã chạy trên máy (http://localhost:${ctx.port}). Gửi file Word/PDF cho tôi để làm slide.`);
}

// ───────── gọi API của chính máy chủ
async function api(method, p, body) {
  const r = await fetch(`http://127.0.0.1:${ctx.port}${p}`, { method, headers: { 'x-xslide': '1', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Máy chủ trả lỗi ${r.status}`);
  return j;
}

// ───────── bản nháp từ Telegram
const PAGE_CHOICES = [['auto', 'Tự động'], ['keep', 'Giữ nguyên'], ['10', '10'], ['15', '15'], ['20', '20'], ['30', '30']];
const draftKeyboard = (id, pages) => [PAGE_CHOICES.slice(0, 2).concat(PAGE_CHOICES.slice(2, 4)).map(([v, l]) => btn(`${(v === pages ? '● ' : '')}${l}${/^\d+$/.test(v) ? ' trang' : ''}`, `pg:${id}:${v}`)),
  PAGE_CHOICES.slice(4).map(([v, l]) => btn(`${(v === pages ? '● ' : '')}${l} trang`, `pg:${id}:${v}`)),
  [btn('▶ Bắt đầu làm slide', `go:${id}`), btn('✖ Bỏ', `no:${id}`)]];
const pagesKey = (spec) => (spec.pages.mode === 'count' ? String(spec.pages.count) : spec.pages.mode);

const draftSummary = (id) => {
  const spec = jobs.readSpec(id);
  const up = fs.existsSync(path.join(jobs.jobDir(id), 'input', 'uploads')) ? fs.readdirSync(path.join(jobs.jobDir(id), 'input', 'uploads')).filter((f) => !f.endsWith('.part')) : [];
  const parts = [...up.map((n) => `📄 ${n}`), ...linksOf(spec).map((l) => `🔗 ${l.length > 60 ? `${l.slice(0, 57)}…` : l}`), ...(spec.sources.paste ? [`📝 đoạn chữ ${spec.sources.paste.length.toLocaleString('vi-VN')} ký tự`] : [])];
  return `Đã nhận:\n${parts.join('\n') || '(chưa có tài liệu)'}\n\nThiết lập lấy theo lần tạo gần nhất trên form (theme ${spec.theme === 'auto' ? 'Claude chọn' : spec.theme}, font ${spec.fonts.head || 'theo theme'}, ${logoOn(spec) ? 'có logo' : 'không logo'}).\nChọn số trang rồi bấm Bắt đầu. Gửi thêm file nếu còn tài liệu khác.`;
};

async function ensureDraft(chatId) {
  const d = drafts.get(chatId);
  if (d && Date.now() - d.at < 30 * 60 * 1000 && jobs.exists(d.id) && jobs.readStatus(d.id).state === 'draft') { d.at = Date.now(); return d.id; }
  const { id } = await api('POST', '/api/jobs', { spec: { ...loadSettings().form, sources: { paste: '', localPaths: [], links: [], uploads: [] }, title: '' }, source: 'telegram', start: false });
  drafts.set(chatId, { id, at: Date.now() });
  return id;
}
const patchSpec = (id, fn) => { const s = jobs.readSpec(id); fn(s); jobs.writeSpec(id, s); return s; };

async function downloadDoc(id, doc) {
  const name = safeName(doc.file_name || 'tai-lieu');
  if (!SRC_EXT.test(name)) return `Chưa đọc được loại file "${name}". Gửi Word, PDF, PowerPoint, Excel, HTML, TXT/MD.`;
  if (doc.file_size > GET_MAX) return `File "${name}" lớn hơn 20 MB: Telegram không cho bot tải. Hãy dùng trang web, hoặc gửi link tài liệu.`;
  const f = await call('getFile', { file_id: doc.file_id });
  const r = await fetch(`${BASE}/file/bot${read().token}/${f.file_path}`, { signal: AbortSignal.timeout(120000) });
  if (!r.ok) return `Không tải được "${name}" (${r.status}).`;
  saveBuffer(path.join(jobs.jobDir(id), 'input', 'uploads'), name, Buffer.from(await r.arrayBuffer()));
  patchSpec(id, (s) => { if (!s.sources.uploads.includes(name)) s.sources.uploads.push(name); });
  return '';
}

async function showDraft(chatId, id, editMsg = null) {
  const spec = jobs.readSpec(id);
  const text = draftSummary(id), kb = draftKeyboard(id, pagesKey(spec));
  if (editMsg) { try { await call('editMessageText', { chat_id: chatId, message_id: editMsg, text, reply_markup: { inline_keyboard: kb } }); return; } catch { /* nội dung không đổi */ } }
  await reply(chatId, text, kb);
}

// ───────── xử lý tin nhắn
const URL_RE = /https?:\/\/\S+/g;
async function onMessage(m) {
  const chatId = m.chat.id, text = (m.text ?? '').trim();
  const c = read();
  if (text.startsWith('/start')) {
    const code = text.split(/\s+/)[1] ?? '';
    if (c.chatId && c.chatId !== chatId) return reply(chatId, 'Bot này đã gắn với người khác.');
    if (!c.chatId) {
      if (!code || code !== c.code) return reply(chatId, 'Gửi: /start <mã 6 số> — mã hiện ở trang Thiết lập của Xưởng slide.');
      update({ chatId, chatName: [m.chat.first_name, m.chat.last_name].filter(Boolean).join(' ') || m.chat.username || String(chatId), code: '' });
      return reply(chatId, '✓ Đã liên kết. Gửi file Word/PDF/PowerPoint/HTML, link tài liệu hoặc đoạn nội dung để tôi làm slide. Gõ /giup để xem cách dùng.');
    }
    return reply(chatId, 'Đã liên kết rồi. Gõ /giup.');
  }
  if (!c.chatId || c.chatId !== chatId) return; // chat lạ: bỏ qua
  const cmd = /^\/(\w+)(?:@\w+)?\s*(.*)$/s.exec(text);
  if (cmd) return onCommand(chatId, cmd[1].toLowerCase(), cmd[2].trim());
  // tài liệu
  if (m.document) {
    const id = await ensureDraft(chatId);
    const err = await downloadDoc(id, m.document);
    if (err) return reply(chatId, err);
    return showDraft(chatId, id);
  }
  if (text) {
    const urls = text.match(URL_RE) ?? [];
    // tin chỉ gồm link (kèm vài chữ ghi chú) → link tài liệu; tin dài có chèn link giữa bài → vẫn là nội dung dán
    const links = [...new Set(urls.map((u) => u.replace(/[)\].,;]+$/, '')).filter(isUrl))];
    if (links.length && text.replace(URL_RE, '').trim().length < 120) { const id = await ensureDraft(chatId); patchSpec(id, (s) => { s.sources.links = linksOf(s).slice(); for (const u of links) if (!s.sources.links.includes(u)) s.sources.links.push(u); delete s.sources.driveLinks; }); return showDraft(chatId, id); }
    if (text.length >= 200) { const id = await ensureDraft(chatId); patchSpec(id, (s) => { s.sources.paste = [s.sources.paste, text].filter(Boolean).join('\n\n'); }); return showDraft(chatId, id); }
    return reply(chatId, 'Chưa hiểu. Gửi file tài liệu, link tài liệu (Google Docs/Drive, Gamma, trang web…) hoặc dán đoạn nội dung dài (từ 200 ký tự). Gõ /giup.');
  }
}

async function sendResult(chatId, id, kind) {
  if (!jobs.exists(id)) return reply(chatId, 'Không thấy việc này.');
  const st = jobs.readStatus(id), o = st.outputs ?? {};
  if (st.state !== 'done') return reply(chatId, `Việc ${id} chưa xong (${STATE_VI[st.state] ?? st.state}).`);
  const kinds = kind ? [kind] : ['pdf', 'pptx'];
  for (const k of kinds) {
    if (!['pdf', 'pptx', 'html'].includes(k) || !o[k] || !fs.existsSync(o[k])) { await reply(chatId, `Không có bản ${k.toUpperCase()} của việc này.`); continue; }
    if (fs.statSync(o[k]).size > SEND_MAX) { await reply(chatId, `File ${k.toUpperCase()} quá 50 MB, Telegram không cho gửi.${st.drive?.folderLink ? `\nXem trên Google Drive: ${st.drive.folderLink}` : `\nFile nằm ở: ${o[k]}`}`); continue; }
    try { await sendDocument(chatId, o[k]); } catch (e) { await reply(chatId, `Gửi file lỗi: ${e.message}`); }
  }
}

async function onCommand(chatId, cmd, arg) {
  if (cmd === 'giup' || cmd === 'help') return reply(chatId, [
    'Xưởng slide — cách dùng',
    '• Gửi file Word/PDF/PowerPoint/Excel/HTML/TXT (≤ 20 MB), link tài liệu (Google Docs/Drive, Gamma, trang web), hoặc dán đoạn nội dung dài → tôi lập bản nháp, bạn chọn số trang rồi bấm Bắt đầu.',
    '• Thiết lập khác (theme, font, logo, vị trí logo, viết hoa tiêu đề, tiến trình, số trang…) lấy theo lần tạo gần nhất trên form web; muốn đổi thì tạo một lần trên form.',
    '/trangthai — việc đang chạy · /danhsach — các việc gần đây',
    '/lay [mã] [pdf|pptx|html] — gửi file kết quả (không ghi mã = việc xong gần nhất)',
    '/huy — huỷ việc đang chạy · /huybo — bỏ bản nháp đang chuẩn bị'].join('\n'));
  if (cmd === 'trangthai') {
    const l = jobs.listJobs().filter((j) => ['running', 'queued'].includes(j.state));
    return reply(chatId, l.length ? l.map((j) => `${line(j)}${j.stepLabel ? `\n   ${j.stepLabel}` : ''}`).join('\n') : 'Không có việc nào đang chạy.');
  }
  if (cmd === 'danhsach') { const l = jobs.listJobs().filter((j) => j.state !== 'draft').slice(0, 8); return reply(chatId, l.length ? l.map(line).join('\n') : 'Chưa có việc nào.'); }
  if (cmd === 'lay') {
    const [a, b] = arg.split(/\s+/).filter(Boolean);
    const kind = ['pdf', 'pptx', 'html'].includes((a ?? '').toLowerCase()) ? a.toLowerCase() : (b ?? '').toLowerCase();
    const id = jobs.ID_RE.test(a ?? '') ? a : jobs.listJobs().find((j) => j.state === 'done')?.id;
    return id ? sendResult(chatId, id, kind) : reply(chatId, 'Chưa có việc nào xong.');
  }
  if (cmd === 'huy') {
    const j = jobs.listJobs().find((x) => ['running', 'queued'].includes(x.state));
    if (!j) return reply(chatId, 'Không có việc nào đang chạy.');
    try { await api('POST', `/api/jobs/${j.id}/cancel`); return reply(chatId, `Đã huỷ ${j.id}.`); } catch (e) { return reply(chatId, `Không huỷ được: ${e.message}`); }
  }
  if (cmd === 'huybo') { const d = drafts.get(chatId); if (d) { try { await api('DELETE', `/api/jobs/${d.id}`); } catch { /* đã xoá */ } drafts.delete(chatId); } return reply(chatId, 'Đã bỏ bản nháp.'); }
  return reply(chatId, 'Lệnh này chưa có. Gõ /giup.');
}

async function onCallback(q) {
  const c = read(), chatId = q.message?.chat?.id;
  if (!c.chatId || c.chatId !== chatId) return call('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  const [act, id, val] = String(q.data ?? '').split(':');
  const ok = (t = '') => call('answerCallbackQuery', { callback_query_id: q.id, text: t }).catch(() => {});
  if (!jobs.ID_RE.test(id ?? '') || !jobs.exists(id)) return ok('Không còn việc này.');
  if (act === 'get') { await ok('Đang gửi…'); return sendResult(chatId, id, val); }
  if (jobs.readStatus(id).state !== 'draft') return ok('Việc này đã bắt đầu.');
  if (act === 'pg') {
    const s = patchSpec(id, (sp) => { sp.pages = /^\d+$/.test(val) ? { mode: 'count', count: +val } : { mode: val === 'keep' ? 'keep' : 'auto', count: sp.pages?.count ?? 20 }; });
    await ok(); return showDraft(chatId, id, q.message.message_id);
  }
  if (act === 'no') { try { await api('DELETE', `/api/jobs/${id}`); } catch { /* ignore */ } drafts.delete(chatId); await ok('Đã bỏ.'); return reply(chatId, 'Đã bỏ bản nháp.'); }
  if (act === 'go') {
    try { await api('POST', `/api/jobs/${id}/start`); drafts.delete(chatId); await ok('Bắt đầu'); return reply(chatId, `▶ Đang làm slide (việc ${id}). Xong tôi sẽ gửi PDF/PPTX tại đây. /trangthai để xem tiến độ.`); }
    catch (e) { await ok(); return reply(chatId, `Chưa bắt đầu được: ${e.message}`); }
  }
  return ok();
}

// ───────── vòng hỏi tin
async function loop(myGen) {
  polling = true;
  while (myGen === gen) {
    const c = read();
    if (!c.token) break;
    abort = new AbortController();
    try {
      const ups = await call('getUpdates', { offset: (c.offset ?? 0) + 1, timeout: 25, allowed_updates: ['message', 'callback_query'] }, { token: c.token, timeout: 40000 });
      lastError = '';
      for (const u of ups) {
        update({ offset: u.update_id });
        try { if (u.message) await onMessage(u.message); else if (u.callback_query) await onCallback(u.callback_query); }
        catch (e) { lastError = `Xử lý tin lỗi: ${e.message}`; }
      }
    } catch (e) {
      if (myGen !== gen) break;
      lastError = e.code === 409 ? 'Bot này đang được máy khác dùng (mỗi bot chỉ một máy).' : `Telegram: ${e.message}`;
      if (e.code === 401) { lastError = 'Telegram không nhận mã bot (đã bị đổi/thu hồi).'; break; }
      await sleep(e.code === 409 ? 30000 : 8000, abort.signal);
    }
  }
  if (myGen === gen) polling = false;
}

/** Bật vòng hỏi tin (server gọi khi khởi động và sau khi đổi mã bot). */
export function start({ port = PORT } = {}) { ctx = { port }; if (read().token && !polling) { const g = ++gen; loop(g); } }
export function restart() { gen++; abort?.abort(); polling = false; if (read().token) { const g = ++gen; loop(g); } }
