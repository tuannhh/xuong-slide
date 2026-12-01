# Memory Bank — Xưởng slide

Thư mục này chứa **toàn bộ tri thức về dự án Xưởng slide**, chia thành các tệp chuyên đề. Đọc hết là hiểu dự án và làm tiếp được mà không cần hỏi lại. Cấu trúc theo bộ quy chuẩn `misa-backend-standard` (tệp `20-memory-bank-mandate.md`).

## Cách sử dụng

- **Trước khi code bất kỳ thay đổi nào:** đọc `11-coding-rules.md`.
- **Lần đầu tiếp cận:** đọc theo thứ tự `01` → `11`.
- **Tra cứu nhanh:** nhảy thẳng vào tệp theo bảng dưới.
- **Sau khi đổi code:** cập nhật tệp tương ứng trong cùng lượt làm việc và thêm một mục vào `10-development-history.md` (kèm *why*).

## Danh sách tệp

| Tệp | Chủ đề | Khi nào đọc |
|---|---|---|
| [01-project-overview.md](01-project-overview.md) | Dự án là gì, ai dùng, chạy ở đâu | Luôn đọc đầu tiên |
| [02-technology-stack.md](02-technology-stack.md) | Công nghệ, phụ thuộc ngoài, lý do chọn | Hiểu kiến trúc kỹ thuật |
| [03-database-schema.md](03-database-schema.md) | Dữ liệu trên đĩa (dự án không dùng CSDL): job, spec, status, cấu hình | Đổi cấu trúc dữ liệu |
| [04-api-reference.md](04-api-reference.md) | HTTP API, CLI, lệnh Telegram | Làm việc với máy chủ/CLI/bot |
| [05-business-logic.md](05-business-logic.md) | Pipeline tạo slide, luật số trang, logo, tuỳ chọn | Hiểu logic cốt lõi |
| [06-frontend-architecture.md](06-frontend-architecture.md) | Giao diện form (web/) | Làm việc với giao diện |
| [07-deployment-infrastructure.md](07-deployment-infrastructure.md) | Chạy, biến môi trường, tự khởi động cùng Windows | Triển khai, vận hành |
| [08-security-model.md](08-security-model.md) | Mô hình an toàn, bí mật, quyền của Claude | Đụng vào xác thực/đầu vào |
| [09-technical-traps.md](09-technical-traps.md) | Bẫy kỹ thuật đã gặp | Tránh lặp sai lầm |
| [10-development-history.md](10-development-history.md) | Lịch sử và lý do các quyết định | Hiểu bối cảnh |
| [11-coding-rules.md](11-coding-rules.md) | Quy tắc bắt buộc khi code | **Trước mọi thay đổi** |

## Ghi chú

- Viết bằng tiếng Việt, nhất quán xuyên suốt.
- Nội dung chỉ dựa trên mã nguồn thật hoặc yêu cầu trực tiếp của chủ dự án; điều chưa kiểm chứng được ghi rõ là "chưa kiểm chứng".
- Ứng dụng này mô phỏng cấu trúc của Xưởng phim (`D:\MISA-project\xuong-phim`); chỗ nào khác biệt được nêu trong từng tệp.
