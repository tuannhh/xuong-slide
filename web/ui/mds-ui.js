// Bộ control MDS 2.0 viết bằng JS thuần (không framework) — chép đúng cấu trúc/hành vi của ui/components/*.vue trong skill misa-design-system.
// Quy tắc: mọi chữ chèn vào trang đi qua textContent / createTextNode (không innerHTML); màu/kích thước do style.css + token var(--mds-*) lo.
import { ICON_REGISTRY } from '/mds/icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Tạo phần tử DOM: h('div', {class:'x', onclick}, 'chữ', child…). */
export const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
};

// ───────── icon (MIcon): Tabler stroke 1.5, lấy từ iconRegistry của skill
const svgNode = (n) => {
  const e = document.createElementNS(SVG_NS, n.tag);
  for (const [k, v] of Object.entries(n.attrs ?? {})) e.setAttribute(k, v);
  for (const c of n.children ?? []) e.append(svgNode(c));
  return e;
};
export function icon(name, size = 16) {
  const d = ICON_REGISTRY[name];
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.classList.add('mds-ic');
  if (!d) { console.warn(`[mds-ui] Icon "${name}" không có trong bộ MDS đã xác minh (thêm vào tools/web/sync-mds.mjs).`); return s; }
  for (const [k, v] of Object.entries(d.attrs ?? {})) s.setAttribute(k, v);
  for (const n of d.nodes) s.append(svgNode(n));
  return s;
}
/** Thay mọi <i data-icon="tên" data-size="16"> trong HTML tĩnh bằng SVG. */
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('i[data-icon]')) el.replaceWith(icon(el.dataset.icon, +el.dataset.size || 16));
}
/** MSpinner: vòng quay 16px dùng trong nút đang xử lý. */
export function spinner(size = 16) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('role', 'status'); s.setAttribute('aria-label', 'Đang xử lý'); s.setAttribute('class', 'mds-spin');
  const c = (extra) => { const e = document.createElementNS(SVG_NS, 'circle'); for (const [k, v] of Object.entries({ cx: 12, cy: 12, r: 9, stroke: 'currentColor', 'stroke-width': 2.5, ...extra })) e.setAttribute(k, v); return e; };
  s.append(c({ opacity: 0.2 }), c({ 'stroke-linecap': 'round', 'stroke-dasharray': 42, 'stroke-dashoffset': 28 }));
  return s;
}
/** Đặt nút vào/ra trạng thái đang xử lý (MButton loading: spinner + tự disable, chặn bấm đúp). */
export function setBusy(btn, busy, busyText) {
  if (busy) {
    btn.dataset.label = btn.dataset.label ?? btn.textContent; btn.disabled = true; btn.replaceChildren(spinner(16), busyText ?? btn.dataset.label);
  } else if (btn.dataset.label != null) { btn.disabled = false; btn.textContent = btn.dataset.label; delete btn.dataset.label; }
}

// ───────── tag, progress, alert, empty state
export const tag = (text, color = 'neutral') => h('span', { class: `mds-tag ${color}`, text });
export const progress = (pct, label) => h('div', { class: 'mds-progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('div', {}, h('i', { style: `width:${Math.max(0, Math.min(100, pct))}%` })), label ? h('span', { text: label }) : null);
const ALERT_ICON = { danger: 'alert-circle', warning: 'alert-triangle', success: 'circle-check', info: 'info-circle' };
export const alertBox = (type, ...kids) => h('div', { class: `alert ${type}`, role: type === 'danger' ? 'alert' : undefined }, icon(ALERT_ICON[type], 16), h('div', {}, kids));
export const emptyState = ({ title, description, actions }) => h('div', { class: 'empty' }, (() => { const s = icon('file-text', 48); return s; })(), h('b', { text: title }), description ? h('p', { text: description }) : null, actions ? h('div', { class: 'btns' }, actions) : null);

// ───────── nút (MButton): variant primary | neutral | danger | ghost | icon
export function button(label, { variant = 'neutral', icon: ic, onClick, href, disabled, cls = '', title } = {}) {
  const el = h(href ? 'a' : 'button', { class: `mds-btn ${variant} ${cls}`.trim(), type: href ? undefined : 'button', href, title, disabled: disabled ? true : undefined }, ic ? icon(ic, 16) : null, label);
  if (onClick) el.addEventListener('click', onClick);
  return el;
}

// ───────── popover dùng chung (select, menu, app switcher): bấm ra ngoài / Esc / cuộn thì đóng
let openPop = null;
export function popover(anchor, content, { align = 'start', matchWidth = false, onClose } = {}) {
  closePopover();
  content.classList.add('mds-pop');
  document.body.append(content);
  const place = () => {
    const r = anchor.getBoundingClientRect();
    if (matchWidth) content.style.minWidth = `${r.width}px`;
    content.style.maxWidth = `${Math.min(480, window.innerWidth - 16)}px`;
    const w = content.offsetWidth, hgt = content.offsetHeight;
    let left = align === 'end' ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    let top = r.bottom + 4;
    if (top + hgt > window.innerHeight - 8 && r.top - hgt - 4 > 8) top = r.top - hgt - 4;   // không đủ chỗ phía dưới thì mở lên trên
    content.style.left = `${left}px`; content.style.top = `${top}px`;
  };
  place();
  anchor.setAttribute('aria-expanded', 'true');
  const onDown = (e) => { if (!content.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); anchor.focus(); } };
  const onAway = (e) => { if (!content.contains(e.target)) close(); };
  document.addEventListener('mousedown', onDown, true); document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', close); window.addEventListener('scroll', onAway, true);
  function close() {
    if (openPop !== api) return;
    openPop = null;
    document.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close); window.removeEventListener('scroll', onAway, true);
    anchor.setAttribute('aria-expanded', 'false'); content.remove(); onClose?.();
  }
  const api = { close, place, el: content };
  openPop = api;
  return api;
}
export const closePopover = () => openPop?.close();

