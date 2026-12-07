# 08 — Mô hình bảo mật

## Phạm vi

Ứng dụng một người dùng chạy trên máy cá nhân. Rủi ro chính: (a) trang web lạ trong trình duyệt gọi lén vào máy chủ cục bộ; (b) nội dung tài liệu/tin nhắn chứa chỉ thị độc hại nhắm vào Claude; (c) lộ khoá/token; (d) file tải lên chứa mã.

## Cơ chế

| Rủi ro | Biện pháp | Nơi |
|---|---|---|
| Truy cập từ mạng | Nghe `127.0.0.1`; kiểm `Host` ∈ {localhost, 127.0.0.1} (chống DNS rebinding) | `server.mjs` |
| CSRF từ trang lạ | Mọi lệnh ghi cần header tuỳ biến `x-xslide: 1` (trình duyệt không gửi được cross-origin khi không có CORS) + `Origin` cùng host | `server.mjs` |
| Đường dẫn tuỳ ý | Mã việc qua `ID_RE`; tên file qua `safeName`; tải file lấy đường dẫn từ `status.outputs` và kiểm nằm trong `outputs.dir`; phục vụ tĩnh bằng danh sách trắng | `jobs.mjs`, `options.mjs`, `server.mjs` |
| File tải lên | Chỉ đuôi tài liệu/ảnh (`SRC_EXT`), logo chỉ png/jpg/webp, **không nhận SVG/HTML**; ghi `.part` rồi đổi tên; giới hạn 300 MB / 10 MB | `sources.mjs`, `upload.mjs` |
| XSS trong giao diện | Chỉ `textContent`, không `innerHTML` | `web/app.js`, `web/ui/*.js` |
| Phục vụ tệp tĩnh | Danh sách trắng; `web/mds`, `web/ui` chỉ `.css/.js/.woff2`, không có `LICENSE`/thư mục | `server.mjs` (`STATIC`) |
| Claude bị tiêm chỉ thị từ tài liệu | `claude -p` với `--permission-mode acceptEdits` + `--allowedTools` hẹp: Read/Write/Edit/Glob/Grep và **đúng một** lệnh Bash `node check.mjs`; `WebSearch/WebFetch` chỉ khi bật "tra web". Chạy trong thư mục dự án của việc. Lệnh ngoài danh sách bị chặn và được ghi nhật ký ("Bị chặn … lệnh") | `claude.mjs` |
| Claude phá khoá người dùng đã chọn | Ứng dụng đặt lại `deck.json` và khối CSS sau mỗi lượt Claude; build/xuất do ứng dụng chạy | `pipeline.mjs` |
| Lộ bí mật | `google.json`, `telegram.json`, `settings.json` ghi quyền 0600 trong `~/.config/xuong-slide/`, ngoài repo, `.gitignore` chặn `data/`, `.env`, `*.log`; token Drive không bao giờ trả về trình duyệt | `config.mjs`, `drive.mjs` |
| Telegram | Chỉ chat đã liên kết bằng mã 6 số được phục vụ; mã sinh bằng `crypto.randomInt`; chat lạ bị bỏ qua; tên file từ Telegram qua `safeName` | `telegram.mjs` |
| Drive OAuth | PKCE (S256) + `state`; redirect loopback cố định; scope tối thiểu `drive.file`; `drive.readonly` chỉ khi người dùng chọn đọc link | `drive.mjs` |
| Nội dung không đáng tin trong ngữ cảnh khác | Đường dẫn trên máy/link Drive người dùng nhập được kiểm dạng; dán nội dung ghi ra file `.md`, không đưa vào dòng lệnh | `options.mjs`, `sources.mjs` |

## Quyết định cố ý (trông như lỗ hổng nhưng không phải)

- **Không có đăng nhập**: cố ý, vì chỉ nghe loopback và chỉ một người dùng. Nếu sau này mở ra mạng LAN thì bắt buộc thêm xác thực trước.
- **Đường dẫn trên máy do người dùng nhập được đọc trực tiếp** (`localPaths`): cố ý, ứng dụng chạy bằng quyền chính người dùng và nhằm đọc file ở mọi ổ. Rủi ro tương đương người dùng tự mở file.
- **Claude có `Write/Edit` mà không giới hạn thư mục bằng cơ chế cứng**: chạy trong `project/` của việc và được dặn chỉ sửa vài file; ứng dụng đặt lại các khoá quan trọng và tự build. Chưa có sandbox cấp hệ điều hành (chưa kiểm chứng việc Write ra ngoài thư mục dự án bị chặn thế nào).
- **`WebFetch` bật mặc định** (`web: true`): Claude có thể đọc trang web để bổ sung số liệu; nội dung web là dữ liệu không đáng tin. Tài liệu bảo mật nên tắt tuỳ chọn này.

## Việc chưa làm

- Chưa có giới hạn tốc độ (rate limit) — một người dùng cục bộ nên chưa cần.
- Chưa kiểm thử Telegram với bot thật và Drive với OAuth client thật (cần token/tài khoản của chủ dự án). Telegram chỉ kiểm bằng máy chủ Bot API giả (xem `10`).
