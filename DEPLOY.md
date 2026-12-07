# Đưa truyện lên mạng & đọc offline

Thư mục này là một trang web tĩnh hoàn chỉnh, đã có sẵn:

- `manifest.webmanifest` – để "Add to Home Screen" thành app.
- `sw.js` – service worker cache toàn bộ truyện, lần mở đầu tiên tải xong là đọc được offline.
- `icons/` – icon app.
- `.nojekyll` – cần cho GitHub Pages (để nó không bỏ qua file bắt đầu bằng `_`).

## Cách 1: GitHub Pages (miễn phí)

1. Tạo repo trên GitHub, ví dụ `quy-bi-chi-chu`.
2. Đẩy thư mục này lên:
   ```bash
   git init
   git add .
   git commit -m "Quỷ bí chi chủ web"
   git branch -M main
   git remote add origin https://github.com/<tên-bạn>/quy-bi-chi-chu.git
   git push -u origin main
   ```
3. Vào repo → **Settings → Pages** → chọn nhánh `main`, thư mục `/ (root)` → Save.
4. Mở `https://<tên-bạn>.github.io/quy-bi-chi-chu/` bằng điện thoại.
5. Chờ trang tải xong lần đầu (khoảng 25 MB), rồi trình duyệt sẽ có nút **Add to Home Screen / Thêm vào màn hình chính**. Từ đó mở như app, ra đường không có mạng vẫn đọc được.

## Cách 2: Netlify / Vercel / Cloudflare Pages

Kéo thả cả thư mục vào Netlify Drop (https://app.netlify.com/drop) là xong, không cần git. Các dịch vụ còn lại làm tương tự: chọn thư mục này làm thư mục xuất bản.

## Lưu ý

- Service worker chỉ chạy khi trang được mở qua `https://` hoặc `localhost` – GitHub Pages/Netlify đều là HTTPS nên ổn.
- Nếu sửa nội dung (thêm chương, đổi giao diện), chạy `python3 build-sw.py` để tạo `sw.js` mới, rồi push lại. Điện thoại sẽ tự cập nhật ở lần mở sau.
- Muốn đọc thử trước khi đăng: `python3 -m http.server 8000` rồi mở `http://localhost:8000`.
