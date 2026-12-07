# 11 — Quy tắc bắt buộc khi code

Áp dụng bộ quy chuẩn chung `misa-backend-standard` (6 nguyên tắc nền tảng: bảo mật > chịu lỗi > hiệu năng > tiện lợi; sửa đúng gốc + phạm vi nhỏ; không bịa; luôn backtest; bảo mật mặc định; module hoá). Dưới đây là quy tắc **riêng** của Xưởng slide.

1. **Xử lý thật nằm ở CLI/`pipeline.mjs`.** Server và bot chỉ tạo việc rồi gọi `deck.mjs run`. Không thêm logic nghiệp vụ vào `server.mjs` hay `telegram.mjs`.
2. **Mọi thiết lập từ ngoài (form, Telegram, CLI) đi qua `cleanSpec()`.** Thêm tuỳ chọn mới = sửa `SPEC_DEFAULT`, `cleanSpec`, `specFromArgs` (CLI), form (`web/`), `authorPrompt`/`applyDeckOptions` nếu ảnh hưởng slide, và `03`/`04`/`05`.
3. **Tuỳ chọn người dùng đã chốt do mã áp đặt**, không chỉ dặn Claude (`applyDeckOptions`, `appBlock`); gọi lại sau mỗi lượt Claude.
4. **Không nới quyền của Claude.** Danh sách `--allowedTools` giữ hẹp (xem `08`). Không thêm `Bash(*)`, `PowerShell`, hoặc quyền ghi ngoài `project/`.
5. **Không dùng thư viện npm** trừ khi bắt buộc và đã hỏi chủ dự án; dự án cố ý không có `dependencies`.
6. **Không `innerHTML`** ở `web/app.js` và `web/ui/*.js`. Dùng `h()` + `textContent`.
6a. **Tải tài liệu từ link chỉ đi qua `tools/links.mjs`** (chặn địa chỉ nội bộ, giới hạn kích thước/thời gian). Không `fetch` link người dùng ở nơi khác. HTML chỉ được đọc chữ bằng `extract.py`, không hiển thị/chạy.
6b. **Giao diện theo MDS:** không khai báo lại `--mds-*` (kể cả `:root{--…}` song song), không hard-code hex; không `<select>`/`<button>` trần tự style — dùng `mountSelect`, `button()` của `web/ui/mds-ui.js`; không sửa tay `web/mds/**` (chạy `tools/web/sync-mds.mjs`). `tools/test/web-ui.test.mjs` canh các điều này.
6c. **Codex (ảnh minh hoạ) chỉ đi qua `tools/codex.mjs`:** sandbox `read-only`, thư mục làm việc rỗng, prompt qua stdin; `jobs.json` của Claude là dữ liệu không tin cậy (qua `readJobs`). Kiểm thử luôn dùng `fake-codex.mjs`, không gọi codex thật.
7. **Mọi đường dẫn ghép từ giá trị ngoài** phải qua `jobs.jobDir` (kiểm `ID_RE`), `safeName`, hoặc kiểm `path.relative` (xem `inside()` trong `server.mjs`).
8. **Ghi JSON bằng `writeJsonAtomic`;** file chứa khoá/token dùng quyền `0o600` và nằm trong `CONF_DIR`.
9. **Việc dài chạy ở tiến trình con có thể huỷ** (`killTree`); mọi bước trong `runJob` gọi `check()`.
10. **Đa nền tảng:** dùng `platform.mjs` (`which`, `spawnBin`, `killTree`, `findBash`), không `shell: true`; đường dẫn đưa cho script bash đổi `\` thành `/`.
11. **Sửa tệp mã bằng công cụ Write/Edit, không heredoc Bash** (dấu `\` bị hỏng, xem bẫy 9). Tệp `.ps1` giữ BOM.
12. **Kiểm thử không chạm dữ liệu thật:** `XSLIDE_DATA_DIR`, `XSLIDE_CONFIG_DIR`, `XSLIDE_OUTPUT_DIR`, `PORT` riêng. Chạy `npm test` trước khi commit.
13. **Không xoá hàng loạt trong `D:\MISA-project`** (Google Drive đồng bộ); không bật/tắt tự khởi động hay tác vụ UAC thay chủ dự án.
14. **Cập nhật memory-bank trong cùng lượt** với thay đổi code, thêm một mục vào `10` kèm *why*.
15. **Không in, chép hay gửi khoá dịch vụ** (vd `MISA_GEMINI_SA`), token Telegram, token Drive. Không đưa email/tên người dùng vào yêu cầu gửi dịch vụ ngoài.