/** MDropdownMenu: items = [{label, icon, danger, onClick} | {sep:true}]. */
export function menu(anchor, items, opts = {}) {
  const box = h('div', { role: 'menu' });
  const pop = popover(anchor, box, { align: 'end', ...opts });
  for (const it of items) {
    if (it.sep) { box.append(h('div', { class: 'sep' })); continue; }
    box.append(h('div', { class: `opt${it.danger ? ' danger' : ''}`, role: 'menuitem', tabindex: -1, onclick: () => { pop.close(); it.onClick?.(); } }, it.icon ? icon(it.icon, 16) : null, h('span', { class: 't', text: it.label })));
  }
  return pop;
}

// ───────── MSelect: <div id> → nút + danh sách; > 8 lựa chọn tự có ô tìm (Combobox). host.value đọc/ghi được, phát sự kiện 'change'.
export function mountSelect(host, { options = [], value = '', placeholder = 'Chọn…', searchAbove = 8, onChange } = {}) {
  host.classList.add('mds-select');
  let opts = options, val = value;
  const label = h('span', { class: 'v' });
  const btn = h('button', { type: 'button', role: 'combobox', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' }, label, icon('chevron-down', 16));
  const labelledBy = host.getAttribute('aria-labelledby'); if (labelledBy) btn.setAttribute('aria-labelledby', labelledBy);
  host.replaceChildren(btn);
  const paint = () => { const o = opts.find((x) => x.value === val); label.textContent = o ? o.label : placeholder; label.classList.toggle('ph', !o); };
  const choose = (o) => { val = o.value; paint(); host.dispatchEvent(new Event('change', { bubbles: true })); onChange?.(val); };
  function open() {
    const box = h('div', { role: 'listbox' });
    const list = h('div');
    let shown = opts, active = Math.max(0, opts.findIndex((o) => o.value === val));
    const draw = () => {
      list.replaceChildren(...(shown.length ? shown.map((o, i) => h('div', { class: 'opt', role: 'option', 'aria-selected': o.value === val ? 'true' : 'false', 'data-active': i === active ? 'true' : 'false',
        onmouseenter: () => { active = i; mark(); }, onclick: () => { pop.close(); choose(o); btn.focus(); } }, h('span', { class: 't', text: o.label }), o.sub ? h('span', { class: 's', text: o.sub }) : null, o.value === val ? icon('check', 16) : null)) : [h('div', { class: 'none', text: 'Không có dữ liệu' })]));
    };
    const mark = () => { [...list.children].forEach((c, i) => { c.dataset.active = String(i === active); if (i === active) c.scrollIntoView?.({ block: 'nearest' }); }); };
    let q = null;
    if (opts.length > searchAbove) {
      q = h('input', { class: 'mds-input', type: 'text', placeholder: 'Tìm…', 'aria-label': 'Tìm trong danh sách', autocomplete: 'off' });
      q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); shown = t ? opts.filter((o) => `${o.label} ${o.sub ?? ''}`.toLowerCase().includes(t)) : opts; active = 0; draw(); });
      box.append(h('div', { class: 'q' }, q));
    }
    box.append(list); draw();
    const pop = popover(btn, box, { matchWidth: true });
    const key = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(shown.length - 1, active + 1); mark(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); mark(); }
      else if (e.key === 'Home') { e.preventDefault(); active = 0; mark(); }
      else if (e.key === 'End') { e.preventDefault(); active = shown.length - 1; mark(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) { pop.close(); choose(shown[active]); btn.focus(); } }
    };
    (q ?? btn).addEventListener('keydown', key); if (q) q.focus(); mark();
  }
  btn.addEventListener('click', () => (btn.getAttribute('aria-expanded') === 'true' ? closePopover() : open()));
  btn.addEventListener('keydown', (e) => { if (['ArrowDown', 'ArrowUp'].includes(e.key) && btn.getAttribute('aria-expanded') !== 'true') { e.preventDefault(); open(); } });
  Object.defineProperty(host, 'value', { get: () => val, set: (v) => { val = v; paint(); }, configurable: true });
  host.setOptions = (o, v) => { opts = o; if (v !== undefined) val = v; else if (!opts.some((x) => x.value === val)) val = opts[0]?.value ?? ''; paint(); };
  host.setOptions(options, value);
  return host;
}

