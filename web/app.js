// Giao diện Xưởng slide (MISA Design System): form tạo slide, danh sách/chi tiết việc, kết nối và cài đặt (Drive, Telegram, tự khởi động).
// Control dùng chung nằm ở /ui/mds-ui.js; theme/mật độ ở /ui/theme.js. Mọi chữ hiển thị đi qua textContent (không innerHTML) —
// dữ liệu từ tài liệu/Telegram không thể chèn mã vào trang.
import { h, icon, hydrateIcons, toast as mdsToast, confirmDialog, dialog, popover, closePopover, menu, mountSelect, setBusy, tag, progress, alertBox, emptyState, button } from '/ui/mds-ui.js';
import { THEME_LIST, DENSITY_LIST, currentTheme, currentDensity, currentHeaderMode, applyTheme, applyDensity, applyHeaderMode } from '/ui/theme.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const api = async (method, url, body) => {
  const r = await fetch(url, { method, headers: { 'x-xslide': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Lỗi ${r.status}`);
  return j;
};
const toast = (msg, bad = false) => mdsToast(msg, bad ? 'error' : 'success');
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fmtTime = (t) => (t ? new Date(t).toLocaleString('vi-VN') : '');
const lines = (s) => String(s).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const STATE = { draft: 'Bản nháp', queued: 'Đang chờ', running: 'Đang chạy', done: 'Xong', error: 'Lỗi', cancelled: 'Đã huỷ' };
const STATE_COLOR = { draft: 'neutral', queued: 'brand', running: 'brand', done: 'success', error: 'danger', cancelled: 'neutral' };
const POS_LABEL = { 'top-left': 'Trên – trái', 'top-center': 'Trên – giữa', 'top-right': 'Trên – phải', 'bottom-left': 'Dưới – trái', 'bottom-center': 'Dưới – giữa', 'bottom-right': 'Dưới – phải' };
const stateTag = (j) => tag(j.state === 'queued' && j.position ? `Chờ (thứ ${j.position})` : STATE[j.state] ?? j.state, STATE_COLOR[j.state] ?? 'neutral');
const sourceText = (j) => (j.source === 'telegram' ? 'từ Telegram' : j.source === 'cli' ? 'từ dòng lệnh' : 'từ form');

let meta = null;
const F = { files: [], logoFile: null, logoSaved: '', logoUrl: '', pos: 'top-right', theme: 'auto', tab: 'upload' };

// ───────── định tuyến
const views = ['new', 'jobs', 'job', 'settings'];
let timer = null;
function route() {
  clearInterval(timer); timer = null;
  const [path] = (location.hash || '#/new').slice(2).split('?');
  const [name, arg] = path.split('/');
  const v = views.includes(name) ? name : 'new';
  for (const x of views) $(`#v-${x}`).hidden = x !== v;
  $$('.subnav a').forEach((a) => { const on = a.dataset.nav === (v === 'job' ? 'jobs' : v); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'jobs') { loadJobs(); timer = setInterval(loadJobs, 3000); }
  if (v === 'job') openJob(arg);
  if (v === 'settings') { loadSettings(); timer = setInterval(refreshTelegram, 4000); }
  $$('.scroll').forEach((s) => { s.scrollTop = 0; });
}
window.addEventListener('hashchange', route);

// ───────── FORM: nhập liệu
function bindTabs() {
  const tabs = $$('#srcTabs button');
  const pick = (b) => {
    F.tab = b.dataset.t;
    tabs.forEach((x) => { x.setAttribute('aria-selected', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
    $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== F.tab; });
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => pick(b));
    b.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); } });
  });
  pick(tabs[0]);
}
function renderFiles() {
  const ul = $('#fileList'); ul.replaceChildren();
  for (const f of F.files) ul.append(h('li', {}, icon('file', 16), h('span', { class: 'nm', text: f.name }), h('span', { class: 'sz', text: fmtSize(f.size) }),
    h('button', { type: 'button', class: 'icon-btn', title: 'Bỏ file này', 'aria-label': `Bỏ ${f.name}`, onclick: () => { F.files = F.files.filter((x) => x !== f); renderFiles(); refresh(); } }, icon('x', 16))));
}
function addFiles(list) {
  const ok = /\.(pdf|docx?|pptx|xlsx|csv|txt|md|markdown|html?|jpe?g|png|webp|gif|bmp)$/i;
  for (const f of list) {
    if (!ok.test(f.name)) { toast(`Chưa nhận loại file: ${f.name}`, true); continue; }
    if (f.size > 300 * 1024 * 1024) { toast(`File quá 300 MB: ${f.name}`, true); continue; }
    F.files = [...F.files.filter((x) => x.name !== f.name), f];
  }
  renderFiles(); refresh();
}
function bindDrop() {
  const d = $('#drop'), inp = $('#fileIn');
  d.addEventListener('click', () => inp.click());
  d.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
  inp.addEventListener('change', () => { addFiles(inp.files); inp.value = ''; });
  for (const ev of ['dragenter', 'dragover']) d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) d.addEventListener(ev, (e) => { e.preventDefault(); d.classList.remove('over'); });
  d.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
}
function setLogo(file, savedName) {
  F.logoFile = file; F.logoSaved = savedName ?? '';
  if (F.logoUrl.startsWith('blob:')) URL.revokeObjectURL(F.logoUrl);
  F.logoUrl = file ? URL.createObjectURL(file) : savedName ? `/api/last-logo?name=${encodeURIComponent(savedName)}` : '';
  const prev = $('#logoPrev'); prev.replaceChildren(F.logoUrl ? h('img', { src: F.logoUrl, alt: 'Logo đã chọn' }) : h('span', { class: 'mute', text: 'Chưa có logo' }));
  $('#logoDel').hidden = !F.logoUrl;
  refresh();
}
function bindLogo() {
  $('#logoBtn').addEventListener('click', () => $('#logoIn').click());
  $('#logoIn').addEventListener('change', (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (!/\.(png|jpe?g|webp)$/i.test(f.name)) return toast('Logo phải là PNG, JPG hoặc WEBP.', true);
    if (f.size > 10 * 1024 * 1024) return toast('Logo quá 10 MB.', true);
    setLogo(f, '');
  });
  $('#logoDel').addEventListener('click', () => setLogo(null, ''));
  const pos = $('#pos');
  for (const p of meta.logoPositions) pos.append(h('button', { type: 'button', role: 'radio', 'data-p': p.id, 'aria-checked': 'false', title: p.label, onclick: () => { F.pos = p.id; markPos(); refresh(); }, text: POS_LABEL[p.id] ?? p.label }));
}
const markPos = () => $$('#pos button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.p === F.pos)));

function renderThemes() {
  const box = $('#themes'); box.replaceChildren();
  const card = (id, node) => { const b = h('button', { type: 'button', class: `th ${id === 'auto' ? 'auto' : ''}`, 'data-id': id, onclick: () => { F.theme = id; markTheme(); refresh(); } }, node); box.append(b); };
  card('auto', [h('div', { class: 'sp' }, icon('layout-grid', 20)), h('b', { text: 'Claude chọn' }), h('small', { text: 'Theo nội dung bài' })]);
  for (const t of meta.themes) card(t.id, [h('div', { class: `sp ${t.dark ? 'dark' : ''}` }, t.palette.slice(0, 5).map((c) => h('i', { style: `background:${c}` }))), h('b', { text: t.label.split(' — ')[0] }), h('small', { text: (t.label.split(' — ')[1] ?? '').slice(0, 48) })]);
  markTheme();
}
const markTheme = () => $$('#themes .th').forEach((b) => { const on = b.dataset.id === F.theme; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
function mountSelects() {
  const fonts = [{ value: '', label: 'Theo theme (mặc định)' }, ...meta.fonts.map((f) => ({ value: f.key, label: f.family }))];
  mountSelect($('#fHead'), { options: fonts }); mountSelect($('#fBody'), { options: fonts });
  mountSelect($('#aiModel')); mountSelect($('#aiEffort'));
  mountSelect($('#sModel')); mountSelect($('#sEffort'));
  fillAi();
}
function fillAi() {
  $('#aiModel').setOptions([{ value: '', label: `Theo thiết lập máy (${meta.settings.ai.model})` }, ...meta.models.map((x) => ({ value: x.id, label: x.label }))]);
  $('#aiEffort').setOptions([{ value: '', label: `Theo thiết lập máy (${meta.settings.ai.effort})` }, ...meta.efforts.map((x) => ({ value: x, label: x }))]);
}

function applyForm(f) {
  const d = { ...meta.defaults, ...f };
  const pm = d.pages?.mode ?? 'auto';
  $$('input[name=pm]').forEach((r) => { r.checked = r.value === pm; });
  $('#pcount').value = d.pages?.count ?? 20;
  F.theme = d.theme || 'auto'; F.pos = d.logo?.pos || 'top-right'; $('#logoOn').checked = d.logo?.use !== false;
  $('#fHead').value = d.fonts?.head ?? ''; $('#fBody').value = d.fonts?.body ?? '';
  $('#upper').checked = !!d.titleUpper; $('#progress').checked = d.showProgress !== false; $('#pageNo').checked = d.showPageNumber !== false;
  $('#accentOn').checked = !!d.accent; if (d.accent) $('#accent').value = d.accent;
  $('#web').checked = d.web !== false; $('#illusOn').checked = !!d.illustrations?.use && !!meta.codex; $('#illusMax').value = d.illustrations?.max ?? 4; $('#oPdf').checked = d.outputs?.pdf !== false; $('#oPptx').checked = d.outputs?.pptx !== false;
  $('#oDrive').checked = f.driveUpload ?? meta.settings.driveUpload;
  $('#aiModel').value = d.ai?.model ?? ''; $('#aiEffort').value = d.ai?.effort ?? '';
  if (meta.lastLogo) setLogo(null, meta.lastLogo);
  markPos(); markTheme(); refresh();
}

// ───────── FORM: thu thập + xem trước
const pm = () => $$('input[name=pm]').find((r) => r.checked)?.value ?? 'auto';
function collect() {
  const model = $('#aiModel').value, effort = $('#aiEffort').value;
  return {
    title: $('#title').value.trim(),
    sources: { paste: $('#paste').value, localPaths: lines($('#paths').value), links: lines($('#links').value), uploads: [] },
    logo: { file: F.logoFile ? F.logoFile.name : F.logoSaved, pos: F.pos, use: $('#logoOn').checked },
    pages: { mode: pm(), count: Math.round(+$('#pcount').value) || 20 },
    fonts: { head: $('#fHead').value, body: $('#fBody').value },
    titleUpper: $('#upper').checked, showProgress: $('#progress').checked, showPageNumber: $('#pageNo').checked,
    theme: F.theme, accent: $('#accentOn').checked ? $('#accent').value : '',
    web: $('#web').checked, notes: $('#notes').value.trim(),
    illustrations: { use: $('#illusOn').checked, max: Math.round(+$('#illusMax').value) || 4 },
    outputs: { html: true, pdf: $('#oPdf').checked, pptx: $('#oPptx').checked },
    driveUpload: $('#oDrive').checked,
    ai: model || effort ? { model: model || meta.settings.ai.model, effort: effort || meta.settings.ai.effort } : null,
  };
}
// Trả về danh sách lỗi {msg, focus}: focus là bộ chọn của control cần đưa con trỏ tới (MDS: tự focus vào trường lỗi đầu tiên)
function problems(s) {
  const out = [], srcField = { upload: '#drop', path: '#paths', paste: '#paste', link: '#links' }[F.tab];
  if (!F.files.length && !s.sources.paste.trim() && !s.sources.localPaths.length && !s.sources.links.length) out.push({ msg: 'Chưa có tài liệu gốc: tải file lên, nhập đường dẫn, dán nội dung hoặc nhập link tài liệu.', focus: srcField });
  if (s.pages.mode === 'count' && !(s.pages.count >= meta.pages.min && s.pages.count <= meta.pages.max)) out.push({ msg: `Số trang phải từ ${meta.pages.min} đến ${meta.pages.max}.`, focus: '#pcount' });
  for (const p of s.sources.localPaths) if (!/^([a-zA-Z]:[\\/]|\\\\|\/|~[\\/])/.test(p)) out.push({ msg: `Đường dẫn cần đầy đủ (ví dụ D:\\Tai-lieu\\bai.docx): ${p}`, focus: '#paths' });
  for (const l of s.sources.links) if (!/^https?:\/\/[^\s/@]+\.[^\s/@]+/i.test(l)) out.push({ msg: `Link tài liệu không đúng dạng (cần bắt đầu bằng http:// hoặc https://): ${l}`, focus: '#links' });
  if (s.illustrations.use && !(s.illustrations.max >= 1 && s.illustrations.max <= 8)) out.push({ msg: 'Số ảnh minh hoạ tối đa phải từ 1 đến 8.', focus: '#illusMax' });
  if (!meta.claude) out.push({ msg: 'Máy chưa có lệnh claude (Claude Code). Xem trang Kết nối và cài đặt → Kiểm tra máy.' });
  if (!meta.skill) out.push({ msg: 'Máy chưa có skill misa-html-deck. Xem trang Kết nối và cài đặt → Kiểm tra máy.' });
  return out;
}
function refresh() {
  const s = collect(), th = meta.themes.find((t) => t.id === s.theme);
  $$('.invalid').forEach((x) => x.classList.remove('invalid'));
  // xem trước
  const mini = $('#mini'), lg = $('#miniLogo');
  mini.classList.toggle('dark', !!th?.dark);
  $('#miniTitle').classList.toggle('up', s.titleUpper);
  const accent = s.accent || th?.palette?.[0] || '';
  mini.style.setProperty('--ac', accent);
  $('#miniPr i').style.background = accent; lg.style.background = F.logoUrl ? 'none' : accent;
  lg.className = `lg${F.logoUrl ? ' img' : ''}`;
  lg.replaceChildren(F.logoUrl ? h('img', { src: F.logoUrl, alt: '' }) : 'LOGO');
  lg.style.display = s.logo.use ? '' : 'none';
  // ảnh minh hoạ bằng Codex: cần máy có lệnh codex; chưa có thì khoá công tắc và nói rõ cách cài
  $('#illusOn').disabled = !meta.codex;
  if (!meta.codex) $('#illusNote').textContent = 'Máy này chưa có Codex CLI (không bắt buộc). Cài bằng "npm i -g @openai/codex" rồi chạy "codex login" một lần để dùng hạn mức tạo ảnh của Codex.';
  $('#illusBox').hidden = !s.illustrations.use;
  const lbox = $('#logoBox'); lbox.classList.toggle('off', !s.logo.use); lbox.inert = !s.logo.use;
  Object.assign(lg.style, { top: '', bottom: '', left: '', right: '', transform: '' });
  const [v, hz] = s.logo.pos.split('-');
  lg.style[v === 'top' ? 'top' : 'bottom'] = '6px';
  if (hz === 'left') lg.style.left = '8px'; else if (hz === 'right') lg.style.right = '8px'; else { lg.style.left = '50%'; lg.style.transform = 'translateX(-50%)'; }
  $('#miniPr').style.display = s.showProgress ? '' : 'none';
  $('#miniNo').style.display = s.showPageNumber ? '' : 'none';
  $('#miniNo').textContent = s.pages.mode === 'count' ? `07 / ${s.pages.count}` : '07 / …';
  // tóm tắt
  const nSrc = F.files.length + (s.sources.paste.trim() ? 1 : 0) + s.sources.localPaths.length + s.sources.links.length;
  const rows = [['Tài liệu', nSrc ? `${nSrc} nguồn` : 'chưa có'], ['Số trang', s.pages.mode === 'keep' ? 'giữ nguyên bản gốc' : s.pages.mode === 'count' ? `${s.pages.count} trang` : 'Claude tự quyết'],
    ['Theme', s.theme === 'auto' ? 'Claude chọn' : (th?.label ?? s.theme).split(' — ')[0]], ['Logo', s.logo.use && F.logoUrl ? POS_LABEL[s.logo.pos] : 'không dùng'],
    ['Tiêu đề viết hoa', s.titleUpper ? 'có' : 'không'], ['Tiến trình · số trang', `${s.showProgress ? 'có' : 'không'} · ${s.showPageNumber ? 'có' : 'không'}`],
    ['Ảnh minh hoạ', s.illustrations.use ? `Codex vẽ, tối đa ${s.illustrations.max}` : 'không'],
    ['Xuất', ['HTML', s.outputs.pdf && 'PDF', s.outputs.pptx && 'PPTX'].filter(Boolean).join(', ')]];
  $('#sum').replaceChildren(...rows.map(([a, b]) => h('li', {}, h('span', { text: a }), h('span', { text: b }))));
  // huy hiệu tab
  const set = (id, n) => { $(id).textContent = n ? String(n) : ''; };
  set('#bUpload', F.files.length); set('#bPath', s.sources.localPaths.length); set('#bPaste', s.sources.paste.trim() ? 1 : 0); set('#bLink', s.sources.links.length);
  $('#pasteCount').textContent = s.sources.paste ? `${s.sources.paste.length.toLocaleString('vi-VN')} ký tự` : '';
}
const formDirty = () => { const s = collect(); return !!(F.files.length || s.sources.paste.trim() || s.sources.localPaths.length || s.sources.links.length || s.title || s.notes); };
function clearForm() {
  F.files = []; renderFiles(); for (const id of ['#paste', '#paths', '#links', '#title', '#notes']) $(id).value = '';
  refresh();
}

async function submit() {
  const spec = collect(), errs = problems(spec);
  const box = $('#err'); box.hidden = !errs.length;
  box.replaceChildren(icon('alert-circle', 16), h('div', {}, errs.map((e) => h('div', { text: e.msg }))));
  if (errs.length) {
    const first = errs.find((e) => e.focus);
    if (first) { const el = $(first.focus); el?.classList.add('invalid'); el?.focus(); }
    box.scrollIntoView({ block: 'nearest' });
    return;
  }
  const go = $('#go'); setBusy(go, true, 'Đang tạo việc…');
  let id = null;
  try {
    ({ id } = await api('POST', '/api/jobs', { spec, source: 'web', start: false }));
    let i = 0;
    for (const f of F.files) {
      go.lastChild.textContent = `Đang tải lên ${++i}/${F.files.length}: ${f.name}`;
      const r = await fetch(`/api/jobs/${id}/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'x-xslide': '1', 'content-type': 'application/octet-stream' }, body: f });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Tải lên lỗi ${r.status}`);
    }
    if (F.logoFile) {
      go.lastChild.textContent = 'Đang tải logo…';
      const r = await fetch(`/api/jobs/${id}/logo?name=${encodeURIComponent(F.logoFile.name)}`, { method: 'POST', headers: { 'x-xslide': '1', 'content-type': 'application/octet-stream' }, body: F.logoFile });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Tải logo lỗi ${r.status}`);
      const j = await r.json(); F.logoSaved = j.name; F.logoFile = null;
    }
    go.lastChild.textContent = 'Đang xếp hàng…';
    await api('POST', `/api/jobs/${id}/start`);
    clearForm(); box.hidden = true;
    location.hash = `#/job/${id}`;
  } catch (e) {
    if (id) await api('DELETE', `/api/jobs/${id}`).catch(() => {});
    box.hidden = false; box.replaceChildren(icon('alert-circle', 16), h('div', { text: e.message }));
    toast(e.message, true);
  } finally { setBusy(go, false); refresh(); }
}

// ───────── DANH SÁCH VIỆC (bảng MDS: header neutral-200, hàng 2 dòng 56px)
async function loadJobs() {
  let r; try { r = await api('GET', '/api/jobs'); } catch (e) { return; }
  const list = $('#jobList');
  const active = r.jobs.filter((j) => ['queued', 'running'].includes(j.state)).length;
  $('#navCount').textContent = active ? String(active) : '';
  if (!r.jobs.length) return list.replaceChildren(h('section', { class: 'card' }, emptyState({ title: 'Chưa có việc nào', description: 'Tạo bài trình chiếu đầu tiên từ tài liệu gốc của bạn.', actions: [button('Tạo slide mới', { variant: 'primary', icon: 'plus', onClick: () => { location.hash = '#/new'; } })] })));
  const head = h('tr', {}, ['Tên bài', 'Nguồn', 'Trạng thái', 'Tiến độ', 'Tạo lúc'].map((t) => h('th', { text: t })));
  const rows = r.jobs.map((j) => {
    const open = () => { location.hash = `#/job/${j.id}`; };
    const busy = j.state === 'running' || j.state === 'queued';
    return h('tr', { onclick: open },
      h('td', {}, h('a', { class: 'c-nm', href: `#/job/${j.id}`, onclick: (e) => e.stopPropagation(), text: j.title || '(chưa có tên)' }), h('span', { class: 'c-sub', text: `${j.slides ? `${j.slides} trang` : ''}${busy ? `${j.slides ? ' · ' : ''}${j.stepLabel ?? ''}` : ''}` || '—' })),
      h('td', { text: sourceText(j) }),
      h('td', {}, stateTag(j)),
      h('td', {}, j.state === 'running' ? progress(j.progress ?? 0, `${j.progress ?? 0}%`) : j.state === 'done' ? '100%' : '—'),
      h('td', { text: fmtTime(j.createdAt) }));
  });
  const table = h('table', { class: 'mds-table' }, h('colgroup', {}, ...['34%', '14%', '14%', '18%', '20%'].map((w) => h('col', { style: `width:${w}` }))), h('thead', {}, head), h('tbody', {}, rows));
  list.replaceChildren(h('section', { class: 'card mds-table-card' }, table));
}

// ───────── CHI TIẾT MỘT VIỆC (nút thao tác ghim góc trên bên phải: phụ → Primary → More)
let cur = { id: null, logAt: 0, log: null, sig: '' };
async function openJob(id) {
  const body = $('#jobBody');
  if (cur.id !== id) { cur = { id, logAt: 0, log: h('pre', { class: 'log', text: '' }), sig: '' }; $('#jobHead').replaceChildren(h('div', { class: 'ph-title' }, h('h1', { text: 'Chi tiết việc' }))); body.replaceChildren(h('p', { class: 'mute', text: 'Đang tải…' })); }
  const tick = async () => {
    if (cur.id !== id) return;
    let j; try { j = await api('GET', `/api/jobs/${id}`); } catch (e) { body.replaceChildren(h('section', { class: 'card' }, emptyState({ title: 'Không mở được việc này', description: e.message, actions: [button('Về danh sách', { variant: 'neutral', onClick: () => { location.hash = '#/jobs'; } })] }))); $('#jobHead').replaceChildren(h('div', { class: 'ph-title' }, h('h1', { text: 'Chi tiết việc' }))); clearInterval(timer); return; }
    try { const l = await api('GET', `/api/jobs/${id}/log?from=${cur.logAt}`); if (l.text) { const stick = cur.log.scrollTop + cur.log.clientHeight >= cur.log.scrollHeight - 30; cur.log.textContent += l.text; cur.logAt = l.next; if (stick) cur.log.scrollTop = cur.log.scrollHeight; } } catch { /* chưa có log */ }
    const sig = [j.state, j.progress, j.stepLabel, j.position, j.error, (j.warnings ?? []).length, j.title].join('|');
    if (sig !== cur.sig) { cur.sig = sig; renderJob(j); }
    if (!['queued', 'running'].includes(j.state)) { clearInterval(timer); timer = null; }
  };
  await tick();
  if (!timer) timer = setInterval(tick, 1500);
}
function jobActions(j, o, running) {
  const dl = ['pdf', 'pptx', 'html'].filter((k) => o[k]);
  const acts = [], more = [];
  const kind = (k) => button(`Tải ${k.toUpperCase()}`, { href: `/api/jobs/${j.id}/file?kind=${k}`, icon: 'download' });
  if (j.state === 'done') {
    if (j.drive?.folderLink) acts.push(button('Mở trên Google Drive', { href: j.drive.folderLink, icon: 'external-link' }));
    acts.push(button('Mở thư mục', { icon: 'folder', onClick: () => api('POST', `/api/jobs/${j.id}/open`).catch((e) => toast(e.message, true)) }));
    dl.slice(1).reverse().forEach((k) => acts.push(kind(k)));
    if (dl[0]) { const b = kind(dl[0]); b.className = 'mds-btn primary'; acts.push(b); }
    more.push({ label: 'Làm lại từ đầu', icon: 'refresh', onClick: () => act(j.id, 'retry', 'Đã xếp hàng chạy lại.') });
  } else if (running) {
    acts.push(button('Huỷ việc', { onClick: async () => { if (await confirmDialog({ title: 'Huỷ việc này?', message: 'Việc đang chạy sẽ dừng lại. Bạn có thể bấm “Thử lại” để chạy lại từ đầu.', confirmText: 'Huỷ việc', cancelText: 'Giữ lại', danger: true })) act(j.id, 'cancel', 'Đã huỷ.'); } }));
  } else if (j.state === 'draft') {
    acts.push(button('Bắt đầu', { variant: 'primary', onClick: () => act(j.id, 'start', 'Đã xếp hàng.') }));
  } else {   // error | cancelled
    acts.push(button('Thử lại', { variant: 'primary', icon: 'refresh', onClick: () => act(j.id, 'retry', 'Đã xếp hàng chạy lại.') }));
  }
  if (!running) { if (more.length) more.push({ sep: true }); more.push({ label: 'Xoá việc', icon: 'trash', danger: true, onClick: async () => {
    if (!await confirmDialog({ title: 'Xoá việc này?', message: 'File kết quả đã xuất vẫn còn trong thư mục lưu. Thao tác này không hoàn tác được.', confirmText: 'Xoá', cancelText: 'Hủy', danger: true })) return;
    try { await api('DELETE', `/api/jobs/${j.id}`); location.hash = '#/jobs'; toast('Đã xoá việc.'); } catch (e) { toast(e.message, true); } } }); }
  if (more.length) {
    const mb = h('button', { type: 'button', class: 'mds-btn icon', 'aria-label': 'Khác', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-tip': 'Khác', style: 'position:relative' }, icon('dots', 16));
    mb.addEventListener('click', () => (mb.getAttribute('aria-expanded') === 'true' ? closePopover() : menu(mb, more)));
    acts.push(mb);
  }
  return acts;
}
function renderJob(j) {
  const s = j.spec ?? {}, o = j.outputs ?? {};
  const running = ['queued', 'running'].includes(j.state);
  const stepIdx = Math.max(0, j.stepIndex ?? -1);
  $('#jobHead').replaceChildren(
    h('a', { class: 'mds-btn ghost', href: '#/jobs', style: 'min-width:0;padding:0 8px', 'aria-label': 'Tất cả việc', title: 'Tất cả việc' }, icon('arrow-left', 16)),
    h('div', { class: 'ph-title' }, h('div', { class: 'inline' }, h('h1', { text: j.title || 'Slide mới' }), stateTag(j)), h('p', { text: `Mã việc ${j.id} · ${fmtTime(j.createdAt)} · ${sourceText(j)}` })),
    h('div', { class: 'ph-actions' }, jobActions(j, o, running)));
  const status = h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { text: 'Tiến trình' })),
    running ? [progress(j.progress ?? 0, `${j.progress ?? 0}%`), h('div', { class: 'small mute', style: 'margin-top:4px', text: j.stepLabel ?? '' }),
      h('div', { class: 'steps' }, meta.steps.map((st, i) => h('span', { class: j.state === 'running' && i === stepIdx ? 'cur' : j.state === 'running' && i < stepIdx ? 'did' : '', text: st.label })))] : null,
    j.state === 'error' ? alertBox('danger', j.error || 'Việc gặp lỗi.') : null,
    (j.warnings ?? []).length ? alertBox('warning', h('b', { text: 'Cần xem lại:' }), h('ul', {}, j.warnings.map((w) => h('li', { text: w })))) : null,
    j.state === 'done' ? alertBox('success', `Xong lúc ${fmtTime(j.finishedAt)}${j.slides ? ` · ${j.slides} trang` : ''}${j.theme ? ` · theme ${j.theme}` : ''}.`) : null,
    !running && j.state !== 'done' && j.state !== 'error' ? h('p', { class: 'mute', style: 'margin:0', text: j.state === 'draft' ? 'Bản nháp chưa chạy. Bấm “Bắt đầu” để xếp hàng.' : 'Việc đã dừng.' }) : null);
  const info = h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { text: 'Thiết lập của việc này' })), h('dl', { class: 'kv' },
    ...[['Nguồn', `${(j.uploads ?? []).length ? `${j.uploads.length} file tải lên` : ''}${(s.sources?.localPaths ?? []).length ? ` · ${s.sources.localPaths.length} đường dẫn` : ''}${((s.sources?.links ?? s.sources?.driveLinks) ?? []).length ? ` · ${(s.sources.links ?? s.sources.driveLinks).length} link tài liệu` : ''}${s.sources?.paste ? ' · nội dung dán' : ''}`.replace(/^ · /, '') || '—'],
      ['Số trang', s.pages?.mode === 'count' ? `${s.pages.count} trang` : s.pages?.mode === 'keep' ? 'giữ nguyên bản gốc' : 'Claude tự quyết'], ['Theme', s.theme === 'auto' ? 'Claude chọn' : s.theme],
      ['Font', s.fonts?.head || s.fonts?.body ? `${s.fonts.head || 'theo theme'} / ${s.fonts.body || 'theo theme'}` : 'theo theme'], ['Logo', s.logo?.file && s.logo.use !== false ? `${s.logo.file} (${POS_LABEL[s.logo.pos]})` : s.logo?.file ? 'đã tắt (không dùng trong bài)' : 'không dùng'],
      ['Tiêu đề viết hoa', s.titleUpper ? 'có' : 'không'], ['Tiến trình · số trang', `${s.showProgress ? 'có' : 'không'} · ${s.showPageNumber ? 'có' : 'không'}`], ['Ảnh minh hoạ', s.illustrations?.use ? `Codex vẽ, tối đa ${s.illustrations.max}` : 'không'], ['Thư mục kết quả', o.dir || '—']]
      .flatMap(([a, b]) => [h('dt', { text: a }), h('dd', { text: b })])));
  const parts = [status];
  if (j.state === 'done' || (j.stepIndex ?? 0) >= 3) parts.push(h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { text: 'Ảnh xem nhanh các trang' })), h('img', { class: 'sheet', src: `/api/jobs/${j.id}/sheet?t=${j.finishedAt ?? j.progress}`, alt: 'Ảnh lưới các trang', onerror: (e) => { e.target.closest('.card').remove(); } })));
  parts.push(h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', { text: 'Nhật ký' })), cur.log), info);
  $('#jobBody').replaceChildren(...parts);
}
async function act(id, what, msg) { try { await api('POST', `/api/jobs/${id}/${what}`); toast(msg); cur.sig = ''; cur.logAt = 0; cur.log.textContent = ''; openJob(id); } catch (e) { toast(e.message, true); } }

