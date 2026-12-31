# Bản Đồ Việt (vietmap)

Bản đồ và dẫn đường cho Việt Nam: bản đồ cầu 3D, dẫn đường 3D (Góc 3 / Góc 1), hướng đi lên trên, tránh cao tốc, trạm thu phí, cảnh báo tốc độ / đèn giao thông / camera (dữ liệu OpenStreetMap).

Trang chạy thật: https://vietmap.cloud.run

## Trên điện thoại

- Nhấn giữ bản đồ để ghim vị trí. Chạm một lần để đóng ghim. Khi đang chọn điểm cho lộ trình hoặc đo khoảng cách, chạm một lần để đặt điểm.
- Nhập tọa độ rồi nhấn Enter ngay trong ô tìm kiếm, điểm đi, điểm dừng hoặc điểm đến. Ví dụ `12.40104, 108.35587`, `12,40104; 108,35587` hoặc `21°30′00″N 105°15′00″E`. Có thể dán liên kết Google Maps chứa tọa độ.
- Chọn ô tô để đặt ưu tiên tránh cao tốc hoặc thu phí. So sánh thời gian và quãng đường giữa các tuyến trước khi khởi hành. Kiểm tra cảnh báo của từng tuyến vì dữ liệu thu phí có thể thiếu.
- Trong lúc dẫn đường, chạm vào chỉ dẫn phía trên để mở danh sách các bước còn lại. Khi đã dừng xe an toàn, dùng biểu tượng trạm xăng để tìm điểm dừng phía trước. Chọn một điểm sẽ mở bản xem trước từ vị trí hiện tại. Nhấn **Dẫn đường** để tiếp tục.
- Chọn **Lớp** để đổi góc nhìn trên thiết bị hỗ trợ 3D.

## Dùng lại khi mất kết nối

Mở ứng dụng trực tuyến ít nhất một lần qua HTTPS hoặc localhost để trình duyệt lưu giao diện và bản đồ 2D. Trong màn hình chỉ đường, chọn **Lưu offline** rồi mở lại từ **Đã lưu → Lộ trình**. Dữ liệu tuyến nằm trong IndexedDB trên thiết bị, gồm đường đi, chỉ dẫn, trạm thu phí và cảnh báo có sẵn lúc lưu.

Các ô bản đồ đã xem có thể còn trong bộ nhớ đệm. Ứng dụng không tải trước hàng loạt ô bản đồ công cộng. Tìm tuyến mới, tính lại đường, tìm điểm dừng và đồng bộ tài khoản cần kết nối mạng. Chế độ riêng tư hoặc thao tác xóa dữ liệu trình duyệt có thể làm mất tuyến đã lưu. GPS trên web có thể bị gián đoạn khi khóa màn hình.

## Chạy thử
```
bun install
bun run dev
bun test
bun run build
```

## Deploy (Cloud Run, Starter Tier)
Xóa devDependencies trước khi tải lên: `rm -rf node_modules && bun install --production`, rồi
`gcloud alpha run deploy ban-do-viet --source . --no-build --base-image=nodejs22 --run-upload --region=asia-southeast1 --allow-unauthenticated --max=1 --no-cpu-boost`.

Dữ liệu từ OpenStreetMap (ODbL), Valhalla, Esri. Giá cước trạm thu phí là bảng tham khảo, có thể lệch thực tế.