// ───────── MDialog: 1–3 nút, Primary ngoài cùng bên phải; Esc đóng, không chồng dialog
let openDlg = null;
export function dialog({ title, body, buttons = [], wide = false, top = false, onClose } = {}) {
  openDlg?.close();
  const prevFocus = document.activeElement;
  const overlay = h('div', { class: `mds-overlay${top ? ' top' : ''}` });   // top: dialog toàn chiều ngang trượt từ mép trên (Thiết lập màu sắc và hiển thị)
  const bodyEl = h('div', { class: 'body' }, body);
  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Đóng', onclick: () => api.close() }, icon('x', 16));
  const foot = h('footer', {}, buttons.map((b) => {
    const el = button(b.label, { variant: b.variant ?? 'neutral' });
    el.addEventListener('click', async () => { if (el.disabled) return; if ((await b.onClick?.(el)) !== false) api.close(); });
    b.el = el; return el;
  }));
  const panel = h('div', { class: `mds-dialog${wide ? ' wide' : ''}${top ? ' top' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('header', {}, h('h3', { text: title }), closeBtn), bodyEl, buttons.length ? foot : null);
  overlay.append(panel); document.body.append(overlay);
  const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.mds-pop')) { e.stopPropagation(); api.close(); } };
  document.addEventListener('keydown', onKey, true);
  const api = { el: panel, body: bodyEl, close() { if (openDlg !== api) return; openDlg = null; document.removeEventListener('keydown', onKey, true); overlay.remove(); prevFocus?.focus?.(); onClose?.(); } };
  openDlg = api;
  // Hành động nguy hiểm (xoá, huỷ): đưa con trỏ vào nút Hủy để Enter lỡ tay không xoá nhầm
  (buttons.find((b) => b.variant === 'primary')?.el ?? (buttons.some((b) => b.variant === 'danger') ? buttons[0].el : null) ?? closeBtn).focus();
  return api;
}
/** Hỏi xác nhận: trả Promise<boolean>. danger=true → nút xác nhận màu đỏ. */
export const confirmDialog = ({ title, message, confirmText = 'Đồng ý', cancelText = 'Hủy', danger = false }) => new Promise((ok) => {
  let done = false; const fin = (v) => { if (!done) { done = true; ok(v); } };
  dialog({ title, body: h('p', { style: 'margin:0', text: message }), onClose: () => fin(false),
    buttons: [{ label: cancelText, variant: 'neutral', onClick: () => { fin(false); } }, { label: confirmText, variant: danger ? 'danger' : 'primary', onClick: () => { fin(true); } }] });
});

// ───────── MToast: góc trên phải, tối đa 3, mới nhất trên cùng, tự đóng sau 5 giây
const TOAST_ICON = { success: 'circle-check', error: 'circle-x', warning: 'alert-triangle', info: 'info-circle' };
export function toast(message, type = 'success') {
  const box = document.getElementById('toast');
  const el = h('div', { class: `mds-toast ${type}`, role: 'status' }, icon(TOAST_ICON[type] ?? 'info-circle', 20), h('p', { text: message }),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Đóng thông báo', onclick: () => el.remove() }, icon('x', 16)));
  box.prepend(el);
  while (box.children.length > 3) box.lastElementChild.remove();
  setTimeout(() => el.remove(), 5000);
}