// ───────── KẾT NỐI VÀ CÀI ĐẶT
async function loadSettings() {
  $('#selfUrl').textContent = `http://localhost:${meta.port}`;
  const s = await api('GET', '/api/settings');
  $('#sOut').value = s.outputDir; $('#sKeep').value = s.keepJobs; $('#sDrive').checked = s.driveUpload;
  $('#sModel').setOptions(meta.models.map((m) => ({ value: m.id, label: m.label })), s.ai.model);
  $('#sEffort').setOptions(meta.efforts.map((x) => ({ value: x, label: x })), s.ai.effort);
  loadDoctor(); loadAutostart(); refreshTelegram(true); loadDrive();
}
async function loadDoctor() {
  const box = $('#doctor'); box.replaceChildren(h('span', { class: 'mute', text: 'Đang kiểm tra…' }));
  try { const c = await api('GET', '/api/doctor'); box.replaceChildren(...c.map((x) => h('div', { class: 'chk' }, x.ok ? (() => { const s = icon('circle-check', 16); s.style.color = 'var(--mds-success)'; return s; })() : x.optional ? (() => { const s = icon('info-circle', 16); s.style.color = 'var(--mds-text-secondary)'; return s; })() : (() => { const s = icon('circle-x', 16); s.style.color = 'var(--mds-danger)'; return s; })(), h('div', {}, h('b', { text: x.label }), h('div', { class: 'small mute', text: x.detail }), x.ok ? null : h('div', { class: x.optional ? 'small mute' : 'small bad-text', text: `→ ${x.fix}` }))))); } catch (e) { box.textContent = e.message; }
}
async function loadAutostart() {
  try {
    const a = await api('GET', '/api/autostart');
    const supported = a.supported, boot = a.boot ?? {};
    $('#asLogin').checked = !!a.on; $('#asLogin').disabled = !supported;
    $('#asLoginNote').textContent = supported ? 'Không cần quyền quản trị.' : a.why;
    $('#asBoot').checked = !!boot.on; $('#asBoot').disabled = !boot.supported;
    $('#asBootNote').textContent = boot.supported ? (boot.on ? `Đang bật (${boot.state}${boot.here ? '' : ', trỏ tới bản cài khác'}). Chạy ngay khi bật máy, không cần đăng nhập.` : 'Không cần đăng nhập profile. Windows sẽ hỏi quyền quản trị (UAC) một lần.') : 'Chỉ có trên Windows.';
    $('#asLog').textContent = `Nhật ký: ${boot.on ? boot.log : a.log}`;
  } catch (e) { $('#asLog').textContent = e.message; }
}
const swRow = (title, note, input) => h('label', { class: 'sw-row' }, h('span', { class: 'sw-t' }, h('b', { text: title }), h('span', { text: note })), h('span', { class: 'mds-switch' }, input, h('i')));
async function refreshTelegram(force) {
  if (!force && $('#v-settings').hidden) return;
  let t; try { t = await api('GET', '/api/telegram'); } catch { return; }
  const box = $('#tgBox');
  if (!force && box.dataset.sig === JSON.stringify(t)) return;
  box.dataset.sig = JSON.stringify(t);
  const reload = () => refreshTelegram(true);
  const call = (m, body, ok) => async () => { try { await api(m, '/api/telegram', body); if (ok) toast(ok); } catch (e) { toast(e.message, true); } reload(); };
  if (!t.configured) {
    const inp = h('input', { type: 'password', class: 'mds-input', placeholder: '123456789:ABC… (mã bot do @BotFather cấp)', autocomplete: 'off', 'aria-label': 'Mã bot Telegram' });
    box.replaceChildren(h('ol', { class: 'steps-list' }, h('li', { text: 'Mở Telegram, tìm @BotFather, gửi /newbot, đặt tên và tên đăng nhập cho bot.' }), h('li', { text: 'Chép mã bot (token) BotFather trả về và dán vào ô dưới.' }), h('li', { text: 'Gửi /start kèm mã 6 số cho bot của bạn để liên kết.' })), inp,
      h('div', { class: 'btns end' }, button('Kết nối bot', { variant: 'primary', onClick: async (e) => { const b = e.currentTarget; setBusy(b, true); try { await api('PUT', '/api/telegram', { token: inp.value }); toast('Đã nhận mã bot.'); } catch (x) { toast(x.message, true); } reload(); } })));
  } else if (!t.linked) {
    box.replaceChildren(h('p', { style: 'margin:0 0 8px' }, 'Bot ', h('b', { text: `@${t.bot}` }), ' đã sẵn sàng. Mở bot trong Telegram và gửi tin:'), h('div', { class: 'code-big', text: `/start ${t.code}` }),
      t.error ? h('p', { class: 'field-err', text: t.error }) : h('p', { class: 'hint', text: 'Trang tự cập nhật khi liên kết xong.' }),
      h('div', { class: 'btns end' }, button('Gỡ bot này', { variant: 'ghost', cls: 'danger-text', onClick: async () => { if (await confirmDialog({ title: 'Gỡ bot khỏi máy này?', message: 'Mã bot sẽ bị xoá khỏi máy. Bạn có thể nhập lại sau.', confirmText: 'Gỡ bot', danger: true })) call('DELETE')(); } })));
  } else {
    const sw = (key, title, note) => swRow(title, note, h('input', { type: 'checkbox', role: 'switch', checked: t.notify[key], onchange: (e) => call('PUT', { notify: { [key]: e.target.checked } })() }));
    box.replaceChildren(h('p', { style: 'margin:0' }, h('span', { class: 'dot on' }), ' Đã liên kết với ', h('b', { text: t.chatName }), ` qua @${t.bot}`), t.error ? h('p', { class: 'field-err', text: t.error }) : null,
      h('div', { class: 'sw-list' }, sw('done', 'Báo khi slide xong', 'Gửi PDF và PPTX về điện thoại.'), sw('error', 'Báo khi lỗi', 'Kèm nguyên nhân.'), sw('boot', 'Báo khi máy khởi động', 'Biết xưởng đã sẵn sàng sau khi bật máy.')),
      h('p', { class: 'hint', text: 'Gửi file Word/PDF/PowerPoint/HTML, link tài liệu hoặc đoạn nội dung dài cho bot để tạo slide. Lệnh: /giup /trangthai /danhsach /lay /huy.' }),
      h('div', { class: 'btns end' }, button('Gửi tin thử', { onClick: async () => { try { await api('POST', '/api/telegram/test'); toast('Đã gửi tin thử.'); } catch (e) { toast(e.message, true); } } }),
        button('Huỷ liên kết', { onClick: async () => { await api('POST', '/api/telegram/unlink'); reload(); } }),
        button('Gỡ bot', { variant: 'ghost', cls: 'danger-text', onClick: async () => { if (await confirmDialog({ title: 'Gỡ bot khỏi máy này?', message: 'Mã bot và liên kết sẽ bị xoá khỏi máy.', confirmText: 'Gỡ bot', danger: true })) call('DELETE')(); } })));
  }
}
async function loadDrive() {
  const box = $('#gdBox'); let d; try { d = await api('GET', '/api/drive'); } catch (e) { return box.replaceChildren(h('div', { class: 'field-err', text: e.message })); }
  const sw = h('input', { type: 'checkbox', id: 'gdRead', checked: true });
  const connect = async () => { try { const r = await api('POST', '/api/drive/connect', { read: sw.checked }); location.href = r.url; } catch (e) { toast(e.message, true); } };
  if (!d.configured) {
    const ta = h('textarea', { class: 'mds-textarea', rows: 5, placeholder: 'Dán nguyên nội dung file client_secret_….json', 'aria-label': 'Nội dung OAuth client JSON' });
    box.replaceChildren(h('ol', { class: 'steps-list' }, h('li', { text: 'Vào console.cloud.google.com, tạo dự án, bật Google Drive API.' }), h('li', { text: 'Màn hình đồng ý OAuth: loại External, thêm chính bạn vào danh sách người dùng thử.' }), h('li', { text: 'Thông tin xác thực → Tạo OAuth client ID, loại "Desktop app", tải file JSON.' }), h('li', { text: 'Dán nội dung file JSON vào ô dưới.' })), ta,
      h('div', { class: 'btns end' }, button('Lưu OAuth client', { variant: 'primary', onClick: async () => { try { await api('PUT', '/api/drive/client', { json: ta.value }); toast('Đã lưu OAuth client.'); loadDrive(); } catch (e) { toast(e.message, true); } } })));
  } else if (!d.connected) {
    box.replaceChildren(h('p', { style: 'margin:0 0 8px', text: 'Đã có OAuth client. Bấm kết nối rồi đăng nhập tài khoản Google.' }), h('label', { class: 'mds-check' }, sw, h('i'), h('span', { text: 'Cho phép đọc file trên Drive (để lấy tài liệu gốc từ link Google Docs/Drive)' })),
      h('div', { class: 'btns end' }, button('Gỡ OAuth client', { variant: 'ghost', cls: 'danger-text', onClick: async () => { await api('DELETE', '/api/drive/client'); loadDrive(); } }), button('Kết nối Google Drive', { variant: 'primary', onClick: connect })));
  } else {
    box.replaceChildren(h('p', { style: 'margin:0' }, h('span', { class: 'dot on' }), ' Đã kết nối', d.account ? ` với ${d.account}` : '', `. Kết quả lưu vào thư mục "${d.root}" trên Drive của bạn.`),
      h('p', { class: 'hint', text: d.canRead ? 'Đọc được tài liệu từ link Google Docs/Drive.' : 'Chưa có quyền đọc file trên Drive: bấm "Cấp quyền đọc" nếu muốn lấy tài liệu gốc từ link.' }),
      h('div', { class: 'btns end' }, d.canRead ? null : button('Cấp quyền đọc', { onClick: async () => { sw.checked = true; await connect(); } }), button('Ngắt kết nối', { onClick: async () => { await api('POST', '/api/drive/disconnect'); loadDrive(); } })));
  }
  const q = new URLSearchParams((location.hash.split('?')[1] ?? ''));
  if (q.get('drive') === 'ok') { toast('Đã kết nối Google Drive.'); history.replaceState(null, '', '#/settings'); }
  if (q.get('drive_err')) { toast(q.get('drive_err'), true); history.replaceState(null, '', '#/settings'); }
  $('#driveSw').textContent = d.connected ? `Vào thư mục "${d.root}" trên Drive.` : 'Cần kết nối Google Drive ở trang Kết nối và cài đặt.';
  setLinkHint(d);
}
const setLinkHint = (d) => { $('#linkHint').textContent = d?.canRead ? 'Link Google: đã kết nối Drive nên đọc được cả file riêng tư của bạn.' : 'Link Google phải ở chế độ "Bất kỳ ai có đường liên kết", hoặc bạn kết nối Drive (có quyền đọc) ở trang Kết nối và cài đặt.'; };

