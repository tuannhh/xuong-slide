# 04 — Tham chiếu API, CLI và lệnh Telegram

## HTTP API (`tools/web/server.mjs`, cổng 4760, chỉ `127.0.0.1`)

**Quy tắc chung:** header `Host` phải là `localhost` hoặc `127.0.0.1`. Mọi yêu cầu khác `GET` phải có header `x-xslide: 1` và (nếu có `Origin`) cùng host. Lỗi trả `{error}` với mã 400/403/404/409/413/500. Không có đăng nhập (một người dùng, chỉ nghe loopback).

| Phương thức + đường dẫn | Việc | Ghi chú |
|---|---|---|
| `GET /`, `/app.js`, `/style.css`, `/favicon.svg`, `/mds/**`, `/ui/**` | Giao diện | Danh sách trắng (`STATIC`, dựng lúc khởi động; `/mds` và `/ui` chỉ nhận `.css/.js/.woff2`), không phục vụ file tuỳ ý |
| `GET /api/meta` | Theme, font, vị trí logo, giới hạn số trang, model, mặc định, thiết lập, form lần trước, `steps`, `codex` (máy có lệnh codex không) | Form dựng từ đây |
| `GET /api/doctor` | Kết quả `doctor.checks()` | |
| `GET/PUT /api/settings` | Đọc/lưu `outputDir`, `ai`, `driveUpload`, `keepJobs` | `outputDir` phải tuyệt đối và ghi được |
| `GET /api/last-logo?name=` | Ảnh logo gần nhất | Chỉ png/jpg/webp, tên qua `safeName` |
| `GET /api/jobs` | 60 việc gần nhất + vị trí hàng đợi | |
| `POST /api/jobs` `{spec, source, start}` | Tạo việc (nháp, hoặc xếp hàng nếu `start`) | `source` ∈ web/telegram; `web` lưu `settings.form` |
| `GET /api/jobs/:id` | Chi tiết (kèm `spec`, `uploads`) | |
| `GET /api/jobs/:id/log?from=` | Nhật ký từ byte `from` → `{text,next,state}` | |
| `GET /api/jobs/:id/sheet` | Ảnh lưới các trang (`review/sheet.jpg`) | |
| `GET /api/jobs/:id/logo` | Logo của việc | |
| `GET /api/jobs/:id/file?kind=html\|pdf\|pptx` | Tải kết quả | Đường dẫn lấy từ `status.outputs`, phải nằm trong `outputs.dir` |
| `PUT /api/jobs/:id/spec` | Sửa thiết lập (chỉ khi `draft`) | |
| `POST/DELETE /api/jobs/:id/upload?name=` | Thêm/xoá file tài liệu (thân = byte thô) | Chỉ `draft`; đuôi trong `SRC_EXT`; ≤ 300 MB |
| `POST/DELETE /api/jobs/:id/logo?name=` | Đặt/bỏ logo | png/jpg/webp ≤ 10 MB; **không nhận SVG** |
| `POST /api/jobs/:id/start` hoặc `/retry` | Xếp hàng (draft, error, cancelled, done) | 409 nếu đang chờ/chạy; 400 nếu chưa có nguồn |
| `POST /api/jobs/:id/cancel` | Huỷ (đang chạy hoặc đang chờ) | |
| `POST /api/jobs/:id/open` | Mở thư mục kết quả bằng explorer | |
| `DELETE /api/jobs/:id` | Xoá việc (không xoá file kết quả đã xuất) | 409 nếu đang chờ/chạy |
| `GET/PUT /api/autostart` | Tự mở khi đăng nhập (`.vbs` Startup) | |
| `PUT /api/autostart/boot` `{on}` | Chạy khi bật máy (Task Scheduler; Windows hỏi UAC) | |
| `GET/PUT/DELETE /api/telegram` | Trạng thái / `{token}` hoặc `{notify}` / gỡ bot | |
| `POST /api/telegram/unlink`, `/test` | Huỷ liên kết / gửi tin thử | |
| `GET /api/drive`, `PUT/DELETE /api/drive/client`, `POST /api/drive/connect`, `/disconnect`, `GET /api/drive/callback` | Kết nối Google Drive (OAuth loopback) | Token không bao giờ trả về trình duyệt |

## CLI (`node tools/deck.mjs`)

`new` (tạo + chạy ngay), `run <id>`, `list`, `status <id>`, `log <id>`, `cancel <id>`, `themes`, `fonts`, `settings`, `doctor`, `autostart on|off|status|restart|boot-on|boot-off`.

Cờ của `new` (khớp từng lựa chọn trên form): `--from` (lặp lại được; đường dẫn, hoặc link http(s) tới tài liệu), `--text`, `--paste-file`, `--title`, `--logo`, `--logo-pos top-left|top-center|top-right|bottom-left|bottom-center|bottom-right`, `--no-logo`, `--ai-images` (nhờ Codex vẽ ảnh minh hoạ), `--ai-images-max <1-8>`, `--pages auto|keep|<số>`, `--theme <id|auto>`, `--accent #RRGGBB`, `--font-head`, `--font-body`, `--upper`, `--no-progress`, `--no-page-number`, `--no-web`, `--notes`, `--no-pdf`, `--no-pptx`, `--drive`, `--model`, `--effort`, `--spec file.json`, `--no-run`.

Mã thoát: 0 khi xong, 1 khi lỗi/huỷ.

## Bot Telegram (`tools/telegram.mjs`)

Liên kết: gửi `/start <mã 6 số>` (mã hiện ở trang Thiết lập). Chỉ chat đã liên kết được phục vụ; chat khác bị bỏ qua.

| Lệnh / hành động | Việc |
|---|---|
| Gửi file Word/PDF/PPTX/Excel/HTML/TXT (≤ 20 MB, giới hạn của bot) | Lập bản nháp, hiện nút chọn số trang + Bắt đầu |
| Gửi link tài liệu (tin chỉ gồm link, kèm ≤ 120 ký tự ghi chú) / đoạn chữ ≥ 200 ký tự | Thêm vào bản nháp; tin dài có chèn link giữa bài vẫn là nội dung dán |
| `/giup`, `/trangthai`, `/danhsach` | Hướng dẫn, việc đang chạy, việc gần đây |
| `/lay [mã] [pdf\|pptx\|html]` | Gửi file kết quả (≤ 49 MB) |
| `/huy`, `/huybo` | Huỷ việc đang chạy; bỏ bản nháp |

Bản nháp Telegram dùng thiết lập form lần trước (`settings.form`) và gọi API của chính máy chủ bằng `x-xslide`. Bot báo khi xong/lỗi/khởi động theo `notify`.
