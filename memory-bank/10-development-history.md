# 10 — Lịch sử phát triển

Mục mới thêm lên đầu hoặc cuối theo thứ tự thời gian; mỗi mục có *Why*.

---

### 1. Dựng Xưởng slide: form + CLI + Google Drive + Telegram + tự khởi động cùng Windows (2026-12-01)

**Yêu cầu (chủ dự án):** biến quy trình làm slide bằng skill `misa-html-deck` (đã dùng thủ công cho bài "Chuyên đề 1 Hội thảo Thuế") thành ứng dụng có form UI, phần xử lý là CLI. Người dùng chọn: tài liệu (tải lên / đường dẫn / dán / link Drive), logo + 1 trong 6 vị trí, số trang (tuỳ chọn số / để Claude tự quyết / giữ nguyên bản gốc), font, viết hoa tiêu đề, hiện tiến trình, hiện số trang, tone màu. Thêm Google Drive, điều khiển qua Telegram, tự chạy cùng Windows "giống Xưởng phim", memory-bank theo `misa-backend-standard`, commit + push GitHub.

**Đã làm:**
- Repo mới `xuong-slide` (không nhét vào repo skill), mô phỏng Xưởng phim: không dependency npm, cấu hình theo máy ở `~/.config/xuong-slide/`, việc lưu trong `data/jobs/<id>/`.
- Lõi xử lý ở `tools/pipeline.mjs` + CLI `tools/deck.mjs`; server (`tools/web/server.mjs`) và bot (`tools/telegram.mjs`) chỉ tạo việc rồi spawn CLI qua hàng đợi một việc/lúc (`tools/queue.mjs`).
- Giao diện `web/` (form 5 phần, xem trước bố cục, danh sách/chi tiết việc, Thiết lập).
- `tools/drive.mjs`, `autostart.mjs`, `boot.mjs`, `windows/quan-tri.ps1`, `platform.mjs`, `upload.mjs` chép từ Xưởng phim rồi đổi tên/cổng 4760/biến `XSLIDE_*`.
- `tools/extract.py`: đọc docx/pdf/pptx/xlsx/txt/md/csv thành `source.md` + ảnh.
- Bộ kiểm thử `tools/test/` (xem dưới), `memory-bank/`, `README.md`, `CLAUDE.md`, `AGENTS.md`, `start.cmd`.

**Quyết định và lý do (Why):**
- *Ứng dụng áp đặt lại các tuỳ chọn người dùng (theme/font/logo/hoa/ẩn-hiện) bằng mã sau mỗi lượt Claude*, thay vì chỉ dặn trong prompt: Claude từng có thể sửa nhầm `deck.json`; tuỳ chọn người dùng là ràng buộc cứng.
- *Vị trí logo và ẩn/hiện tiến trình + số trang qua khối CSS sinh sẵn trong `src/custom.css`* (cặp dấu `xuong-slide:begin/end`), không sửa skill: không phụ thuộc phiên bản skill và gọi lại bao nhiêu lần cũng được.
- *Số trang do máy kiểm* (đếm `<section class="slide`), lệch thì cho Claude một lượt sửa: chủ dự án yêu cầu "đúng số trang"; không tin lời Claude.
- *Claude chỉ có Read/Write/Edit/Glob/Grep và đúng một lệnh Bash `node check.mjs`*; build/xuất/lint do ứng dụng chạy: tài liệu người dùng là dữ liệu không đáng tin (tiêm chỉ thị); tránh `Bash(*)`.
- *Mặc định model `sonnet`, mức `medium`* (tiền lệ Xưởng phim): chạy thật 5 trang tốn khoảng $0,6; chủ dự án đổi được ở Thiết lập hoặc từng việc.
- *Hàng đợi một việc/lúc*: Claude + Chrome nặng, chạy song song dễ tranh tài nguyên; trạng thái trong `status.json` nên khởi động lại không mất.
- *Chủ dự án muốn chạy khi bật máy không cần đăng nhập*: tái dùng đúng cơ chế đã chạy ở Xưởng phim (S4U + `boot.mjs`), thêm Git `usr\bin` vào PATH vì script bash của skill cần.
- *Telegram dùng long polling và bản nháp có nút chọn số trang*: không cần mở cổng; phù hợp thao tác từ điện thoại.
- *SVG bị từ chối làm logo/tài liệu*: Pillow đọc logo và SVG có thể chứa mã.

