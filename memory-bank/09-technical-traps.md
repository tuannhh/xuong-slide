# 09 — Bẫy kỹ thuật

## 1. Claude bị chặn lệnh Shell ngoài `node check.mjs` và tự "xoay xở"

**Triệu chứng:** nhật ký có dòng `▸ Chạy cd …; grep …` hoặc `▸ PowerShell`, rồi Claude báo "The command needs approval". Có lần Claude kết luận "chưa chạy được `node check.mjs`" dù ứng dụng vẫn build được.
**Nguyên nhân gốc rễ (đã xác minh khi chạy thử 2026-12-01):** `claude -p` không có người duyệt nên mọi lệnh ngoài `--allowedTools` bị từ chối; Claude thử `cd`, `ls`, `grep`, `cat > file <<EOF`, rồi dùng công cụ khác. Lệnh ghép (`cd … && …`) không khớp tiền tố `Bash(node check.mjs:*)`.
**Xử lý:** `authorPrompt`/`fixPrompt` dặn rõ chỉ chạy đúng `node check.mjs`, dùng Read/Glob/Grep/Write/Edit cho phần còn lại. `claude.mjs` ghi `permission_denials` của kết quả vào nhật ký ("Bị chặn … lệnh"). Build, đếm trang, notes, lint, xuất file do ứng dụng chạy nên không phụ thuộc Claude có tự kiểm được hay không.
**Bài học:** không nới `Bash(*)` để "đỡ bị chặn" (rủi ro tiêm chỉ thị từ tài liệu); chuyển bước quan trọng sang phía ứng dụng.

## 2. Claude sửa nhầm khoá người dùng đã chốt

**Triệu chứng:** theme/font/logo/`title_case` trong `deck.json` hoặc khối CSS `xuong-slide` bị đổi sau lượt Claude.
**Xử lý:** `applyDeckOptions` + `writeCustomCss` chạy lại **sau mỗi** lượt Claude (3 chỗ trong `runJob`) và trước build; khối CSS dùng cặp dấu `/* xuong-slide:begin … */ … /* xuong-slide:end */`, phần Claude viết nằm bên dưới.
**Bài học:** ràng buộc của người dùng phải do mã áp đặt lại, không chỉ nhờ vào lời dặn trong prompt.

## 3. `pagesHint` chỉ có với đúng một PDF/PPTX

**Triệu chứng:** chọn "Giữ nguyên số trang" với file Word nhưng không có số trang để ép.
**Nguyên nhân:** Word không có số trang cố định; nhiều file thì không biết lấy file nào. `extract.py` chỉ đặt `pagesHint` khi có đúng một PDF/PPTX đọc được số trang.
**Xử lý:** `pipeline.mjs` chỉ ép số khi có `pagesHint`; ngược lại Claude "giữ cấu trúc mục của bản gốc". Giao diện ghi rõ điều này ở lựa chọn.

## 4. PDF toàn ảnh không có chữ

**Triệu chứng:** `source.md` gần như rỗng với PDF xuất từ slide ảnh (vd bản PDF 21 trang của hội thảo thuế).
**Xử lý:** prompt dặn "trang PDF không có chữ thì đọc thẳng PDF gốc bằng Read (tham số pages)"; `source/original/` giữ bản gốc (≤ 60 MB). `prepare()` chỉ báo lỗi khi **không** tài liệu nào dùng được.

## 5. Python không có trong PATH, và `-I` cô lập

Dùng Python của venv skill (`skillPython()`), luôn truyền `-X utf8 -I` để không nạp mã từ thư mục hiện hành. Trong Git Bash, đường dẫn `/c/Users/...` **không** dùng được cho Python/Node Windows: dùng dạng `C:/Users/...` (hoặc `cygpath -w`).

## 6. Script `export_*.sh` chạy dưới Task Scheduler (phiên 0)

**Triệu chứng:** xuất PDF/PPTX lỗi khi máy chủ do tác vụ chạy-khi-bật-máy khởi động, nhưng chạy tay thì ổn.
**Nguyên nhân:** phiên S4U không có PATH của người dùng nên bash không thấy `dirname`, `mktemp`, `cp`, `node`.
**Xử lý:** `winPath()` trong `autostart.mjs` ghép thư mục của node, claude và Git (`usr\bin`, `cmd`, `mingw64\bin`) vào `env.PATH` trong `chay-nen.json`. **Chưa kiểm chứng đầu-cuối** (cần UAC của chủ dự án).

