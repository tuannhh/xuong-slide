// Theme / mật độ / kiểu header của MDS — chép hành vi từ ui/components/theme-state.js (skill misa-design-system).
// Lưu localStorage (mds-theme, mds-density, mds-header-mode); trang index.html đã áp lại giá trị lưu ngay khi tải để khỏi nháy màu.
export const THEME_LIST = [
  { id: 'blue', label: 'Xanh dương (mặc định)', main: '#245FDF' },
  { id: 'indigo', label: 'Chàm', main: '#4155F5' },
  { id: 'cyan', label: 'Xanh lơ', main: '#00A2CF' },
  { id: 'teal', label: 'Xanh ngọc', main: '#0E9384' },
  { id: 'green', label: 'Xanh lá', main: '#0E9A62' },
  { id: 'orange', label: 'Cam', main: '#EA580C' },
  { id: 'red', label: 'Đỏ', main: '#C34266' },
  { id: 'pink', label: 'Hồng', main: '#C64691' },
  { id: 'purple', label: 'Tím', main: '#744EC7' },
  { id: 'blue-gray', label: 'Xanh xám', main: '#4E5BA6' },
  { id: 'gradient', label: 'Gradient', main: '#245FDF', gradient: 'linear-gradient(90deg, #245FDF 0%, #0FBF79 100%)' },
];
export const DENSITY_LIST = [
  { id: 'compact', label: 'Compact', description: 'Thu gọn — hiển thị nhiều dữ liệu hơn' },
  { id: 'medium', label: 'Trung bình', description: 'Mặc định — phù hợp đa số màn hình' },
  { id: 'comfortable', label: 'Rộng', description: 'Rộng rãi — dễ thao tác trên màn hình lớn' },
];
const read = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* bị chặn: bỏ qua, vẫn áp dụng cho phiên này */ } };
const root = document.documentElement;

export const currentTheme = () => (THEME_LIST.some((t) => t.id === read('mds-theme', 'blue')) ? read('mds-theme', 'blue') : 'blue');
export const currentDensity = () => (DENSITY_LIST.some((d) => d.id === read('mds-density', 'medium')) ? read('mds-density', 'medium') : 'medium');
export const currentHeaderMode = () => (read('mds-header-mode', 'brand') === 'light' ? 'light' : 'brand');

export function applyTheme(id) {
  if (!THEME_LIST.some((t) => t.id === id)) id = 'blue';
  let link = document.getElementById('mds-theme-css');
  if (id === 'blue') { root.removeAttribute('data-mds-theme'); link?.remove(); }
  else {
    // file theme nằm SAU theme blue trong cascade nên thắng (cùng độ ưu tiên)
    if (!link) { link = document.createElement('link'); link.rel = 'stylesheet'; link.id = 'mds-theme-css'; document.head.append(link); }
    link.href = `/mds/themes/${id}.css`; root.setAttribute('data-mds-theme', id);
  }
  write('mds-theme', id);
}
export function applyDensity(id) {
  if (id === 'compact' || id === 'comfortable') root.setAttribute('data-density', id); else { id = 'medium'; root.removeAttribute('data-density'); }
  write('mds-density', id);
}
export function applyHeaderMode(mode) {
  mode = mode === 'light' ? 'light' : 'brand';
  root.setAttribute('data-hdr', mode);
  const hdr = document.getElementById('hdr');
  if (hdr) hdr.className = `mds-header mds-header--${mode}`;
  write('mds-header-mode', mode);
}
