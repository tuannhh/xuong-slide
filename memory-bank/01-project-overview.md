# 01 — Tổng quan dự án

## Dự án là gì

**Xưởng slide** là ứng dụng chạy tại máy, biến tài liệu gốc (Word, PDF, PowerPoint, Excel, HTML, văn bản, link tài liệu: Google Docs/Drive, Gamma, trang web) thành bài trình chiếu HTML tự chứa, kèm bản PDF và PPTX sửa được. Phần dựng slide dùng skill `misa-html-deck` (repo `tuannhh/html-presentation-skill-claude`); phần sáng tác nội dung và bố cục do Claude Code chạy ngầm (`claude -p`).

Ba cách vào, cùng một lõi xử lý:

1. **Form web** (`http://localhost:4760`): tải file (kể cả HTML) / nhập đường dẫn / dán nội dung / link tài liệu, chọn có dùng logo hay không + logo + vị trí, số trang, font, tone màu, viết hoa tiêu đề, thanh tiến trình, số trang, và (tuỳ chọn) nhờ Codex vẽ ảnh minh hoạ.
2. **CLI** `node tools/deck.mjs new --from ...`: xử lý thật nằm ở đây.
3. **Bot Telegram**: gửi file/link/đoạn chữ cho bot, chọn số trang, bấm Bắt đầu; xong bot gửi PDF/PPTX về.

## Đối tượng dùng

Chủ dự án (một người dùng, một máy Windows). Không có đăng nhập người dùng: máy chủ chỉ nghe `127.0.0.1`.

## Môi trường

| Môi trường | Ghi chú |
|---|---|
| Máy phát triển = máy chạy thật | Windows 11, Node ≥ 20 (máy này v26; script chụp trang của skill cần ≥ 22), Git Bash, Chrome/Edge, `claude` đã `/login` |
| Dữ liệu việc | `D:\MISA-project\xuong-slide\data\jobs\<id>\` (gitignore) |
| Kết quả | `D:\MISA-project\Xuong-slide-output\<yyyymmdd>-<slug>\` (đổi được ở Thiết lập) |
| Cấu hình theo máy | `~/.config/xuong-slide/` (ngoài repo): `settings.json`, `google.json`, `telegram.json`, `chay-nen.json` |

Ổ D theo quy tắc toàn cục của chủ dự án (ổ C hay đầy). Repo nằm trong vùng Google Drive đồng bộ (`D:\MISA-project`), vì vậy `data/` có thể bị đồng bộ lên Drive; xem `07`.

## Quan hệ với dự án khác

- **Xưởng phim** (`D:\MISA-project\xuong-phim`, repo `tuannhh/xuong-phim`): nguồn gốc của `platform.mjs`, `drive.mjs`, `telegram.mjs`, `autostart.mjs`, `boot.mjs`, `quan-tri.ps1`, `upload.mjs`, khung server. Đã sửa tên, cổng (4760), biến `XSLIDE_*`.
- **Skill `misa-html-deck`**: bắt buộc phải có trên máy (`~/.claude/skills/misa-html-deck` hoặc biến `XSLIDE_SKILL`).
