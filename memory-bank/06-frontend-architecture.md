# 06 — Kiến trúc giao diện (`web/`)

HTML + CSS + JS thuần, không build, không thư viện ngoài (chạy offline). **Giao diện theo MISA Design System (MDS 2.0), chỉ bản desktop — chủ dự án chốt không làm bản mobile (2026-12-07).** Project không phải Vue nên theo "Ưu tiên 2" của skill `misa-design-system`: viết lại markup/hành vi component MDS bằng JS/CSS thuần, dùng nguyên token của MDS.

## Cấu trúc tệp

| Đường dẫn | Vai trò | Sửa tay? |
|---|---|---|
| `web/index.html` | Khung tĩnh: Global Header 48px (chuyển ứng dụng 9 chấm, logo, chip trạng thái, nút Thiết lập), Sub-nav 48px, 4 màn hình | có |
| `web/app.js` | Router hash, form, danh sách, chi tiết, thiết lập, dialog Thiết lập màu sắc/hiển thị | có |
| `web/ui/mds-ui.js` | Thư viện component dựng bằng JS: `h`, `icon`, `button`, `mountSelect`, `popover`, `menu`, `dialog`, `confirmDialog`, `toast`, `tag`, `progress`, `alertBox`, `emptyState`, `setBusy` | có |
| `web/ui/theme.js` | Theme (11), mật độ, chế độ header; lưu `localStorage` (`mds-theme`, `mds-density`, `mds-header-mode`) | có |
| `web/style.css` | Bố cục + kiểu component, **chỉ dùng** `var(--mds-*)`, không khai báo token | có |
| `web/mds/**` | Bản chép nguyên văn token/theme/font Inter/icon từ skill + `icons.js` sinh ra | **không** — chạy `node tools/web/sync-mds.mjs` |

Server chỉ phục vụ danh sách trắng `STATIC`: các tệp gốc + mọi `.css/.js/.woff2` dưới `web/mds` và `web/ui` (quét lúc khởi động).

## Khung và quy tắc MDS đã áp dụng

- Khóa 1 viewport: `html,body{overflow:hidden}`; vùng cuộn duy nhất `.scroll` (`position:relative; flex:1; min-height:0; overflow-y:auto`). Footer Lưu/Hủy của màn Tạo là `.foot` ngang hàng, không cuộn.
- Card = nền trắng + `--mds-shadow-card` + radius 8, không viền; nền content xám; padding/gap 16.
- Nút Primary ngoài cùng bên phải; màn chi tiết ghim hành động góc trên phải (phụ → Primary tải PDF → Khác ⋯).
- `.mds-select` tự dựng (popover, tìm kiếm khi >8 mục, bàn phím), **không dùng `<select>` trần**; dialog xác nhận thay `confirm()`; toast góc trên phải, tối đa 3, tự đóng 5 giây.
- Ô nhập focus thì chọn hết chữ (trừ mật khẩu); lỗi form tự focus ô lỗi đầu tiên.
- Theme 11 kiểu qua `<link id="mds-theme-css">`; mật độ qua `data-density`; không còn chế độ tối theo hệ điều hành (MDS không có).

## Lệch/khuyết so với đặc tả MDS (cố ý, cần nói với người dùng)

- Cụm tiện ích header chỉ có **Thiết lập**; Tính năng mới, AVA, Tin nhắn, Thông báo, Trợ giúp, Khác, avatar không đưa vào (ngoài phạm vi ứng dụng cục bộ). Popover chuyển ứng dụng chỉ liệt kê Xưởng slide.
- Dialog Thiết lập không có tab Hình nền.
- Mục điều hướng thứ 3 đặt tên "Kết nối và cài đặt" để khỏi nhầm với nút Thiết lập (bánh răng) ở header.

## Màn hình (định tuyến theo `location.hash`)

