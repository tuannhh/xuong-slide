# Xưởng slide — hướng dẫn cho Claude

Ứng dụng chạy tại máy: form web + CLI + bot Telegram dựng bài trình chiếu từ tài liệu gốc bằng skill `misa-html-deck`.

**Bắt buộc trước khi sửa code:** đọc `memory-bank/11-coding-rules.md`, và dùng skill `misa-backend-standard` (quy chuẩn backend MISA). Memory-bank map 1:1 với mã nguồn: sửa code xong phải cập nhật tệp tương ứng trong `memory-bank/` và thêm một mục (kèm *why*) vào `memory-bank/10-development-history.md` trong cùng lượt.

- Bản đồ mã: `memory-bank/02-technology-stack.md`. Bẫy đã gặp: `memory-bank/09-technical-traps.md`.
- Xử lý thật ở `tools/pipeline.mjs` + `tools/deck.mjs`; `tools/web/server.mjs` và `tools/telegram.mjs` chỉ tạo việc.
- Không dependency npm. Sửa tệp mã bằng Write/Edit, không heredoc Bash (mất dấu `\`).
- Thử với dữ liệu riêng: `XSLIDE_DATA_DIR`, `XSLIDE_CONFIG_DIR`, `XSLIDE_OUTPUT_DIR`, `PORT`. Chạy `npm test` (34 kiểm thử, không tốn token).
- Không nới quyền của `claude -p` (chỉ Read/Write/Edit/Glob/Grep + `node check.mjs`). Không in/gửi token Telegram, Drive hay khoá dịch vụ.
- Dự án nằm trong `D:\MISA-project` (Google Drive đồng bộ): không xoá hàng loạt; không bật tự khởi động/UAC thay người dùng.
