# 05 — Luồng nghiệp vụ cốt lõi

## Pipeline một việc (`tools/pipeline.mjs` → `runJob`)

Chạy trong tiến trình con `node tools/deck.mjs run <id>`. Mỗi bước kiểm `signal.aborted` để huỷ được.

1. **Chuẩn bị tài liệu** (`sources.prepare`): gom file tải lên, đường dẫn trên máy, file tải từ Drive, nội dung dán → chạy `extract.py` (python của skill) → `work/source/source.md` + `index.json` + ảnh. Báo lỗi nếu không đọc được tài liệu nào. `index.pagesHint` chỉ có khi đúng **một** file PDF/PPTX có số trang.
2. **Dựng khung** (`skill.scaffold`): sao chép `template/` của skill (bỏ themes/dist/assets/fonts), đặt theme, chép `SKILL.md` + `reference/` vào `project/skill-ref/`, chép `deckcheck.mjs` thành `check.mjs`, ghi `.xslide.json` ({python, skill}). Chép `source/` (kèm `original/`). Chép logo vào `assets/logo-nguoi-dung.<đuôi>`.
3. **Áp tuỳ chọn của người dùng** (`applyDeckOptions` + `writeCustomCss`) — **do ứng dụng làm, không giao cho Claude**:
   - `deck.json`: `theme` (trừ `auto`), `fonts`, `logo`, `title_case` (`upper`/`none`), `palette` (accent thay p1).
   - `src/custom.css`, khối giữa `/* xuong-slide:begin` và `/* xuong-slide:end */`: vị trí logo (6 vị trí, cỡ tối đa 440×96 px theo tỉ lệ ảnh đo bằng Pillow), `#foot .parts{display:none}` khi tắt tiến trình, `#foot .pg{display:none}` khi tắt số trang. Với vị trí dưới: đệm đáy `.slide` 150 px và dời `.src` để tránh logo.
   - Được gọi lại sau mỗi lần Claude chạy, vì Claude có thể sửa nhầm khoá đã chốt.
4. **Claude soạn slide** (`runClaude`, `claude -p`): chỉ được sửa `src/slides.html`, `src/notes.json`, phần dưới khối xuong-slide của `custom.css`, và `title/output/parts/motion` của `deck.json`. Shell chỉ chạy `node check.mjs`.
5. **Kiểm tra bằng máy** (không tin Claude): đếm slide (`countSlides`, đếm `<section class="slide`), `notes.json` đúng một chuỗi/slide, build bằng `build.py`. Có lỗi → **một** lượt Claude sửa (`fixPrompt`), build lại; lỗi còn sót thành cảnh báo. Sau đó chạy `check_layout.mjs` của skill: còn lỗi → **một** lượt sửa nữa; còn sót thành cảnh báo.
6. **Xuất** vào `<outputDir>/<yyyymmdd>-<slug>/`: `<Tên>.html`; PDF qua `export_pdf.sh`; PPTX qua `export_pptx.sh` (chạy bằng Git Bash); `xuong-slide.json` (mô tả). Xuất PDF/PPTX lỗi chỉ thành cảnh báo, việc vẫn `done` nếu còn HTML.
7. **Google Drive** nếu `spec.driveUpload` hoặc `settings.driveUpload` và đã kết nối: tạo thư mục `Xưởng slide/<tên bài>` rồi tải các file lên. Lỗi chỉ thành cảnh báo.
8. Ghi `done`, dọn việc cũ (`jobs.prune(keepJobs)`), báo Telegram (`notifyJob`).

## Luật số trang (`pages.mode`)

| Chế độ | `pagesTarget` | Hành vi |
|---|---|---|
| `count` (3–80) | `pages.count` | Máy kiểm đúng bằng số này; lệch → Claude sửa 1 lượt; vẫn lệch → cảnh báo |
| `keep` | `index.pagesHint` (nếu bản gốc là đúng một PDF/PPTX) | Như `count`. Không có `pagesHint` (Word, nhiều file…): Claude giữ cấu trúc mục của bản gốc, **không** ép số |
| `auto` | không | Claude tự quyết (khoảng 12–30) |

## Vị trí logo

6 giá trị `top|bottom-left|center|right`. Logo luôn do ứng dụng đặt bằng CSS (`#logo`), Claude được dặn không dùng `data-nologo`/`.biglogo` và chừa vùng. Không có logo: không thêm logo. SVG bị từ chối (Pillow đọc logo; SVG có thể chứa mã).

## Hàng đợi

Mỗi lúc **một** việc chạy (`queue.mjs`): spawn CLI con, đặt `running` + `pid`. Con thoát mà trạng thái còn `running/queued` → ghi `error`. Máy chủ khởi động lại: việc `running` mà `pid` đã chết → `error` "Bị gián đoạn" (người dùng bấm Làm lại); việc `queued` được nạp lại. Việc `running` ở tiến trình khác còn sống cũng tính là bận.

## Telegram

Bản nháp từ Telegram = một việc `draft` dùng `settings.form` + logo gần nhất; nút chọn số trang sửa `spec.pages`; "Bắt đầu" gọi `POST /api/jobs/:id/start`.

## Quy tắc ghi nhận thiết lập form

Chỉ việc tạo từ **web** mới lưu lại `settings.form` (không lưu tài liệu/tên bài). Telegram và CLI không ghi đè.
