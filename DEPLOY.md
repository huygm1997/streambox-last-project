# Deploy StreamBox

## URL public tạm thời
Nếu bạn chỉ cần chia sẻ ngay, có thể tiếp tục dùng tunnel tạm thời đang chạy.

## Cách ổn định hơn: deploy lên hosting Node
App này là Node server thuần, nên phù hợp với Render, Railway, Fly.io hoặc VPS có Docker.

### Biến môi trường hỗ trợ deploy
- `PORT`: cổng do nền tảng cấp
- `HOST`: mặc định `0.0.0.0`
- `STREAMBOX_SECRET`: khóa ký token, nên đặt giá trị bí mật riêng
- `STREAMBOX_STORAGE_DIR`: thư mục lưu bền cho `data/database.json` và video upload
- `STREAMBOX_DATA_DIR`: tùy chọn, ghi đè riêng thư mục data
- `STREAMBOX_UPLOAD_DIR`: tùy chọn, ghi đè riêng thư mục video upload

### Dữ liệu khởi tạo khi deploy
- App sẽ ưu tiên tạo `data/database.json` từ `data/database.seed.json` nếu file database thật chưa tồn tại.
- File seed trong repo chỉ giữ nội dung an toàn để public/deploy.

## Deploy trên Render
1. Đẩy project này lên GitHub.
2. Vào Render và chọn New + Web Service.
3. Kết nối repository chứa project.
4. Render sẽ tự đọc file `render.yaml`.
5. Đặt `STREAMBOX_SECRET` nếu muốn tự quản lý secret.
6. Nếu dùng ổ lưu bền, mount disk vào `/var/data/streambox`.
7. Sau khi deploy xong, Render sẽ cấp URL dạng `https://ten-app.onrender.com`.

### Lưu ý về dữ liệu
- Nếu không có persistent disk/volume, dữ liệu trong `data/database.json` và file upload có thể mất sau khi redeploy hoặc restart.
- Với hosting không hỗ trợ lưu bền, nên chuyển video upload sang cloud storage như Cloudinary, S3 hoặc Supabase Storage.
- Các video local dung lượng lớn không nên đẩy lên GitHub; repo này giữ phần code và seed data, còn video nặng cần đặt ở storage ngoài.

## Chạy bằng Docker
```bash
docker build -t streambox .
docker run -p 3000:3000 -e STREAMBOX_SECRET=your-secret streambox
```

## Kiểm tra sau deploy
- Trang chủ: `/`
- Health check: `/health`
- API bootstrap: `/api/bootstrap`