| Hash | Màn hình |
|---|---|
| `#/new` (mặc định) | Form tạo slide + cột xem trước bố cục/tóm tắt |
| `#/jobs` | Danh sách việc (tự làm mới mỗi 3 giây) |
| `#/job/<id>` | Chi tiết: thanh tiến độ, các bước, nhật ký trực tiếp, tải file, ảnh lưới, thiết lập của việc (tự làm mới 1,5 giây khi còn chạy) |
| `#/settings` | Thư mục kết quả + Claude, kiểm tra máy, tự khởi động cùng Windows, Telegram, Google Drive |

Sau khi Drive chuyển hướng về, hash có dạng `#/settings?drive=ok` hoặc `?drive_err=…`; router tách phần sau `?`.

## Form tạo slide — các lựa chọn và nơi xử lý

| Lựa chọn | Điều khiển | Trường spec |
|---|---|---|
| Tải file (gồm HTML) / đường dẫn / dán / link tài liệu | 4 tab có huy hiệu đếm; kéo thả; tab "Link tài liệu" nhận Google Docs/Drive, Gamma, trang web, link thẳng tới file (mỗi dòng một link) | `sources.*` (file tải lên sau khi tạo việc) |
| Dùng logo trong bài | công tắc (mặc định bật); tắt thì vùng chọn logo mờ + `inert`, xem trước ẩn logo, tóm tắt ghi "không dùng", file logo vẫn được giữ và lưu | `logo.use` |
| Logo + vị trí | chọn file + lưới 3×2 | `logo.file`, `logo.pos` |
| Số trang | 3 radio (giữ nguyên / tự động / chọn số) | `pages` |
| Font | 2 select (từ `/api/meta`) | `fonts` |
| Viết hoa tiêu đề, tiến trình, số trang | công tắc | `titleUpper`, `showProgress`, `showPageNumber` |
| Vẽ ảnh minh hoạ bằng Codex | công tắc (mặc định tắt; khoá và ghi cách cài khi `meta.codex` sai) + ô "Số ảnh tối đa" 1–8 hiện khi bật | `illustrations.use`, `illustrations.max` |
| Tone màu | thẻ theme (kèm "Claude chọn") + màu nhấn tuỳ chọn | `theme`, `accent` |

Hình xem trước (`#mini`) dựng bằng CSS từ chính các giá trị form (vị trí logo, in hoa, tiến trình, số trang, sáng/tối của theme); không phải kết quả render thật.

## Luồng gửi form (`submit()`)

1. Kiểm phía trình duyệt (`problems`): có nguồn, số trang trong khoảng, đường dẫn tuyệt đối, link tài liệu bắt đầu bằng http(s)://, máy có `claude` và skill.
2. `POST /api/jobs {start:false}` → có `id`.
3. Tải từng file tài liệu và logo (thân thô, `x-xslide`).
4. `POST /api/jobs/:id/start` → chuyển sang `#/job/<id>`.
5. Lỗi bất kỳ bước nào → `DELETE /api/jobs/:id` (xoá bản nháp dở) rồi báo lỗi.

## Quy ước

- Mọi chữ do dữ liệu bên ngoài (tên file, nhật ký, lỗi, tên chat) hiển thị bằng `textContent` qua hàm `h()`; không dùng `innerHTML` (kiểm thử quét cả `web/app.js` lẫn `web/ui/*.js`).
- Icon: chỉ `icon('tên')` lấy từ `web/mds/icons.js` (Tabler stroke 1.5). Cần icon mới → thêm tên vào mảng `ICONS` trong `tools/web/sync-mds.mjs` rồi chạy lại script.
- Cập nhật skill MDS (token/theme mới) → chạy `node tools/web/sync-mds.mjs`, `npm test`, khởi động lại máy chủ.
- Mọi lệnh ghi gửi `x-xslide: 1` (hàm `api()`).
- Form tự điền lại từ `meta.form` (thiết lập lần trước) và logo gần nhất (`/api/last-logo`).
- Không dùng `<label>` bọc nhóm nút (xem bẫy ở `09`); công tắc/radio chỉ bọc đúng một input.
