# Xưởng slide — hướng dẫn cho agent (Codex, Antigravity, VS Code…)

Xem `CLAUDE.md` (cùng nội dung) và `memory-bank/README.md`. Tóm tắt:

- Đọc `memory-bank/11-coding-rules.md` trước khi sửa; cập nhật `memory-bank/` cùng lượt với thay đổi code.
- Lõi xử lý: `tools/pipeline.mjs` + CLI `tools/deck.mjs`. Server/Telegram chỉ tạo việc.
- Không thêm dependency npm; không nới quyền `claude -p`; không in token/khoá.
- Kiểm thử: `npm test` (dùng claude giả, không tốn token).