## 7. Tác vụ S4U và việc tắt tiến trình

Tài khoản thường không tự tắt được tiến trình chạy nền kiểu S4U; vì vậy `boot.mjs` mở máy chủ **ngay trong tiến trình node** mà Task Scheduler chạy (không qua `cmd.exe`) để Task Scheduler dừng/chạy lại đúng tiến trình (kế thừa từ Xưởng phim, bẫy 30).

## 8. PowerShell 5.1 đọc UTF-8 không BOM sai dấu

`tools/windows/quan-tri.ps1` phải lưu **có BOM**. Khi sửa bằng công cụ khác, kiểm tra lại ký tự đầu tệp là `EF BB BF`.

## 9. Shim npm của `claude`

`which('claude')` trên Windows trả về `claude.cmd`; `resolveShim` lần theo shim tới `.exe`/`.js` thật để `spawn` không cần shell (tránh lỗi trích dẫn tham số tiếng Việt). Regex nằm trong `platform.mjs` — khi sửa bằng heredoc Bash, dấu `\` bị nuốt và regex hỏng (đã gặp); sửa tệp mã bằng công cụ Write/Edit, không bằng heredoc.

## 10. Biến môi trường `CLAUDE*` của phiên Claude Code đang mở

Khi máy chủ được chạy từ một phiên Claude Code, `claude -p` con thừa hưởng `CLAUDE*`/`ANTHROPIC_BASE_URL` và dùng nhầm phiên. `cleanEnv()` bỏ các biến này (giữ `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_OAUTH_TOKEN`).

## 11. `claude -p` báo phiên đăng nhập hết hạn

`is_error: true` dù mã thoát 0. `runClaude` coi `result.is_error` là lỗi và hiện hướng dẫn "chạy `claude`, gõ `/login`, rồi Làm lại" (kế thừa từ Xưởng phim, bẫy 6).

## 12. Telegram `getUpdates` xung đột (409)

Mỗi bot chỉ được một nơi hỏi tin. Máy khác (hoặc Xưởng phim dùng chung token) đang hỏi → 409. `telegram.mjs` hiện cảnh báo "bot đang được máy khác dùng" và thử lại sau 30 giây. **Mỗi ứng dụng nên có bot riêng.**

## 13. `<label>` bọc nhóm nút kích hoạt nút đầu tiên

Kế thừa từ Xưởng phim: không bọc nhóm nút bằng `<label>`; chỉ dùng `<label>` quanh đúng một input.

## 15. Giao diện MDS: các bẫy đã gặp

- **`STATIC` dựng lúc khởi động:** thêm/xoá tệp trong `web/mds` hoặc `web/ui` cần khởi động lại máy chủ. Bản chạy qua tự khởi động giữ giao diện cũ cho đến khi `node tools/deck.mjs autostart restart` (chỉ khi không có việc đang chạy).
- **Đổi hash không nạp lại JS:** kiểm thử trình duyệt phải `navigate` URL đầy đủ để lấy mã mới.
- **`.mds-radio input`** từng ẩn luôn ô số `#pcount`; selector phải là `.mds-radio>input` (con trực tiếp).
- **Toast bị header che** nếu `top` không cộng chiều cao header; dùng `calc(var(--mds-layout-header-h) + 8px)`.
- **`--mds-space-16` không tồn tại** trong token (bài kiểm thử token đã bắt); dùng `16px`. Mọi `var(--mds-…)` mới phải có trong `tokens.css`/theme.
- **Animation toast bị dừng** khi pane trình duyệt ẩn, nên đo vị trí lúc đó có thể lệch 24px; không phải lỗi.

## 14. Kiểm thử không được đụng dữ liệu thật

Chạy máy chủ thử với `XSLIDE_DATA_DIR`, `XSLIDE_CONFIG_DIR`, `PORT` riêng (xem `tools/test/`). Nếu không, `settings.json`/`telegram.json` thật của chủ dự án bị ghi đè. Việc xuất file vẫn ghi vào `outputDir` trong `settings.json` của thư mục cấu hình đang dùng; với cấu hình thử trống thì là thư mục mặc định `D:\MISA-project\Xuong-slide-output` — đặt `XSLIDE_OUTPUT_DIR` khi thử.
