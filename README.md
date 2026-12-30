# Bản Đồ Việt (vietmap)

Bản đồ và dẫn đường cho Việt Nam: bản đồ cầu 3D, dẫn đường 3D (Góc 3 / Góc 1), hướng đi lên trên, tránh cao tốc, trạm thu phí, cảnh báo tốc độ / đèn giao thông / camera (dữ liệu OpenStreetMap).

Trang chạy thật: https://vietmap.cloud.run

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