function bindSettings() {
  $('#sSave').addEventListener('click', async (e) => {
    const b = e.currentTarget; setBusy(b, true);
    try { meta.settings = await api('PUT', '/api/settings', { outputDir: $('#sOut').value.trim(), ai: { model: $('#sModel').value, effort: $('#sEffort').value }, keepJobs: +$('#sKeep').value, driveUpload: $('#sDrive').checked }); fillAi(); toast('Đã lưu thiết lập.'); }
    catch (x) { toast(x.message, true); } finally { setBusy(b, false); }
  });
  $('#openOut').addEventListener('click', async () => { try { const j = (await api('GET', '/api/jobs')).jobs.find((x) => x.outputs?.dir); if (!j) return toast('Chưa có kết quả nào.', true); await api('POST', `/api/jobs/${j.id}/open`); } catch (e) { toast(e.message, true); } });
  $('#doctorBtn').addEventListener('click', loadDoctor);
  $('#asLogin').addEventListener('change', async (e) => { try { await api('PUT', '/api/autostart', { on: e.target.checked }); toast(e.target.checked ? 'Đã bật tự mở khi đăng nhập.' : 'Đã tắt.'); } catch (x) { toast(x.message, true); } loadAutostart(); });
  $('#asBoot').addEventListener('change', async (e) => {
    const on = e.target.checked; e.target.disabled = true;
    mdsToast(on ? 'Windows sắp hỏi quyền quản trị (UAC) — hãy bấm Có.' : 'Windows sắp hỏi quyền quản trị (UAC).', 'info');
    try { await api('PUT', '/api/autostart/boot', { on }); toast(on ? 'Đã bật chạy khi bật máy.' : 'Đã tắt chạy khi bật máy.'); } catch (x) { toast(x.message, true); }
    loadAutostart();
  });
}

