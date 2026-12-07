# Xưởng slide

Biến tài liệu gốc (Word, PDF, PowerPoint, Excel, HTML, văn bản, link tài liệu) thành bài trình chiếu **HTML tự chứa + PDF + PowerPoint sửa được**, bằng skill [`misa-html-deck`](https://github.com/tuannhh/html-presentation-skill-claude) và Claude Code chạy ngầm. Có form web, CLI, bot Telegram, Google Drive và tự chạy cùng Windows.

*English: a local app that turns source documents into HTML/PDF/PPTX decks using the `misa-html-deck` skill and headless Claude Code. Web form, CLI, Telegram bot, Google Drive upload, Windows autostart. UI text is Vietnamese.*

## Chạy nhanh

Yêu cầu: Windows (Linux/macOS chạy được phần lõi), Node ≥ 22, Git for Windows (có bash), Chrome hoặc Edge, Claude Code đã đăng nhập (`claude` rồi `/login`), skill `misa-html-deck` đã cài (và đã chạy `scripts/setup.sh` của skill một lần).

```powershell
node tools/deck.mjs doctor        # kiểm tra máy đủ công cụ chưa
node tools/web/server.mjs         # mở http://localhost:4760   (hoặc bấm đúp start.cmd)
```

## Form web (http://localhost:4760)

1. **Tài liệu gốc**: tải file lên (kể cả HTML), nhập đường dẫn trên máy, dán nội dung, hoặc link tài liệu — Google Docs/Slides/Sheets/Drive, Gamma, trang web công khai, link thẳng tới file (dùng được nhiều cách cùng lúc).
2. **Logo** (PNG/JPG/WEBP) + **vị trí**: trên/dưới × trái/giữa/phải.
3. **Số trang**: giữ nguyên bản gốc, để Claude tự sáng tạo, hoặc chọn số trang (3–80, máy kiểm đúng số này).
4. **Giao diện**: tone màu (theme), màu nhấn, font tiêu đề/nội dung, viết hoa tiêu đề, hiện thanh tiến trình, hiện số trang.
5. Tên bài, yêu cầu thêm, cho phép tra web, **vẽ ảnh minh hoạ bằng Codex** (tuỳ chọn, cần Codex CLI đã đăng nhập; dùng hạn mức ảnh của tài khoản Codex, tối đa 8 ảnh/bài, lỗi hay hết hạn mức thì bài vẫn xuất bình thường), xuất PDF/PPTX, lưu Google Drive, model Claude.

Trang **Thiết lập**: thư mục kết quả (mặc định `D:\MISA-project\Xuong-slide-output`), model Claude, kiểm tra máy, Telegram, Google Drive, tự khởi động cùng Windows.

## CLI

Xử lý thật nằm ở CLI; form và Telegram chỉ tạo việc rồi gọi nó.

```powershell
node tools/deck.mjs new --from D:\Tai-lieu\bai.docx --pages 20 --theme ocean-fresh --font-head google-sans --upper --logo D:\logo.png --logo-pos top-right
node tools/deck.mjs new --from bai.pdf --pages keep --no-progress --no-page-number
node tools/deck.mjs new --text "nội dung dán" --pages auto --drive
node tools/deck.mjs list | status <mã> | log <mã> | cancel <mã> | themes | fonts | doctor
```

Danh sách cờ đầy đủ: `node tools/deck.mjs help`. Kết quả nằm ở `<thư mục kết quả>\<yyyymmdd>-<tên>\` gồm `.html`, `.pdf`, `.pptx`.

## Telegram

Tạo bot với @BotFather → dán token ở Thiết lập → gửi `/start <mã 6 số>` cho bot. Sau đó gửi file/link tài liệu/đoạn chữ dài cho bot: bot lập bản nháp, bạn chọn số trang rồi bấm Bắt đầu; xong bot gửi PDF/PPTX về. Lệnh: `/giup /trangthai /danhsach /lay /huy /huybo`. Mỗi ứng dụng nên dùng bot riêng.

## Google Drive

Tạo OAuth client kiểu **Desktop app** ở Google Cloud, dán JSON ở Thiết lập, bấm Kết nối. Kết quả vào thư mục `Xưởng slide` trên Drive của bạn; tuỳ chọn thêm quyền đọc để lấy tài liệu từ link riêng tư.

## Tự khởi động cùng Windows

Ở Thiết lập hoặc bằng lệnh `node tools/deck.mjs autostart on|off|boot-on|boot-off|status`:
- **Khi đăng nhập Windows**: không cần quyền quản trị.
- **Khi bật máy, chưa cần đăng nhập** (Task Scheduler, Windows hỏi UAC một lần): trang `http://localhost:4760` và bot Telegram luôn sẵn, không cần mở Claude hay trình duyệt.

## Kiểm thử

```powershell
npm test
```

68 kiểm thử: làm sạch thiết lập, CSS 6 vị trí logo, prompt, kho việc, CLI, đọc tài liệu, và tích hợp máy chủ thật với claude giả + Bot API Telegram giả (không tốn token, không chạm dữ liệu thật).

## Lưu ý

- Mặc định Claude có thể tra web để bổ sung số liệu; **tắt** tuỳ chọn này với tài liệu bảo mật. Luôn kiểm tra lại số liệu, trích dẫn và căn cứ pháp lý trong slide trước khi dùng.
- Font Google Sans là font độc quyền của Google; dùng nội bộ, xem điều khoản trước khi phát hành rộng.
- Tri thức dự án (kiến trúc, bẫy kỹ thuật, quy tắc code): thư mục [`memory-bank/`](memory-bank/README.md).
