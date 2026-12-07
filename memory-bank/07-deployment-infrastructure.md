# 07 — Triển khai và hạ tầng

## Yêu cầu trên máy

Chạy `node tools/deck.mjs doctor` (hoặc Thiết lập → Kiểm tra máy): Node ≥ 22 (script chụp trang của skill), skill `misa-html-deck`, Python của skill (pymupdf, python-pptx, Pillow), Chrome/Edge, bash (Git for Windows), `claude` đã đăng nhập, `node` trong PATH; thêm mục **tuỳ chọn** `codex` (Codex CLI, để vẽ ảnh minh hoạ; thiếu thì doctor vẫn xanh, `optional: true`). Mỗi mục lỗi có dòng hướng dẫn sửa.

## Chạy

| Cách | Lệnh |
|---|---|
| Máy chủ + trang | `node tools/web/server.mjs` hoặc `start.cmd` → `http://localhost:4760` |
| CLI | `node tools/deck.mjs new --from tai-lieu.docx --pages 20 --theme ocean-fresh --logo logo.png --logo-pos top-right` |
| Kiểm thử | `npm test` |

Cổng đã có Xưởng slide khác: bản chạy tay thoát êm (mã 0); bản tự mở (`XSLIDE_AUTOSTART=1`) đứng chờ 10 giây/lần rồi tự nhận cổng.

## Biến môi trường

| Biến | Ý nghĩa | Mặc định |
|---|---|---|
| `PORT` | Cổng | 4760 |
| `XSLIDE_CONFIG_DIR` | Thư mục cấu hình theo máy | `~/.config/xuong-slide` |
| `XSLIDE_DATA_DIR` | Nơi chứa `jobs/`, `last-logo/` | `<repo>/data` |
| `XSLIDE_OUTPUT_DIR` | Thư mục kết quả mặc định | `D:\MISA-project\Xuong-slide-output` (Windows có ổ D) |
| `XSLIDE_SKILL` | Thư mục skill `misa-html-deck` | tìm trong `~/.claude|.codex|.agents|.copilot/skills/` |
| `XSLIDE_BASH` | bash để chạy `export_*.sh` | Git for Windows |
| `XSLIDE_CLAUDE_BIN`, `XSLIDE_CLAUDE_MODEL` | Lệnh/model Claude | `which claude`; model theo thiết lập |
| `XSLIDE_CODEX_BIN`, `XSLIDE_CODEX_MODEL`, `CODEX_HOME` | Lệnh Codex, model ghi đè (`-m`), thư mục dữ liệu Codex (nơi ảnh được lưu) | `which codex`; model/mức suy nghĩ theo `~/.codex/config.toml` của máy; `~/.codex` |
| `CHROME` | Đường dẫn Chrome/Edge | tự dò |
| `XSLIDE_TELEGRAM_BASE` | Địa chỉ Bot API (dùng khi thử với máy chủ giả) | `https://api.telegram.org` |

## Tự khởi động cùng Windows

Hai tầng (đều bật/tắt được ở Thiết lập hoặc bằng `node tools/deck.mjs autostart …`):

1. **Khi đăng nhập Windows** (`autostart on`): file `xuong-slide.vbs` trong thư mục Startup của người dùng chạy máy chủ ẩn. Không cần quyền quản trị.
2. **Khi bật máy, chưa cần đăng nhập** (`autostart boot-on`): tác vụ Task Scheduler "Xuong slide", loại S4U (chạy dù chưa đăng nhập, không lưu mật khẩu), tạo bằng `tools/windows/quan-tri.ps1` nâng quyền (Windows hỏi UAC một lần). Tác vụ chạy `node tools/boot.mjs <thư mục cấu hình>`; `boot.mjs` đọc `chay-nen.json` (`root, log, env`), đặt `PATH` + biến `XSLIDE_*`, ghi nhật ký riêng `…\xuong-slide\xuong-slide-nen.log`, rồi mở máy chủ ngay trong tiến trình đó. `XSLIDE_BOOT=1` khiến bot gửi tin "đã khởi động".

Chạy ở phiên 0 (S4U) không có PATH của người dùng: `winPath()` trong `autostart.mjs` ghép thư mục của node, claude, Git (`usr\bin`, `cmd`, `mingw64\bin`) để script bash của skill tìm được `dirname/mktemp/cp`.

Phần Docker còn sót từ Xưởng phim (`XSLIDE_DOCKER`) là nhánh vô hại, chưa dùng.

## Dữ liệu và đồng bộ Google Drive

`D:\MISA-project` được Google Drive đồng bộ nên `data/` (có thể lớn) cũng bị đồng bộ. Việc cũ hơn `keepJobs` (mặc định 30) tự bị dọn thư mục làm việc. **Không xoá hàng loạt** thư mục trong `D:\MISA-project` mà chưa hỏi chủ dự án (xoá sẽ lan lên Drive). Muốn tách `data/` khỏi đồng bộ: đặt `XSLIDE_DATA_DIR` sang thư mục ngoài vùng đồng bộ.

## Google Drive và Telegram (cấu hình một lần)

- Drive: tạo OAuth client kiểu "Desktop app" trong Google Cloud, dán JSON ở Thiết lập, bấm Kết nối. Redirect: `http://127.0.0.1:<cổng>/api/drive/callback`.
- Telegram: tạo bot với @BotFather, dán token ở Thiết lập, gửi `/start <mã>` cho bot.
