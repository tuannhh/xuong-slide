# 03 — Lược đồ dữ liệu

Dự án **không dùng cơ sở dữ liệu**; dữ liệu là file JSON/văn bản trên đĩa. Không có migration. Mọi file JSON quan trọng ghi **nguyên tử** (`writeJsonAtomic`: ghi `.tmp` rồi đổi tên), vì server đọc trong lúc CLI con đang ghi.

## Một việc: `data/jobs/<id>/`

`<id>` có dạng `YYYYMMDD-HHMMSS-xxxx` (`jobs.ID_RE`). Mọi chỗ nhận mã từ ngoài đều kiểm bằng regex này trước khi ghép đường dẫn.

| Đường dẫn | Nội dung |
|---|---|
| `spec.json` | Thiết lập của việc (đã qua `cleanSpec`), bảng dưới |
| `status.json` | Trạng thái, tiến độ, kết quả |
| `log.txt` | Nhật ký (mỗi dòng có giờ); trang đọc theo byte (`readLog(id, from)`) |
| `input/uploads/` | File người dùng tải lên (`.part` khi đang ghi) |
| `input/logo/` | Logo của việc |
| `input/links/drive/`, `input/links/web/` | File tải từ link tài liệu: `drive/` cho Google Docs/Drive, `web/` cho Gamma/trang web/link thẳng tới file |
| `input/paste/noi-dung-dan-vao.md` | Nội dung dán |
| `work/source/` | Kết quả đọc tài liệu: `source.md`, `index.json`, `images/` |
| `project/` | Dự án deck dựng từ template skill (`deck.json`, `src/slides.html`, `src/notes.json`, `src/custom.css`, `check.mjs`, `.xslide.json`, `skill-ref/`, `source/`, `review/sheet.jpg`, `dist/`) |

### `spec.json` (xem `tools/options.mjs`)

| Trường | Kiểu | Ý nghĩa |
|---|---|---|
| `title` | string ≤ 200 | Tên bài; rỗng = Claude đặt |
| `sources.paste` | string ≤ 400000 | Nội dung dán |
| `sources.localPaths` | string[] ≤ 20 | Đường dẫn tuyệt đối trên máy (hỗ trợ `~`) |
| `sources.links` | string[] ≤ 20, bỏ trùng | Link tài liệu http(s) (`isUrl`): Google Docs/Slides/Sheets/Drive, Gamma, trang web, link thẳng tới file. Việc/thiết lập cũ lưu bằng `driveLinks` vẫn đọc được (`linksOf`; `cleanSpec` đổi sang `links`) |
| `sources.uploads` | string[] ≤ 50 | Tên file đã tải lên (server giữ đồng bộ với đĩa) |
| `logo.file`, `logo.pos`, `logo.use` | string, một trong 6 vị trí, bool (mặc định `true`) | `top\|bottom` × `left\|center\|right`. `use=false`: giữ file logo nhưng bài không có logo (`logoOn(spec)`) |
| `illustrations.use`, `illustrations.max` | bool (mặc định `false`), 1–8 (mặc định 4) | Nhờ Codex vẽ ảnh minh hoạ (xem `05`). `illusOn(spec)`; việc cũ không có khoá này = tắt |
| `pages.mode`, `pages.count` | `auto\|keep\|count`, 3–80 | Số trang (xem `05`) |
| `fonts.head`, `fonts.body` | khoá font trong skill hoặc `''` | `''` = theo theme |
| `titleUpper`, `showProgress`, `showPageNumber` | bool | Tuỳ chọn giao diện |
| `theme` | `auto` hoặc id theme trong skill | |
| `accent` | `''` hoặc `#RRGGBB` | Thay màu chính p1 |
| `web`, `notes` | bool, string ≤ 4000 | Cho Claude tra web; yêu cầu thêm |
| `outputs` | `{html:true, pdf, pptx}` | |
| `driveUpload` | bool | |
| `ai` | `null` hoặc `{model, effort}` | Ghi đè thiết lập máy |

### `status.json`

`id, state (draft|queued|running|done|error|cancelled), source (web|telegram|cli), title, createdAt, startedAt, finishedAt, step, stepIndex, stepLabel, progress (0–100), error, warnings[], outputs{dir,html,pdf,pptx,fonts}, drive{folderId,folderLink,files}, slides, theme, pid`.

6 bước (`jobs.STEPS`, có trọng số tiến độ): prepare 8, scaffold 4, author 48, check 14, export 22, drive 4.

## Cấu hình theo máy: `~/.config/xuong-slide/` (quyền 0600, ngoài repo)

| File | Nội dung |
|---|---|
| `settings.json` | `outputDir`, `ai{model,effort}`, `driveUpload`, `keepJobs`, `form` (thiết lập form lần trước, không gồm tài liệu/tên bài) |
| `google.json` | OAuth client + token Drive (không bao giờ trả về trình duyệt) |
| `telegram.json` | `token, botName, chatId, chatName, code, notify{done,error,boot}, offset` |
| `chay-nen.json` | Cấu hình tác vụ chạy khi bật máy (`root, log, env`) do `autostart.mjs` ghi |

Ngoài ra: `data/last-logo/` giữ logo dùng gần nhất (form tự điền lại, bản nháp Telegram dùng lại).

## Lịch sử thay đổi lược đồ

Chưa có thay đổi sau phiên bản đầu (2026-12-01).
