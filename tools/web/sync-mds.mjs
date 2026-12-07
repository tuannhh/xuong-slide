// Đồng bộ tài sản MISA Design System (MDS 2.0) từ skill `misa-design-system` vào web/mds/.
//   node tools/web/sync-mds.mjs
// Chép NGUYÊN VĂN tokens.css, base-colors.css, 11 theme, font Inter; sinh web/mds/icons.js từ iconRegistry của skill
// (chỉ các icon Xưởng slide dùng). Không sửa tay các tệp trong web/mds/ — chạy lại script này khi skill cập nhật.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../platform.mjs';

const SKILL = process.env.MDS_SKILL_DIR || path.join(os.homedir(), '.claude', 'skills', 'misa-design-system');
const OUT = path.join(ROOT, 'web', 'mds');

// Icon (tên trong iconRegistry của skill) mà giao diện đang dùng. Thêm tên vào đây rồi chạy lại script khi cần icon mới.
const ICONS = ['alert-circle', 'alert-triangle', 'arrow-left', 'check', 'chevron-down', 'chevron-right', 'circle-check', 'circle-x', 'cloud-download', 'cloud-upload',
  'copy', 'dots', 'download', 'external-link', 'eye', 'file-export', 'file-text', 'file', 'folder', 'help', 'info-circle', 'layout-grid', 'link', 'list', 'photo', 'plus',
  'refresh', 'send', 'settings', 'trash', 'upload', 'x', 'pencil', 'clock', 'search', 'database', 'lock'];

if (!fs.existsSync(path.join(SKILL, 'assets', 'tokens.css'))) { console.error(`Không thấy skill misa-design-system ở ${SKILL}`); process.exit(1); }
const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
copy(path.join(SKILL, 'assets', 'tokens.css'), path.join(OUT, 'tokens.css'));
copy(path.join(SKILL, 'assets', 'tokens', 'base-colors.css'), path.join(OUT, 'base-colors.css'));
for (const f of fs.readdirSync(path.join(SKILL, 'assets', 'tokens', 'themes'))) if (f.endsWith('.css')) copy(path.join(SKILL, 'assets', 'tokens', 'themes', f), path.join(OUT, 'themes', f));
for (const f of ['inter.css', 'InterVariable.woff2', 'InterVariable-Italic.woff2']) copy(path.join(SKILL, 'assets', 'fonts', f), path.join(OUT, 'fonts', f));
copy(path.join(SKILL, 'assets', 'icons', 'LICENSE'), path.join(OUT, 'LICENSE-icons.txt'));

const { ICON_REGISTRY } = await import(pathToFileURL(path.join(SKILL, 'ui', 'components', 'iconRegistry.generated.js')).href);
const pick = {};
for (const n of ICONS) { if (!ICON_REGISTRY[n]) { console.error(`Icon không có trong bộ MDS đã xác minh: ${n}`); process.exit(1); } pick[n] = ICON_REGISTRY[n]; }
fs.writeFileSync(path.join(OUT, 'icons.js'), `// Sinh bởi tools/web/sync-mds.mjs từ iconRegistry của skill misa-design-system (Tabler, stroke 1.5). Đừng sửa tay.\nexport const ICON_REGISTRY = ${JSON.stringify(pick)};\n`);
console.log(`Đã đồng bộ MDS vào ${OUT}: tokens, ${fs.readdirSync(path.join(OUT, 'themes')).length} theme, font Inter, ${ICONS.length} icon.`);
