# 06 — Kiến trúc giao diện (`web/`)

HTML + CSS + JS thuần, không build, không thư viện ngoài (chạy offline). Ba file: `index.html` (khung tĩnh), `app.js` (module), `style.css` (sáng/tối theo hệ điều hành qua `prefers-color-scheme`), cộng `favicon.svg`. Server chỉ phục vụ đúng các file này (`STATIC`).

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
| Tải file / đường dẫn / dán / link Drive | 4 tab có huy hiệu đếm; kéo thả | `sources.*` (file tải lên sau khi tạo việc) |
| Logo + vị trí | chọn file + lưới 3×2 | `logo.file`, `logo.pos` |
| Số trang | 3 radio (giữ nguyên / tự động / chọn số) | `pages` |
| Font | 2 select (từ `/api/meta`) | `fonts` |
| Viết hoa tiêu đề, tiến trình, số trang | công tắc | `titleUpper`, `showProgress`, `showPageNumber` |
| Tone màu | thẻ theme (kèm "Claude chọn") + màu nhấn tuỳ chọn | `theme`, `accent` |

Hình xem trước (`#mini`) dựng bằng CSS từ chính các giá trị form (vị trí logo, in hoa, tiến trình, số trang, sáng/tối của theme); không phải kết quả render thật.

## Luồng gửi form (`submit()`)

1. Kiểm phía trình duyệt (`problems`): có nguồn, số trang trong khoảng, đường dẫn tuyệt đối, link Drive đúng dạng, máy có `claude` và skill.
2. `POST /api/jobs {start:false}` → có `id`.
3. Tải từng file tài liệu và logo (thân thô, `x-xslide`).
4. `POST /api/jobs/:id/start` → chuyển sang `#/job/<id>`.
5. Lỗi bất kỳ bước nào → `DELETE /api/jobs/:id` (xoá bản nháp dở) rồi báo lỗi.

## Quy ước

- Mọi chữ do dữ liệu bên ngoài (tên file, nhật ký, lỗi, tên chat) hiển thị bằng `textContent` qua hàm `h()`; không dùng `innerHTML`.
- Mọi lệnh ghi gửi `x-xslide: 1` (hàm `api()`).
- Form tự điền lại từ `meta.form` (thiết lập lần trước) và logo gần nhất (`/api/last-logo`).
- Không dùng `<label>` bọc nhóm nút (xem bẫy ở `09`); `label.tg` chỉ bọc đúng một checkbox.