**Đã kiểm chứng (2026-12-01):**
- Chạy thật qua form với Claude thật (sonnet/low, 5 trang, tiêu đề hoa, không tiến trình/số trang, theme do Claude chọn): ra HTML 5 trang, PDF 5 trang, PPTX 5 slide; ảnh lưới hiện đúng trên trang chi tiết.
- Vị trí logo: dựng lại thật hai vị trí (dưới-giữa, trên-trái) và xem ảnh lưới bằng mắt — đúng chỗ, không đè chân trang; cụm 3 logo rộng được co theo tỉ lệ.
- Chế độ `keep` với PPTX 21 trang (CLI, claude giả): `pagesHint` 21 → ra đúng 21 slide.
- `npm test`: kiểm `cleanSpec`, CSS logo cho 6 vị trí, ẩn/hiện, prompt, jobs/recover/prune, CLI, `extract.py`; kiểm tích hợp máy chủ thật (claude giả + Bot API Telegram giả): bảo vệ Host/Origin/`x-xslide`, upload (đuôi lạ, SVG, tên thoát thư mục), hàng đợi một việc/lúc, huỷ, vòng sửa số trang, tải file, Telegram từ liên kết mã → chat lạ bị bỏ qua → file → bản nháp → chọn số trang → bắt đầu → báo xong → `/danhsach` `/lay`.

**Chưa kiểm chứng (cần tài khoản/quyền của chủ dự án):** bot Telegram thật (cần token), kết nối Google Drive thật (cần OAuth client), bật tự khởi động và tác vụ lúc bật máy (cần bấm UAC; chỉ chạy được `autostart status`), PDF/PPTX trong lần chạy tích hợp (đã tắt để nhanh; đã chạy thật ở lần thử form).

**Tài liệu cập nhật kèm theo:** toàn bộ `memory-bank/` (tạo mới), `README.md`, `CLAUDE.md`.

---

### 2. Chặn và ghi nhật ký lệnh Shell ngoài danh sách (2026-12-01)

**Vấn đề:** trong lần chạy thật, Claude thử `cd`, `ls`, `grep`, `cat > file`, `PowerShell` và bị chặn ("needs approval"), rồi báo không tự kiểm được.
**Đã làm:** `authorPrompt`/`fixPrompt` dặn rõ chỉ chạy đúng `node check.mjs`; `claude.mjs` ghi `permission_denials` vào nhật ký.
**Why:** xác minh quyền hẹp đang hoạt động (an toàn) và bớt lượt Claude phí; không nới quyền. **Tài liệu:** `08`, `09` (bẫy 1).

---

### 5. Công tắc dùng logo, "Link tài liệu", file HTML đính kèm (2026-12-07)

**Yêu cầu:** (1) lựa chọn có dùng logo trong bài; (2) "Link Google Drive" đổi thành "Link tài liệu" vì thực tế có thể là Google Docs, Gamma…; (3) file đính kèm có thể là HTML vì chủ dự án làm nhiều tài liệu dưới dạng HTML.
**Đã làm:** `spec.logo.use` (công tắc trên form, cờ `--no-logo`, `logoOn()` ở pipeline/Telegram); `spec.sources.links` thay `driveLinks` (đọc được dữ liệu cũ), `tools/links.mjs` tải Google (qua Drive) hoặc trang/tệp web công khai; `extract.py` đọc HTML (chữ nhìn thấy, chia "### Slide N" cho deck HTML, đếm số trang); `SRC_EXT`/form/Telegram nhận `.html/.htm`. Telegram nhận mọi link http(s) khi tin chỉ gồm link.
**Why:** giữ file logo nhưng tắt được (không phải xoá rồi chọn lại); link tài liệu đa dạng hơn Drive; HTML là định dạng nguồn thật của chủ dự án. Tải link từ máy chủ là bề mặt SSRF mới nên chặn địa chỉ nội bộ và giới hạn kích thước/thời gian (xem `08`).
**Đã kiểm:** `npm test` (thêm `links-html.test.mjs`, ca upload HTML + `links` + `logo.use` trong e2e); đọc thử deck HTML thật 21 slide cho đúng 21 trang; giao diện trên trình duyệt (công tắc logo, tab link, báo lỗi link, nhận .html/từ chối .exe).
**Chưa kiểm:** link Gamma/Google thật (cần link công khai/tài khoản), trang nạp bằng JavaScript.

---

### 6. Vẽ ảnh minh hoạ bằng Codex (tuỳ chọn) (2026-12-07)

