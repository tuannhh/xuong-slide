// Đường dẫn + thiết lập theo MÁY của Xưởng slide.
//   ~/.config/xuong-slide/  (ngoài repo, KHÔNG đưa lên GitHub): settings.json, google.json, telegram.json, chay-nen.json…
//   <repo>/data/jobs/<id>/  : mỗi việc một thư mục (spec.json, status.json, log.txt, input/, project/, export/) — đã gitignore
// Biến môi trường: XSLIDE_CONFIG_DIR, XSLIDE_DATA_DIR, XSLIDE_OUTPUT_DIR, PORT.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { IS_WIN, ROOT } from './platform.mjs';

export const CONF_DIR = process.env.XSLIDE_CONFIG_DIR || path.join(os.homedir(), '.config', 'xuong-slide');
export const DATA_DIR = process.env.XSLIDE_DATA_DIR || path.join(ROOT, 'data');
export const JOBS_DIR = path.join(DATA_DIR, 'jobs');
export const PORT = +(process.env.PORT || 4720);

// Quy tắc của người dùng: kết quả lưu ở ổ D (Windows), không ổ C. Máy khác: thư mục Documents.
const defaultOutput = () => {
  if (process.env.XSLIDE_OUTPUT_DIR) return process.env.XSLIDE_OUTPUT_DIR;
  if (IS_WIN && fs.existsSync('D:\\')) return 'D:\\MISA-project\\Xuong-slide-output';
  return path.join(os.homedir(), 'Documents', 'Xuong slide');
};

export const SETTINGS_FILE = path.join(CONF_DIR, 'settings.json');
export const AI_MODELS = [
  { id: 'sonnet', label: 'Sonnet (bản mới nhất): nhanh, tiết kiệm' },
  { id: 'opus', label: 'Opus (bản mới nhất): kỹ hơn, chậm hơn' },
  { id: 'haiku', label: 'Haiku (bản mới nhất): rất nhanh, cho bản nháp' },
];
export const AI_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODEL_RE = /^[\w.\-:[\]]{1,80}$/;

export const SETTINGS_DEFAULT = () => ({
  outputDir: defaultOutput(),
  ai: { model: 'sonnet', effort: 'medium' },
  driveUpload: false, // tự đẩy kết quả lên Google Drive khi xong
  keepJobs: 30,       // giữ tối đa bấy nhiêu việc gần nhất trên đĩa (việc cũ hơn tự xoá thư mục làm việc)
  form: {},           // thiết lập form lần trước (trang tự điền lại)
});

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };

/** Ghi JSON nguyên tử (ghi .tmp rồi đổi tên). mode: quyền file (vd 0o600 cho file chứa khoá). */
export function writeJsonAtomic(file, data, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true, ...(mode ? { mode: 0o700 } : {}) });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
export const readJsonFile = readJson;

export function loadSettings() {
  const d = SETTINGS_DEFAULT(), s = readJson(SETTINGS_FILE, {});
  return {
    outputDir: typeof s.outputDir === 'string' && path.isAbsolute(s.outputDir) ? s.outputDir : d.outputDir,
    ai: {
      model: typeof s.ai?.model === 'string' && MODEL_RE.test(s.ai.model) ? s.ai.model : d.ai.model,
      effort: AI_EFFORTS.includes(s.ai?.effort) ? s.ai.effort : d.ai.effort,
    },
    driveUpload: !!s.driveUpload,
    keepJobs: Number.isInteger(s.keepJobs) && s.keepJobs >= 5 && s.keepJobs <= 500 ? s.keepJobs : d.keepJobs,
    form: s.form && typeof s.form === 'object' ? s.form : {},
  };
}

export function saveSettings(patch) {
  const cur = loadSettings();
  const next = { ...cur, ...patch, ai: { ...cur.ai, ...(patch.ai ?? {}) } };
  if (patch.outputDir !== undefined) {
    const p = String(patch.outputDir).trim();
    if (!path.isAbsolute(p)) throw Object.assign(new Error('Thư mục lưu kết quả phải là đường dẫn đầy đủ (ví dụ D:\\MISA-project\\Xuong-slide-output).'), { code: 400 });
    fs.mkdirSync(p, { recursive: true });
    fs.accessSync(p, fs.constants.W_OK);
    next.outputDir = p;
  }
  if (!AI_EFFORTS.includes(next.ai.effort) || !MODEL_RE.test(next.ai.model)) throw Object.assign(new Error('Model hoặc mức suy nghĩ không hợp lệ.'), { code: 400 });
  writeJsonAtomic(SETTINGS_FILE, { outputDir: next.outputDir, ai: next.ai, driveUpload: !!next.driveUpload, keepJobs: next.keepJobs, form: next.form }, 0o600);
  return loadSettings();
}
