# 02 — Công nghệ và kiến trúc

## Công nghệ

| Thành phần | Chọn | Lý do |
|---|---|---|
| Runtime | Node.js ESM, **không phụ thuộc npm** (`package.json` không có `dependencies`) | Cài không cần mạng, ít gì hỏng; giống Xưởng phim |
| Máy chủ | `node:http` thuần | Một người dùng, vài route |
| Giao diện | HTML + CSS + JS thuần (`web/`), MISA Design System 2.0 (token/theme/font Inter chép từ skill vào `web/mds`, icon Tabler), chỉ desktop | Chạy offline, không bước build; đồng bộ bằng `node tools/web/sync-mds.mjs` |
| Dựng slide | Skill `misa-html-deck`: `build.py`, `export_pdf.sh`, `export_pptx.sh`, `contact_sheet.mjs`, `check_layout.mjs` | Tái dùng đúng công cụ đã kiểm chứng |
| Python | venv của skill (`skill/.venv`) cho `build.py` và `tools/extract.py` | Có sẵn pymupdf, python-pptx, Pillow |
| Chụp trang | Chrome/Edge qua CDP (do skill gọi) | PDF/PPTX cần render thật |
| AI | `claude -p --output-format stream-json` (Claude Code) | Dùng gói đăng nhập sẵn trên máy, không cần khoá API |
| Ảnh AI (tuỳ chọn) | `codex exec --json` (Codex CLI) + skill `imagegen` | Dùng hạn mức ảnh của tài khoản Codex trên máy, không cần khoá API; không có codex thì bỏ qua |
| Lưu trữ | File JSON trên đĩa (không CSDL) | Một người dùng, việc ít; xem `03` |
| Google Drive | OAuth loopback + PKCE, scope `drive.file` (+ `drive.readonly` tuỳ chọn) | Không cần máy chủ trung gian |
| Telegram | Bot API, long polling `getUpdates` | Không cần mở cổng/IP tĩnh |
| Tự chạy | Startup `.vbs` + Task Scheduler (S4U) | Chạy khi bật máy không cần đăng nhập |

## Sơ đồ

```
 Form web ─┐                              ┌─ Claude Code (claude -p) soạn slides.html + notes.json
 Telegram ─┼─► tools/web/server.mjs ─► jobs.mjs (status/spec/log)    ▲
 CLI ──────┘        │  queue.mjs (1 việc/lúc)                          │
                    └─ spawn: node tools/deck.mjs run <id> ─► pipeline.mjs
                         prepare(extract.py) → scaffold → author → verify/build → lint → export → Drive → Telegram
```

Trạng thái giữa các tiến trình đi qua `data/jobs/<id>/status.json` (ghi nguyên tử), nên server, CLI con và bot cùng thấy một sự thật.

## Bản đồ mã nguồn

| Tệp | Vai trò |
|---|---|
| `tools/platform.mjs` | Đa nền tảng: `which`, `spawnBin`, `killTree`, `findBash`, `isMain` |
| `tools/config.mjs` | Đường dẫn, cổng, `loadSettings/saveSettings`, `writeJsonAtomic` |
| `tools/skill.mjs` | Tìm skill, danh sách theme/font, dựng khung dự án (`scaffold`), chép `reference/` |
| `tools/options.mjs` | Lược đồ + làm sạch thiết lập (`cleanSpec`), 6 vị trí logo, giới hạn số trang |
| `tools/jobs.mjs` | Kho việc trên đĩa, nhật ký, tiến độ, dọn việc cũ, khôi phục sau khi tắt máy |
| `tools/sources.mjs` + `extract.py` | Gom tài liệu (upload, đường dẫn, Drive, dán) rồi đọc ra `source.md` |
| `tools/claude.mjs` | Chạy `claude -p`, đọc stream-json |
| `tools/pipeline.mjs` | Toàn bộ pipeline một việc; prompt cho Claude |
| `tools/deckcheck.mjs` | Chép vào mỗi dự án thành `check.mjs` (build + ảnh lưới + lint) cho Claude gọi |
| `tools/deck.mjs` | CLI |
| `tools/queue.mjs` | Hàng đợi một việc/lúc, spawn CLI |
| `tools/web/server.mjs` | HTTP API + phục vụ `web/` |
| `tools/telegram.mjs` | Bot Telegram |
| `tools/drive.mjs` | Google Drive |
| `tools/autostart.mjs`, `boot.mjs`, `windows/quan-tri.ps1` | Tự khởi động cùng Windows |
| `tools/doctor.mjs` | Kiểm tra máy đủ công cụ |