// ───────── HEADER: trạng thái kết nối, app switcher, dialog Thiết lập màu sắc và hiển thị
async function topState() {
  try {
    const t = await api('GET', '/api/telegram'), d = await api('GET', '/api/drive');
    const item = (ok, text, tip) => h('a', { class: 'hd-chip', href: '#/settings', 'data-tip': tip, style: 'position:relative' }, h('i', { class: `dot ${ok ? 'on' : 'off'}` }), text);
    $('#topState').replaceChildren(item(meta.claude, 'Claude', meta.claude ? 'Claude Code: sẵn sàng' : 'Chưa có lệnh claude'), item(meta.skill, 'Skill', meta.skill ? 'Skill misa-html-deck: sẵn sàng' : 'Chưa cài skill misa-html-deck'),
      item(t.linked, 'Telegram', t.linked ? 'Telegram: đã liên kết' : 'Telegram: chưa liên kết'), item(d.connected, 'Drive', d.connected ? 'Google Drive: đã kết nối' : 'Google Drive: chưa kết nối'));
  } catch { /* bỏ qua */ }
}
function bindHeader() {
  const sw = $('#switcher');
  sw.addEventListener('click', () => {
    if (sw.getAttribute('aria-expanded') === 'true') return closePopover();
    const box = h('div', { style: 'min-width:260px;padding:4px 0' }, h('div', { class: 'none', style: 'padding:4px 12px', text: 'Ứng dụng' }),
      h('a', { class: 'opt', href: '#/new', style: 'text-decoration:none;color:inherit' }, h('span', { class: 't', style: 'font-weight:600', text: 'Xưởng slide' }), tag('Đang mở', 'brand')));
    popover(sw, box, {});
  });
  $('#hdSettings').addEventListener('click', openSettingsDialog);
}
function openSettingsDialog() {
  let mode = currentHeaderMode(), theme = currentTheme(), dens = currentDensity(), tab = 'color';
  const body = h('div');
  const radio = (name, value, label, desc, checked, onPick) => h('label', { class: 'mds-radio' }, h('input', { type: 'radio', name, value, checked, onchange: () => onPick(value) }), h('i'), h('span', { class: 'rt' }, h('b', { text: label }), desc ? h('span', { text: desc }) : null));
  const draw = () => {
    const tabs = h('div', { class: 'mds-tabs', role: 'tablist' }, [['color', 'Thiết lập màu sắc'], ['display', 'Thiết lập hiển thị']].map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; draw(); } }, label)));
    let pane;
    if (tab === 'color') {
      pane = h('div', {}, h('div', { class: 'lbl', text: 'Giao diện' }), h('div', { class: 'inline', style: 'gap:16px' },
        radio('hdrmode', 'brand', 'Màu sắc', '', mode === 'brand', (v) => { mode = v; draw(); }), radio('hdrmode', 'light', 'Sáng', '', mode === 'light', (v) => { mode = v; draw(); })),
        h('div', { class: 'lbl', style: 'margin-top:16px', text: 'Tone màu' }),
        h('div', { class: 'sw-themes', role: 'radiogroup', 'aria-label': 'Tone màu' }, THEME_LIST.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(theme === t.id), title: t.label, 'aria-label': t.label, style: `background:${t.gradient ?? t.main}`, onclick: () => { theme = t.id; draw(); } }, theme === t.id ? icon('check', 20) : null))),
        h('p', { class: 'hint', text: THEME_LIST.find((t) => t.id === theme)?.label ?? '' }),
        (() => { const t = THEME_LIST.find((x) => x.id === theme) ?? THEME_LIST[0]; return h('div', { class: 'pv', style: `--pv-main:${t.main}`, 'aria-hidden': 'true' },
          h('div', { class: `ph${mode === 'light' ? ' light' : ''}`, style: mode === 'light' ? '' : `background:${t.gradient ?? t.main}` }, h('i'), 'Xưởng slide'), h('div', { class: 'pn' }, h('b', { text: 'Tạo slide' }), h('span', { text: 'Việc của tôi' })), h('div', { class: 'pb' }, h('div'), h('div'))); })());
    } else {
      pane = h('div', { class: 'density-list', role: 'radiogroup', 'aria-label': 'Mật độ hiển thị' }, DENSITY_LIST.map((d) => radio('density', d.id, d.label, d.description, dens === d.id, (v) => { dens = v; })));
    }
    body.replaceChildren(tabs, pane);
  };
  draw();
  dialog({ title: 'Thiết lập màu sắc và hiển thị', top: true, body, buttons: [{ label: 'Hủy', variant: 'neutral' }, { label: 'Lưu', variant: 'primary', onClick: () => { applyTheme(theme); applyHeaderMode(mode); applyDensity(dens); toast('Đã lưu thiết lập hiển thị.'); } }] });
}

