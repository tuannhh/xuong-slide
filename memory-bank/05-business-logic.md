# 05 — Luồng nghiệp vụ cốt lõi

## Pipeline một việc (`tools/pipeline.mjs` → `runJob`)

Chạy trong tiến trình con `node tools/deck.mjs run <id>`. Mỗi bước kiểm `signal.aborted` để huỷ được.

1. **Chuẩn bị tài liệu** (`sources.prepare`): gom file tải lên, đường dẫn trên máy, file tải từ link tài liệu (`links.mjs`: Google qua `drive.mjs`, còn lại tải trang/tệp web), nội dung dán → chạy `extract.py` (python của skill; đọc cả HTML: lấy chữ nhìn thấy, bỏ script/style/nav, `<section class="slide">` chia thành "### Slide N" và đếm số trang) → `work/source/source.md` + `index.json` + ảnh. Báo lỗi nếu không đọc được tài liệu nào; trang web đọc được < 300 ký tự thì ghi cảnh báo (trang cần đăng nhập hoặc nạp bằng JavaScript). `index.pagesHint` chỉ có khi đúng **một** file PDF/PPTX có số trang.
2. **Dựng khung** (`skill.scaffold`): sao chép `template/` của skill (bỏ themes/dist/assets/fonts), đặt theme, chép `SKILL.md` + `reference/` vào `project/skill-ref/`, chép `deckcheck.mjs` thành `check.mjs`, ghi `.xslide.json` ({python, skill}). Chép `source/` (kèm `original/`). Chép logo vào `assets/logo-nguoi-dung.<đuôi>` — chỉ khi `logoOn(spec)` (có file và `logo.use` ≠ false); tắt logo thì `deck.json.logo = null`, không có khối CSS logo và câu lệnh cho Claude dặn không thêm logo.
3. **Áp tuỳ chọn của người dùng** (`applyDeckOptions` + `writeCustomCss`) — **do ứng dụng làm, không giao cho Claude**:
   - `deck.json`: `theme` (trừ `auto`), `fonts`, `logo`, `title_case` (`upper`/`none`), `palette` (accent thay p1).
   - `src/custom.css`, khối giữa `/* xuong-slide:begin` và `/* xuong-slide:end */`: vị trí logo (6 vị trí, cỡ tối đa 440×96 px theo tỉ lệ ảnh đo bằng Pillow), `#foot .parts{display:none}` khi tắt tiến trình, `#foot .pg{display:none}` khi tắt số trang. Với vị trí dưới: đệm đáy `.slide` 150 px và dời `.src` để tránh logo.
   - Được gọi lại sau mỗi lần Claude chạy, vì Claude có thể sửa nhầm khoá đã chốt.
4. **Claude soạn slide** (`runClaude`, `claude -p`): chỉ được sửa `src/slides.html`, `src/notes.json`, phần dưới khối xuong-slide của `custom.css`, và `title/output/parts/motion` của `deck.json`. Shell chỉ chạy `node check.mjs`. Khi bật ảnh minh hoạ (và máy có `codex`) thêm `jobs.json` vào danh sách được sửa.
4b. **Ảnh minh hoạ bằng Codex** (chỉ khi `spec.illustrations.use` và `codexBin()`; `tools/codex.mjs`): Claude, trong cùng lượt soạn, đặt khối `data-im`/`data-ph` vào slide và khai báo `jobs.json` `[{id, aspect, prompt}]` (tối đa `illustrations.max` ảnh, prompt tiếng Anh + đuôi phong cách theo theme ở `themes.md`). Sau lượt Claude, `generateImages` đọc `jobs.json` (`readJobs` lọc id/prompt/aspect, cắt theo max), với mỗi ảnh còn thiếu chạy `codex exec --json --ephemeral --skip-git-repo-check -s read-only -C <thư mục rỗng> -` (prompt qua stdin, ép skill `imagegen`, đúng một ảnh, tỉ lệ khung, không chữ trong ảnh; 2 ảnh song song), lấy `thread_id` từ sự kiện `thread.started`, chép ảnh mới nhất trong `~/.codex/generated_images/<thread_id>/` vào `assets/img/<id>.png`. Chạy lại sau mỗi lượt sửa của Claude (ảnh đã có thì bỏ qua). Hết hạn mức/chưa đăng nhập → dừng các ảnh còn lại. Mọi lỗi chỉ thành **cảnh báo**; ảnh thiếu mà slide còn tham chiếu (`missingRefs`) thành điểm cần sửa để Claude gỡ khung ảnh trống hoặc thay bằng icon/sơ đồ. Bật mà máy không có codex → cảnh báo, làm bài như thường (prompt vẫn cấm ảnh AI).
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
