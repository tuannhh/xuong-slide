// Giao diện Xưởng slide: form tạo slide, danh sách/chi tiết việc, thiết lập (Drive, Telegram, tự khởi động).
// Mọi chữ hiển thị đều đi qua textContent (không innerHTML) — dữ liệu từ tài liệu/Telegram không thể chèn mã vào trang.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
};
const api = async (method, url, body) => {
  const r = await fetch(url, { method, headers: { 'x-xslide': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Lỗi ${r.status}`);
  return j;
};
const toast = (msg, bad = false) => { const t = h('div', { class: bad ? 'bad' : '', text: msg }); $('#toast').append(t); setTimeout(() => t.remove(), bad ? 7000 : 3500); };
const fmtSize = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fmtTime = (t) => (t ? new Date(t).toLocaleString('vi-VN') : '');
const lines = (s) => String(s).split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const STATE = { draft: 'Bản nháp', queued: 'Đang chờ', running: 'Đang chạy', done: 'Xong', error: 'Lỗi', cancelled: 'Đã huỷ' };
const POS_LABEL = { 'top-left': 'Trên – trái', 'top-center': 'Trên – giữa', 'top-right': 'Trên – phải', 'bottom-left': 'Dưới – trái', 'bottom-center': 'Dưới – giữa', 'bottom-right': 'Dưới – phải' };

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
  $$('nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === (v === 'job' ? 'jobs' : v)));
  if (v === 'jobs') { loadJobs(); timer = setInterval(loadJobs, 3000); }
  if (v === 'job') openJob(arg);
  if (v === 'settings') { loadSettings(); timer = setInterval(refreshTelegram, 4000); }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

// ───────── FORM: nhập liệu
function bindTabs() {
  $$('#srcTabs button').forEach((b) => b.addEventListener('click', () => {
    F.tab = b.dataset.t;
    $$('#srcTabs button').forEach((x) => x.classList.toggle('on', x === b));
    $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== F.tab; });
  }));
}
function renderFiles() {
  const ul = $('#fileList'); ul.replaceChildren();
  for (const f of F.files) ul.append(h('li', {}, h('span', { class: 'nm', text: f.name }), h('span', { class: 'mute small', text: fmtSize(f.size) }),
    h('button', { type: 'button', title: 'Bỏ file này', 'aria-label': `Bỏ ${f.name}`, onclick: () => { F.files = F.files.filter((x) => x !== f); renderFiles(); refresh(); }, text: '×' })));
}
function addFiles(list) {
  const ok = /\.(pdf|docx?|pptx|xlsx|csv|txt|md|markdown|jpe?g|png|webp|gif|bmp)$/i;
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
  const prev = $('#logoPrev'); prev.replaceChildren(F.logoUrl ? h('img', { src: F.logoUrl, alt: 'Logo đã chọn' }) : h('span', { class: 'mute small', text: 'Chưa có logo' }));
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
  for (const p of meta.logoPositions) pos.append(h('button', { type: 'button', 'data-p': p.id, title: p.label, onclick: () => { F.pos = p.id; markPos(); refresh(); }, text: POS_LABEL[p.id] ?? p.label }));
}
const markPos = () => $$('#pos button').forEach((b) => b.classList.toggle('on', b.dataset.p === F.pos));

function renderThemes() {
  const box = $('#themes'); box.replaceChildren();
  const card = (id, node) => { const b = h('button', { type: 'button', class: `th ${id === 'auto' ? 'auto' : ''}`, 'data-id': id, onclick: () => { F.theme = id; markTheme(); refresh(); } }, node); box.append(b); };
  card('auto', [h('div', { class: 'sp', text: '✨' }), h('b', { text: 'Claude chọn' }), h('small', { text: 'Theo nội dung bài' })]);
  for (const t of meta.themes) card(t.id, [h('div', { class: `sp ${t.dark ? 'dark' : ''}` }, t.palette.slice(0, 5).map((c) => h('i', { style: `background:${c}` }))), h('b', { text: t.label.split(' — ')[0] }), h('small', { text: (t.label.split(' — ')[1] ?? '').slice(0, 48) })]);
  markTheme();
}
const markTheme = () => $$('#themes .th').forEach((b) => b.classList.toggle('on', b.dataset.id === F.theme));
function fillFonts() {
  for (const id of ['fHead', 'fBody']) {
    const s = $(`#${id}`); s.replaceChildren(h('option', { value: '', text: 'Theo theme (mặc định)' }), ...meta.fonts.map((f) => h('option', { value: f.key, text: f.family })));
  }
}
function fillAi() {
  const m = $('#aiModel'), e = $('#aiEffort');
  m.replaceChildren(h('option', { value: '', text: `Theo thiết lập máy (${meta.settings.ai.model})` }), ...meta.models.map((x) => h('option', { value: x.id, text: x.label })));
  e.replaceChildren(h('option', { value: '', text: `Theo thiết lập máy (${meta.settings.ai.effort})` }), ...meta.efforts.map((x) => h('option', { value: x, text: x })));
}

function applyForm(f) {
  const d = { ...meta.defaults, ...f };
  const pm = d.pages?.mode ?? 'auto';
  $$('input[name=pm]').forEach((r) => { r.checked = r.value === pm; });
  $('#pcount').value = d.pages?.count ?? 20;
  F.theme = d.theme || 'auto'; F.pos = d.logo?.pos || 'top-right';
  $('#fHead').value = d.fonts?.head ?? ''; $('#fBody').value = d.fonts?.body ?? '';
  $('#upper').checked = !!d.titleUpper; $('#progress').checked = d.showProgress !== false; $('#pageNo').checked = d.showPageNumber !== false;
  $('#accentOn').checked = !!d.accent; if (d.accent) $('#accent').value = d.accent;
  $('#web').checked = d.web !== false; $('#oPdf').checked = d.outputs?.pdf !== false; $('#oPptx').checked = d.outputs?.pptx !== false;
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
    sources: { paste: $('#paste').value, localPaths: lines($('#paths').value), driveLinks: lines($('#drives').value), uploads: [] },
    logo: { file: F.logoFile ? F.logoFile.name : F.logoSaved, pos: F.pos },
    pages: { mode: pm(), count: Math.round(+$('#pcount').value) || 20 },
    fonts: { head: $('#fHead').value, body: $('#fBody').value },
    titleUpper: $('#upper').checked, showProgress: $('#progress').checked, showPageNumber: $('#pageNo').checked,
    theme: F.theme, accent: $('#accentOn').checked ? $('#accent').value : '',
    web: $('#web').checked, notes: $('#notes').value.trim(),
    outputs: { html: true, pdf: $('#oPdf').checked, pptx: $('#oPptx').checked },
    driveUpload: $('#oDrive').checked,
    ai: model || effort ? { model: model || meta.settings.ai.model, effort: effort || meta.settings.ai.effort } : null,
  };
}
function problems(s) {
  const out = [];
  if (!F.files.length && !s.sources.paste.trim() && !s.sources.localPaths.length && !s.sources.driveLinks.length) out.push('Chưa có tài liệu gốc: tải file lên, nhập đường dẫn, dán nội dung hoặc nhập link Google Drive.');
  if (s.pages.mode === 'count' && !(s.pages.count >= meta.pages.min && s.pages.count <= meta.pages.max)) out.push(`Số trang phải từ ${meta.pages.min} đến ${meta.pages.max}.`);
  for (const p of s.sources.localPaths) if (!/^([a-zA-Z]:[\\/]|\\\\|\/|~[\\/])/.test(p)) out.push(`Đường dẫn cần đầy đủ (ví dụ D:\\Tai-lieu\\bai.docx): ${p}`);
  for (const l of s.sources.driveLinks) if (!/^https?:\/\/(drive|docs)\.google\.com\//.test(l)) out.push(`Link Google Drive không đúng dạng: ${l}`);
  if (!meta.claude) out.push('Máy chưa có lệnh claude (Claude Code). Xem trang Thiết lập → Kiểm tra máy.');
  if (!meta.skill) out.push('Máy chưa có skill misa-html-deck. Xem trang Thiết lập → Kiểm tra máy.');
  return out;
}
function refresh() {
  const s = collect(), th = meta.themes.find((t) => t.id === s.theme);
  // xem trước
  const mini = $('#mini'), lg = $('#miniLogo');
  mini.classList.toggle('dark', !!th?.dark);
  $('#miniTitle').classList.toggle('up', s.titleUpper);
  const accent = s.accent || th?.palette?.[0] || '#1557f0';
  mini.style.setProperty('--ac', accent);
  $('#miniPr i').style.background = accent; lg.style.background = F.logoUrl ? 'none' : accent;
  lg.className = `lg${F.logoUrl ? ' img' : ''}`;
  lg.replaceChildren(F.logoUrl ? h('img', { src: F.logoUrl, alt: '' }) : 'LOGO');
  lg.style.display = '';
  Object.assign(lg.style, { top: '', bottom: '', left: '', right: '', transform: '' });
  const [v, hz] = s.logo.pos.split('-');
  lg.style[v === 'top' ? 'top' : 'bottom'] = '6px';
  if (hz === 'left') lg.style.left = '8px'; else if (hz === 'right') lg.style.right = '8px'; else { lg.style.left = '50%'; lg.style.transform = 'translateX(-50%)'; }
  $('#miniPr').style.display = s.showProgress ? '' : 'none';
  $('#miniNo').style.display = s.showPageNumber ? '' : 'none';
  $('#miniNo').textContent = s.pages.mode === 'count' ? `07 / ${s.pages.count}` : '07 / …';
  // tóm tắt
  const nSrc = F.files.length + (s.sources.paste.trim() ? 1 : 0) + s.sources.localPaths.length + s.sources.driveLinks.length;
  const rows = [['Tài liệu', nSrc ? `${nSrc} nguồn` : 'chưa có'], ['Số trang', s.pages.mode === 'keep' ? 'giữ nguyên bản gốc' : s.pages.mode === 'count' ? `${s.pages.count} trang` : 'Claude tự quyết'],
    ['Theme', s.theme === 'auto' ? 'Claude chọn' : (th?.label ?? s.theme).split(' — ')[0]], ['Logo', F.logoUrl ? POS_LABEL[s.logo.pos] : 'không dùng'],
    ['Tiêu đề viết hoa', s.titleUpper ? 'có' : 'không'], ['Tiến trình · số trang', `${s.showProgress ? 'có' : 'không'} · ${s.showPageNumber ? 'có' : 'không'}`],
    ['Xuất', ['HTML', s.outputs.pdf && 'PDF', s.outputs.pptx && 'PPTX'].filter(Boolean).join(', ')]];
  $('#sum').replaceChildren(...rows.map(([a, b]) => h('li', {}, h('span', { text: a }), h('span', { text: b }))));
  // huy hiệu tab
  const set = (id, n) => { $(id).textContent = n ? String(n) : ''; };
  set('#bUpload', F.files.length); set('#bPath', s.sources.localPaths.length); set('#bPaste', s.sources.paste.trim() ? 1 : 0); set('#bDrive', s.sources.driveLinks.length);
  $('#pasteCount').textContent = s.sources.paste ? `${s.sources.paste.length.toLocaleString('vi-VN')} ký tự` : '';
  $$('.opt').forEach((o) => o.classList.toggle('on', $('input', o).checked));
  $('#pcount').disabled = s.pages.mode !== 'count';
}

async function submit() {
  const spec = collect(), errs = problems(spec);
  const box = $('#err'); box.hidden = !errs.length; box.replaceChildren(...errs.map((e) => h('div', { text: e })));
  if (errs.length) return box.scrollIntoView({ block: 'nearest' });
  const go = $('#go'); go.disabled = true;
  let id = null;
  try {
    go.textContent = 'Đang tạo việc…';
    ({ id } = await api('POST', '/api/jobs', { spec, source: 'web', start: false }));
    let i = 0;
    for (const f of F.files) {
      go.textContent = `Đang tải lên ${++i}/${F.files.length}: ${f.name}`;
      const r = await fetch(`/api/jobs/${id}/upload?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'x-xslide': '1', 'content-type': 'application/octet-stream' }, body: f });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Tải lên lỗi ${r.status}`);
    }
    if (F.logoFile) {
      go.textContent = 'Đang tải logo…';
      const r = await fetch(`/api/jobs/${id}/logo?name=${encodeURIComponent(F.logoFile.name)}`, { method: 'POST', headers: { 'x-xslide': '1', 'content-type': 'application/octet-stream' }, body: F.logoFile });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Tải logo lỗi ${r.status}`);
      const j = await r.json(); F.logoSaved = j.name; F.logoFile = null;
    }
    go.textContent = 'Đang xếp hàng…';
    await api('POST', `/api/jobs/${id}/start`);
    F.files = []; renderFiles(); $('#paste').value = ''; $('#paths').value = ''; $('#drives').value = ''; $('#title').value = '';
    location.hash = `#/job/${id}`;
  } catch (e) {
    if (id) await api('DELETE', `/api/jobs/${id}`).catch(() => {});
    box.hidden = false; box.replaceChildren(h('div', { text: e.message }));
    toast(e.message, true);
  } finally { go.disabled = false; go.textContent = 'Bắt đầu tạo slide'; refresh(); }
}

// ───────── DANH SÁCH VIỆC
async function loadJobs() {
  let r; try { r = await api('GET', '/api/jobs'); } catch (e) { return; }
  const list = $('#jobList');
  const active = r.jobs.filter((j) => ['queued', 'running'].includes(j.state)).length;
  $('#navCount').textContent = active ? `(${active})` : '';
  if (!r.jobs.length) return list.replaceChildren(h('div', { class: 'empty' }, 'Chưa có việc nào. ', h('a', { href: '#/new', text: 'Tạo slide đầu tiên' })));
  list.replaceChildren(...r.jobs.map((j) => h('a', { class: 'jc', href: `#/job/${j.id}` },
    h('div', {}, h('div', { class: 'nm', text: j.title || '(chưa có tên)' }), h('div', { class: 'meta', text: `${fmtTime(j.createdAt)} · ${j.source === 'telegram' ? 'từ Telegram' : j.source === 'cli' ? 'từ dòng lệnh' : 'từ form'}${j.slides ? ` · ${j.slides} trang` : ''}${j.state === 'running' || j.state === 'queued' ? ` · ${j.stepLabel ?? ''}` : ''}` })),
    h('div', { style: 'text-align:right' }, h('span', { class: `pill ${j.state}`, text: j.state === 'queued' && j.position ? `Chờ (thứ ${j.position})` : STATE[j.state] ?? j.state }), j.state === 'running' ? h('div', { class: 'meta', text: `${j.progress ?? 0}%` }) : null),
    j.state === 'running' ? h('div', { class: 'bar', style: 'grid-column:1/-1' }, h('i', { style: `width:${j.progress ?? 0}%` })) : null)));
}

// ───────── CHI TIẾT MỘT VIỆC
let cur = { id: null, logAt: 0, log: null, sig: '' };
async function openJob(id) {
  const body = $('#jobBody');
  if (cur.id !== id) { cur = { id, logAt: 0, log: h('pre', { class: 'log', text: '' }), sig: '' }; body.replaceChildren(h('p', { class: 'mute', text: 'Đang tải…' })); }
  const tick = async () => {
    if (cur.id !== id) return;
    let j; try { j = await api('GET', `/api/jobs/${id}`); } catch (e) { body.replaceChildren(h('div', { class: 'empty', text: e.message })); clearInterval(timer); return; }
    try { const l = await api('GET', `/api/jobs/${id}/log?from=${cur.logAt}`); if (l.text) { const stick = cur.log.scrollTop + cur.log.clientHeight >= cur.log.scrollHeight - 30; cur.log.textContent += l.text; cur.logAt = l.next; if (stick) cur.log.scrollTop = cur.log.scrollHeight; } } catch { /* chưa có log */ }
    const sig = [j.state, j.progress, j.stepLabel, j.position, j.error, (j.warnings ?? []).length, j.title].join('|');
    if (sig !== cur.sig) { cur.sig = sig; renderJob(j); }
    if (!['queued', 'running'].includes(j.state)) { clearInterval(timer); timer = null; }
  };
  await tick();
  if (!timer) timer = setInterval(tick, 1500);
}
function renderJob(j) {
  const s = j.spec ?? {}, o = j.outputs ?? {};
  const running = ['queued', 'running'].includes(j.state);
  const stepIdx = Math.max(0, j.stepIndex ?? -1);
  const card = h('div', { class: 'card' },
    h('div', { style: 'display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, h('h1', { style: 'margin:0', text: j.title || 'Slide mới' }), h('span', { class: `pill ${j.state}`, text: j.state === 'queued' && j.position ? `Chờ (thứ ${j.position})` : STATE[j.state] ?? j.state })),
    running ? [h('div', { class: 'bar' }, h('i', { style: `width:${j.progress ?? 0}%` })), h('div', { class: 'small mute', text: `${j.progress ?? 0}% · ${j.stepLabel ?? ''}` }),
      h('div', { class: 'steps' }, meta.steps.map((st, i) => h('span', { class: j.state === 'running' && i === stepIdx ? 'cur' : j.state === 'running' && i < stepIdx ? 'did' : '', text: st.label })))] : null,
    j.state === 'error' ? h('div', { class: 'err', text: j.error }) : null,
    (j.warnings ?? []).length ? h('div', { class: 'err', style: 'background:#fff4dd;color:#7a4b00' }, h('b', { text: 'Cần xem lại: ' }), h('ul', { style: 'margin:4px 0 0;padding-left:18px' }, j.warnings.map((w) => h('li', { text: w })))) : null,
    j.state === 'done' ? h('div', { class: 'ok-box', text: `Xong lúc ${fmtTime(j.finishedAt)}${j.slides ? ` · ${j.slides} trang` : ''}${j.theme ? ` · theme ${j.theme}` : ''}.` }) : null,
    h('div', { class: 'btns' },
      ...['html', 'pdf', 'pptx'].filter((k) => o[k]).map((k) => h('a', { class: `btn ${k === 'pdf' ? 'pri' : ''}`, href: `/api/jobs/${j.id}/file?kind=${k}`, text: `Tải ${k.toUpperCase()}` })),
      j.state === 'done' ? h('button', { class: 'btn', onclick: () => api('POST', `/api/jobs/${j.id}/open`).catch((e) => toast(e.message, true)), text: 'Mở thư mục' }) : null,
      j.drive?.folderLink ? h('a', { class: 'btn', href: j.drive.folderLink, target: '_blank', rel: 'noopener', text: 'Mở trên Google Drive' }) : null,
      j.state === 'draft' ? h('button', { class: 'btn pri', onclick: () => act(j.id, 'start', 'Đã xếp hàng.'), text: 'Bắt đầu' }) : null,
      running ? h('button', { class: 'btn bad', onclick: () => confirm('Huỷ việc này?') && act(j.id, 'cancel', 'Đã huỷ.'), text: 'Huỷ' }) : null,
      ['error', 'cancelled', 'done'].includes(j.state) ? h('button', { class: 'btn', onclick: () => act(j.id, 'retry', 'Đã xếp hàng chạy lại.'), text: j.state === 'done' ? 'Làm lại từ đầu' : 'Thử lại' }) : null,
      !running ? h('button', { class: 'btn bad', onclick: async () => { if (!confirm('Xoá việc này? File kết quả đã xuất vẫn còn trong thư mục lưu.')) return; try { await api('DELETE', `/api/jobs/${j.id}`); location.hash = '#/jobs'; } catch (e) { toast(e.message, true); } }, text: 'Xoá' }) : null));
  const info = h('div', { class: 'card' }, h('h2', { text: 'Thiết lập của việc này', style: 'margin-bottom:10px' }), h('dl', { class: 'kv' },
    ...[['Mã việc', j.id], ['Nguồn', `${(j.uploads ?? []).length ? `${j.uploads.length} file tải lên` : ''}${(s.sources?.localPaths ?? []).length ? ` · ${s.sources.localPaths.length} đường dẫn` : ''}${(s.sources?.driveLinks ?? []).length ? ` · ${s.sources.driveLinks.length} link Drive` : ''}${s.sources?.paste ? ' · nội dung dán' : ''}`.replace(/^ · /, '') || '—'],
      ['Số trang', s.pages?.mode === 'count' ? `${s.pages.count} trang` : s.pages?.mode === 'keep' ? 'giữ nguyên bản gốc' : 'Claude tự quyết'], ['Theme', s.theme === 'auto' ? 'Claude chọn' : s.theme],
      ['Font', s.fonts?.head || s.fonts?.body ? `${s.fonts.head || 'theo theme'} / ${s.fonts.body || 'theo theme'}` : 'theo theme'], ['Logo', s.logo?.file ? `${s.logo.file} (${POS_LABEL[s.logo.pos]})` : 'không dùng'],
      ['Tiêu đề viết hoa', s.titleUpper ? 'có' : 'không'], ['Tiến trình · số trang', `${s.showProgress ? 'có' : 'không'} · ${s.showPageNumber ? 'có' : 'không'}`], ['Thư mục kết quả', o.dir || '—']]
      .flatMap(([a, b]) => [h('dt', { text: a }), h('dd', { text: b })])));
  const parts = [card];
  if (j.state === 'done' || (j.stepIndex ?? 0) >= 3) parts.push(h('div', { class: 'card' }, h('h2', { text: 'Ảnh xem nhanh các trang', style: 'margin-bottom:10px' }), h('img', { class: 'sheet', src: `/api/jobs/${j.id}/sheet?t=${j.finishedAt ?? j.progress}`, alt: 'Ảnh lưới các trang', onerror: (e) => { e.target.closest('.card').remove(); } })));
  parts.push(h('div', { class: 'card' }, h('h2', { text: 'Nhật ký', style: 'margin-bottom:10px' }), cur.log), info);
  $('#jobBody').replaceChildren(...parts);
}
async function act(id, what, msg) { try { await api('POST', `/api/jobs/${id}/${what}`); toast(msg); cur.sig = ''; cur.logAt = 0; cur.log.textContent = ''; openJob(id); } catch (e) { toast(e.message, true); } }

// ───────── THIẾT LẬP
async function loadSettings() {
  $('#selfUrl').textContent = `http://localhost:${meta.port}`;
  const s = await api('GET', '/api/settings');
  $('#sOut').value = s.outputDir; $('#sKeep').value = s.keepJobs; $('#sDrive').checked = s.driveUpload;
  $('#sModel').replaceChildren(...meta.models.map((m) => h('option', { value: m.id, text: m.label }))); $('#sModel').value = s.ai.model;
  $('#sEffort').replaceChildren(...meta.efforts.map((x) => h('option', { value: x, text: x }))); $('#sEffort').value = s.ai.effort;
  loadDoctor(); loadAutostart(); refreshTelegram(true); loadDrive();
}
async function loadDoctor() {
  const box = $('#doctor'); box.replaceChildren(h('span', { class: 'mute small', text: 'Đang kiểm tra…' }));
  try { const c = await api('GET', '/api/doctor'); box.replaceChildren(...c.map((x) => h('div', { class: 'chk' }, h('span', { class: `mk ${x.ok ? 'ok' : 'bad'}`, text: x.ok ? '✓' : '✗' }), h('div', {}, h('b', { text: x.label }), h('div', { class: 'small mute', text: x.detail }), x.ok ? null : h('div', { class: 'small bad', text: `→ ${x.fix}` }))))); } catch (e) { box.textContent = e.message; }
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
async function refreshTelegram(force) {
  if (!force && $('#v-settings').hidden) return;
  let t; try { t = await api('GET', '/api/telegram'); } catch { return; }
  const box = $('#tgBox');
  if (!force && box.dataset.sig === JSON.stringify(t)) return;
  box.dataset.sig = JSON.stringify(t);
  const reload = () => refreshTelegram(true);
  const call = (m, body, ok) => async () => { try { await api(m, '/api/telegram', body); if (ok) toast(ok); } catch (e) { toast(e.message, true); } reload(); };
  if (!t.configured) {
    const inp = h('input', { type: 'password', placeholder: '123456789:ABC… (mã bot do @BotFather cấp)', autocomplete: 'off' });
    box.replaceChildren(h('ol', { class: 'small', style: 'padding-left:18px;margin:0 0 8px' }, h('li', { text: 'Mở Telegram, tìm @BotFather, gửi /newbot, đặt tên và tên đăng nhập cho bot.' }), h('li', { text: 'Chép mã bot (token) BotFather trả về và dán vào ô dưới.' }), h('li', { text: 'Gửi /start kèm mã 6 số cho bot của bạn để liên kết.' })), inp,
      h('div', { class: 'btns' }, h('button', { class: 'btn pri', onclick: async (e) => { e.target.disabled = true; try { await api('PUT', '/api/telegram', { token: inp.value }); toast('Đã nhận mã bot.'); } catch (x) { toast(x.message, true); } reload(); }, text: 'Kết nối bot' })));
  } else if (!t.linked) {
    box.replaceChildren(h('p', { class: 'small', style: 'margin:0 0 8px' }, 'Bot ', h('b', { text: `@${t.bot}` }), ' đã sẵn sàng. Mở bot trong Telegram và gửi tin:'), h('div', { class: 'code-big', text: `/start ${t.code}` }),
      t.error ? h('p', { class: 'small bad', text: t.error }) : h('p', { class: 'hint', text: 'Trang tự cập nhật khi liên kết xong.' }),
      h('div', { class: 'btns' }, h('button', { class: 'btn sm bad', onclick: call('DELETE'), text: 'Gỡ bot này' })));
  } else {
    const sw = (key, title, note) => h('div', { class: 'sw' }, h('div', { class: 't' }, h('b', { text: title }), h('span', { text: note })), h('label', { class: 'tg' }, h('input', { type: 'checkbox', checked: t.notify[key], onchange: (e) => call('PUT', { notify: { [key]: e.target.checked } })() }), h('i')));
    box.replaceChildren(h('p', { class: 'small', style: 'margin:0' }, h('span', { class: 'dot on' }), 'Đã liên kết với ', h('b', { text: t.chatName }), ` qua @${t.bot}`), t.error ? h('p', { class: 'small bad', text: t.error }) : null,
      sw('done', 'Báo khi slide xong', 'Gửi PDF và PPTX về điện thoại.'), sw('error', 'Báo khi lỗi', 'Kèm nguyên nhân.'), sw('boot', 'Báo khi máy khởi động', 'Biết xưởng đã sẵn sàng sau khi bật máy.'),
      h('p', { class: 'hint', text: 'Gửi file Word/PDF/PowerPoint, link Google Drive hoặc đoạn nội dung dài cho bot để tạo slide. Lệnh: /giup /trangthai /danhsach /lay /huy.' }),
      h('div', { class: 'btns' }, h('button', { class: 'btn sm', onclick: async () => { try { await api('POST', '/api/telegram/test'); toast('Đã gửi tin thử.'); } catch (e) { toast(e.message, true); } }, text: 'Gửi tin thử' }),
        h('button', { class: 'btn sm', onclick: async () => { await api('POST', '/api/telegram/unlink'); reload(); }, text: 'Huỷ liên kết' }), h('button', { class: 'btn sm bad', onclick: () => confirm('Gỡ bot khỏi máy này?') && call('DELETE')(), text: 'Gỡ bot' })));
  }
}
async function loadDrive() {
  const box = $('#gdBox'); let d; try { d = await api('GET', '/api/drive'); } catch (e) { return box.replaceChildren(h('div', { class: 'small bad', text: e.message })); }
  const sw = h('input', { type: 'checkbox', id: 'gdRead', checked: true });
  const connect = async () => { try { const r = await api('POST', '/api/drive/connect', { read: sw.checked }); location.href = r.url; } catch (e) { toast(e.message, true); } };
  if (!d.configured) {
    const ta = h('textarea', { rows: 5, placeholder: 'Dán nguyên nội dung file client_secret_….json' });
    box.replaceChildren(h('ol', { class: 'small', style: 'padding-left:18px;margin:0 0 8px' }, h('li', { text: 'Vào console.cloud.google.com, tạo dự án, bật Google Drive API.' }), h('li', { text: 'Màn hình đồng ý OAuth: loại External, thêm chính bạn vào danh sách người dùng thử.' }), h('li', { text: 'Thông tin xác thực → Tạo OAuth client ID, loại "Desktop app", tải file JSON.' }), h('li', { text: 'Dán nội dung file JSON vào ô dưới.' })), ta,
      h('div', { class: 'btns' }, h('button', { class: 'btn pri', onclick: async () => { try { await api('PUT', '/api/drive/client', { json: ta.value }); toast('Đã lưu OAuth client.'); loadDrive(); } catch (e) { toast(e.message, true); } }, text: 'Lưu OAuth client' })));
  } else if (!d.connected) {
    box.replaceChildren(h('p', { class: 'small', style: 'margin:0 0 8px', text: 'Đã có OAuth client. Bấm kết nối rồi đăng nhập tài khoản Google.' }), h('label', { class: 'small' }, sw, ' Cho phép đọc file trên Drive (để lấy tài liệu gốc từ link Google Drive)'),
      h('div', { class: 'btns' }, h('button', { class: 'btn pri', onclick: connect, text: 'Kết nối Google Drive' }), h('button', { class: 'btn sm bad', onclick: async () => { await api('DELETE', '/api/drive/client'); loadDrive(); }, text: 'Gỡ OAuth client' })));
  } else {
    box.replaceChildren(h('p', { class: 'small', style: 'margin:0' }, h('span', { class: 'dot on' }), 'Đã kết nối', d.account ? ` với ${d.account}` : '', `. Kết quả lưu vào thư mục "${d.root}" trên Drive của bạn.`),
      h('p', { class: 'hint', text: d.canRead ? 'Đọc được tài liệu từ link Google Drive.' : 'Chưa có quyền đọc file trên Drive: bấm "Cấp quyền đọc" nếu muốn lấy tài liệu gốc từ link.' }),
      h('div', { class: 'btns' }, d.canRead ? null : h('button', { class: 'btn sm', onclick: async () => { sw.checked = true; await connect(); }, text: 'Cấp quyền đọc' }), h('button', { class: 'btn sm', onclick: async () => { await api('POST', '/api/drive/disconnect'); loadDrive(); }, text: 'Ngắt kết nối' })));
  }
  const q = new URLSearchParams((location.hash.split('?')[1] ?? ''));
  if (q.get('drive') === 'ok') { toast('Đã kết nối Google Drive.'); history.replaceState(null, '', '#/settings'); }
  if (q.get('drive_err')) { toast(q.get('drive_err'), true); history.replaceState(null, '', '#/settings'); }
  $('#driveSw').textContent = d.connected ? `Vào thư mục "${d.root}" trên Drive.` : 'Cần kết nối Google Drive ở trang Thiết lập.';
  $('#driveHint').textContent = d.canRead ? 'Đã kết nối Drive: đọc được cả file riêng tư của bạn.' : 'Link phải ở chế độ "Bất kỳ ai có đường liên kết" hoặc bạn kết nối Drive (có quyền đọc) ở trang Thiết lập.';
}

function bindSettings() {
  $('#sSave').addEventListener('click', async () => {
    try { meta.settings = await api('PUT', '/api/settings', { outputDir: $('#sOut').value.trim(), ai: { model: $('#sModel').value, effort: $('#sEffort').value }, keepJobs: +$('#sKeep').value, driveUpload: $('#sDrive').checked }); fillAi(); toast('Đã lưu thiết lập.'); }
    catch (e) { toast(e.message, true); }
  });
  $('#openOut').addEventListener('click', async () => { try { const j = (await api('GET', '/api/jobs')).jobs.find((x) => x.outputs?.dir); if (!j) return toast('Chưa có kết quả nào.', true); await api('POST', `/api/jobs/${j.id}/open`); } catch (e) { toast(e.message, true); } });
  $('#doctorBtn').addEventListener('click', loadDoctor);
  $('#asLogin').addEventListener('change', async (e) => { try { await api('PUT', '/api/autostart', { on: e.target.checked }); toast(e.target.checked ? 'Đã bật tự mở khi đăng nhập.' : 'Đã tắt.'); } catch (x) { toast(x.message, true); } loadAutostart(); });
  $('#asBoot').addEventListener('change', async (e) => {
    const on = e.target.checked; e.target.disabled = true;
    toast(on ? 'Windows sắp hỏi quyền quản trị (UAC) — hãy bấm Có.' : 'Windows sắp hỏi quyền quản trị (UAC).');
    try { await api('PUT', '/api/autostart/boot', { on }); toast(on ? 'Đã bật chạy khi bật máy.' : 'Đã tắt chạy khi bật máy.'); } catch (x) { toast(x.message, true); }
    loadAutostart();
  });
}

async function topState() {
  try {
    const t = await api('GET', '/api/telegram'), d = await api('GET', '/api/drive');
    const item = (ok, text) => h('span', {}, h('i', { class: `dot ${ok ? 'on' : 'off'}` }), text);
    $('#topState').replaceChildren(item(meta.claude, 'Claude'), item(meta.skill, 'Skill'), item(t.linked, 'Telegram'), item(d.connected, 'Drive'));
  } catch { /* bỏ qua */ }
}

// ───────── khởi động
async function init() {
  try { meta = await api('GET', '/api/meta'); } catch (e) { document.body.prepend(h('p', { class: 'err', text: `Không nối được máy chủ: ${e.message}` })); return; }
  bindTabs(); bindDrop(); bindLogo(); bindSettings(); renderThemes(); fillFonts(); fillAi();
  $('#f').addEventListener('input', refresh); $('#f').addEventListener('change', refresh);
  $('#f').addEventListener('submit', (e) => e.preventDefault());
  $('#go').addEventListener('click', submit);
  applyForm(meta.form ?? {});
  topState(); setInterval(topState, 20000);
  route();
}
init();