// ───────── khởi động
async function init() {
  hydrateIcons();
  applyHeaderMode(currentHeaderMode());
  try { meta = await api('GET', '/api/meta'); } catch (e) { $('#views').prepend(h('div', { class: 'scroll' }, alertBox('danger', `Không nối được máy chủ: ${e.message}`))); return; }
  bindTabs(); bindDrop(); bindLogo(); bindSettings(); bindHeader(); renderThemes(); mountSelects();
  $('#f').addEventListener('input', refresh); $('#f').addEventListener('change', refresh);
  $('#f').addEventListener('submit', (e) => e.preventDefault());
  document.addEventListener('focusin', (e) => { if (e.target.matches?.('input.mds-input:not([type=password])')) e.target.select(); });   // MDS: input focus tự chọn hết nội dung
  $('#pcount').addEventListener('input', () => { $$('input[name=pm]').forEach((r) => { r.checked = r.value === 'count'; }); });   // gõ số trang = chọn "số trang mong muốn"
  $('#go').addEventListener('click', submit);
  $('#cancelNew').addEventListener('click', async () => {
    if (formDirty() && !await confirmDialog({ title: 'Bỏ nội dung đang nhập?', message: 'Tài liệu và thiết lập bạn vừa nhập sẽ bị xoá, chưa tạo việc nào.', confirmText: 'Bỏ nội dung', cancelText: 'Tiếp tục nhập', danger: true })) return;
    clearForm(); location.hash = '#/jobs';
  });
  $('#newFromList').addEventListener('click', () => { location.hash = '#/new'; });
  applyForm(meta.form ?? {});
  setLinkHint(null); api('GET', '/api/drive').then(setLinkHint).catch(() => {});
  topState(); setInterval(topState, 20000);
  route();
}
init();