**Yêu cầu:** "nếu trên máy người dùng có Codex thì tận dụng skill và quota tạo ảnh của Codex (model terra 6.1 medium)" → chủ dự án chốt "Làm đi".
**Đã làm:** `spec.illustrations {use, max}` (công tắc + số ảnh tối đa trên form, `--ai-images[-max]` ở CLI); `tools/codex.mjs` (`readJobs`, `runCodexImage`, `generateImages`, `missingRefs`); `pipeline.mjs` chèn bước vẽ ảnh sau mỗi lượt Claude, thêm mục "ẢNH MINH HOẠ" vào `authorPrompt` và cho phép sửa `jobs.json` (khi tắt vẫn dặn "không tạo ảnh AI"); `doctor` thêm mục tuỳ chọn `codex`; `meta.codex` khoá công tắc khi máy không có codex; `codex.test.mjs` (14 ca, dùng `fake-codex.mjs` và `fake-claude` mở rộng).
**Why:** hạn mức ảnh của Codex đã trả sẵn trong gói của chủ dự án, không cần khoá API/Gemini như `gen_images.py` của skill. Claude khai báo ảnh cùng lúc soạn slide (biết trang nào cần) rồi ứng dụng vẽ — thay vì Claude tự gọi codex — để giữ quyền Claude hẹp (không thêm Bash) và để lỗi/hết hạn mức không làm hỏng bài (cảnh báo + Claude gỡ khung ảnh trống). Mặc định tắt vì mỗi ảnh ~1 phút và tốn hạn mức. Không ép model: dùng cấu hình sẵn của Codex trên máy.
**Đã kiểm:** `npm test`; chạy thật một lần `generateImages` với codex thật (1 ảnh, 44 giây, PNG 1,3 MB đúng nội dung, đúng phong cách yêu cầu); giao diện trên trình duyệt (công tắc, ô số ảnh, tóm tắt, chi tiết việc).
**Đã chạy thật cả dây chuyền (2026-12-07):** link Google Sites `…/misa-amis-longriver/full-page-embed`, 12 trang, tối đa 4 ảnh, không tra web, chỉ xuất HTML. Lần đầu link chỉ ra 296 ký tự vì nội dung nằm trong `data-code` của khung nhúng → thêm `embeddedDocs` (xem `09` #18) rồi đọc được 18.118 ký tự. Kết quả: 12 slide theme `ocean-fresh` (Claude tự chọn), Claude khai báo 3 ảnh (bìa, trang AI, trang cảm ơn), Codex vẽ đủ 3 ảnh trong 47–60 giây (chạy 2 ảnh song song), ảnh nhúng vào HTML (~1,1 MB), bố cục sạch sau một lượt sửa, tổng ~$1,2 Claude và 3 ảnh hạn mức Codex, ~11 phút. Không có cảnh báo.
**Chưa kiểm:** chế độ Codex chưa đăng nhập (chỉ qua codex giả); xuất PDF/PPTX của bài có ảnh Codex.

---

### 4. Đổi giao diện sang MISA Design System 2.0, chỉ desktop (2026-12-07)

**Yêu cầu:** "đổi UI sang dùng misa design system, không cần bản mobile".
**Đã làm:** viết lại `web/index.html`, `web/style.css`, `web/app.js`; thêm `web/ui/mds-ui.js`, `web/ui/theme.js`, `tools/web/sync-mds.mjs` (chép token/11 theme/font Inter/icon vào `web/mds`); `server.mjs` phục vụ thêm `/mds/**`, `/ui/**`; thêm `tools/test/web-ui.test.mjs` và ca static trong `server-e2e.test.mjs`. Logic job/pipeline không đổi. Chi tiết ở `06`.
**Why:** thống nhất giao diện với các app MISA; chọn "Ưu tiên 2" (viết lại component bằng JS thuần, dùng đúng token) vì project không dùng Vue/bundler và cố ý không có phụ thuộc. Bỏ chế độ tối theo hệ điều hành vì MDS không có.
**Đã kiểm:** `npm test` 42/42; trình duyệt: khóa 1 viewport, header/sub-nav 48px, card shadow, Inter, select có tìm kiếm + bàn phím, dialog Thiết lập đổi theme/mật độ/header và nhớ lại, bảng việc, chi tiết, menu Khác, dialog xoá, kiểm lỗi form, ô số trang, focus nút Hủy ở dialog nguy hiểm.
**Chưa kiểm:** tạo việc thật qua giao diện mới (cần gọi Claude), panel Telegram/Drive với dữ liệu thật, bản mobile (không làm theo yêu cầu). Cụm header thiếu các mục ngoài phạm vi (xem `06`).

---

### 3. Đổi cổng mặc định 4720 → 4760 (2026-12-01)

**Vấn đề:** cổng 4720 đã bị `phim-HDSD-tw` (`tools/web/app-server.mjs`) chiếm; hai ứng dụng cùng máy không chạy chung được.
**Đã làm:** đổi mặc định sang 4760 ở `tools/config.mjs`, `autostart.mjs` (biến `PORT`, kiểm cổng, mô tả tác vụ), `quan-tri.ps1`, `start.cmd`, README và memory-bank (`01`, `04`, `07`). Vẫn ghi đè được bằng biến `PORT`.
**Why:** 4760 chưa có tiến trình nào nghe và chưa dùng trong `phim-HDSD-tw`/`xuong-phim`. Nếu đã bật tự khởi động trước khi đổi, phải tắt rồi bật lại để tác vụ/`.vbs` nhận cổng mới.
