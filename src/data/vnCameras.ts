import type { SpeedSign } from '../types/map';

const NOTE = 'Camera phạt nguội (tham khảo VN)';

/**
 * Curated major Vietnamese speed / red-light camera corridors (reference dataset).
 * Drivers can toggle this dataset on/off or supplement it with custom GeoJSON / community reports.
 */
export const VN_CURATED_CAMERAS: SpeedSign[] = [
  // Hà Nội (12)
  { id: 'vn_cam_hn_01', lat: 21.0289, lng: 105.7819, kind: 'camera', speedLimit: 50, roadName: 'Phạm Hùng – Xuân Thủy', cameraNote: `${NOTE} · Nút giao Cầu Giấy` },
  { id: 'vn_cam_hn_02', lat: 21.0074, lng: 105.7929, kind: 'camera', speedLimit: 50, roadName: 'Khuất Duy Tiến – Nguyễn Trãi', cameraNote: `${NOTE} · Nút giao Thanh Xuân` },
  { id: 'vn_cam_hn_03', lat: 21.0369, lng: 105.8477, kind: 'camera', speedLimit: 50, roadName: 'Trần Nhật Duật – Cầu Chương Dương', cameraNote: `${NOTE} · Đầu cầu Chương Dương` },
  { id: 'vn_cam_hn_04', lat: 21.0459, lng: 105.8027, kind: 'camera', speedLimit: 50, roadName: 'Võ Chí Công – Hoàng Quốc Việt', cameraNote: `${NOTE} · Trục Nhật Tân` },
  { id: 'vn_cam_hn_05', lat: 21.0762, lng: 105.8184, kind: 'camera', speedLimit: 80, roadName: 'Cầu Nhật Tân – Võ Nguyên Giáp', cameraNote: `${NOTE} · Tốc độ trục Nội Bài` },
  { id: 'vn_cam_hn_06', lat: 21.0112, lng: 105.8471, kind: 'camera', speedLimit: 50, roadName: 'Giải Phóng – Đại Cồ Việt', cameraNote: `${NOTE} · Nút giao Kim Liên` },
  { id: 'vn_cam_hn_07', lat: 21.0085, lng: 105.8206, kind: 'camera', speedLimit: 50, roadName: 'Ngã Tư Sở', cameraNote: `${NOTE} · Vành đai 2` },
  { id: 'vn_cam_hn_08', lat: 20.9965, lng: 105.8409, kind: 'camera', speedLimit: 50, roadName: 'Giải Phóng – Trương Định', cameraNote: `${NOTE} · Đèn đỏ & làn đường` },
  { id: 'vn_cam_hn_09', lat: 21.0235, lng: 105.8165, kind: 'camera', speedLimit: 50, roadName: 'Nguyễn Chí Thanh – Huỳnh Thúc Kháng', cameraNote: `${NOTE} · Đèn tín hiệu` },
  { id: 'vn_cam_hn_10', lat: 21.0226, lng: 105.8559, kind: 'camera', speedLimit: 50, roadName: 'Hai Bà Trưng – Bà Triệu', cameraNote: `${NOTE} · Trung tâm Hoàn Kiếm` },
  { id: 'vn_cam_hn_11', lat: 21.0012, lng: 105.7524, kind: 'camera', speedLimit: 80, roadName: 'Đại lộ Thăng Long (An Khánh)', cameraNote: `${NOTE} · Kiểm soát tốc độ` },
  { id: 'vn_cam_hn_12', lat: 21.0641, lng: 105.8819, kind: 'camera', speedLimit: 50, roadName: 'Nguyễn Văn Cừ – Ngô Gia Tự', cameraNote: `${NOTE} · Long Biên` },

  // TP.HCM (12)
  { id: 'vn_cam_hcm_01', lat: 10.7794, lng: 106.7061, kind: 'camera', speedLimit: 50, roadName: 'Tôn Đức Thắng – Lê Duẩn', cameraNote: `${NOTE} · Quận 1` },
  { id: 'vn_cam_hcm_02', lat: 10.7885, lng: 106.6908, kind: 'camera', speedLimit: 50, roadName: 'Điện Biên Phủ – Hai Bà Trưng', cameraNote: `${NOTE} · Đèn đỏ Quận 3` },
  { id: 'vn_cam_hcm_03', lat: 10.7759, lng: 106.6634, kind: 'camera', speedLimit: 50, roadName: '3 Tháng 2 – Sư Vạn Hạnh', cameraNote: `${NOTE} · Quận 10` },
  { id: 'vn_cam_hcm_04', lat: 10.8012, lng: 106.7115, kind: 'camera', speedLimit: 50, roadName: 'Hàng Xanh – Xô Viết Nghệ Tĩnh', cameraNote: `${NOTE} · Ngã tư Hàng Xanh` },
  { id: 'vn_cam_hcm_05', lat: 10.7995, lng: 106.7484, kind: 'camera', speedLimit: 60, roadName: 'Xa lộ Hà Nội – Ngã tư Bình Thái', cameraNote: `${NOTE} · TP. Thủ Đức` },
  { id: 'vn_cam_hcm_06', lat: 10.8482, lng: 106.7745, kind: 'camera', speedLimit: 60, roadName: 'Xa lộ Hà Nội – Ngã tư Thủ Đức', cameraNote: `${NOTE} · TP. Thủ Đức` },
  { id: 'vn_cam_hcm_07', lat: 10.8226, lng: 106.7131, kind: 'camera', speedLimit: 60, roadName: 'Phạm Văn Đồng – Kha Vạn Cân', cameraNote: `${NOTE} · Bắn tốc độ` },
  { id: 'vn_cam_hcm_08', lat: 10.7689, lng: 106.7094, kind: 'camera', speedLimit: 60, roadName: 'Mai Chí Thọ – Đầu hầm Thủ Thiêm', cameraNote: `${NOTE} · Kiểm soát tốc độ & đèn` },
  { id: 'vn_cam_hcm_09', lat: 10.7312, lng: 106.7198, kind: 'camera', speedLimit: 60, roadName: 'Nguyễn Văn Linh – Nguyễn Hữu Thọ', cameraNote: `${NOTE} · Quận 7` },
  { id: 'vn_cam_hcm_10', lat: 10.8069, lng: 106.6631, kind: 'camera', speedLimit: 50, roadName: 'Hoàng Văn Thụ – Trường Sơn', cameraNote: `${NOTE} · Cửa ngõ Tân Sơn Nhất` },
  { id: 'vn_cam_hcm_11', lat: 10.7518, lng: 106.6114, kind: 'camera', speedLimit: 60, roadName: 'Võ Văn Kiệt – An Dương Vương', cameraNote: `${NOTE} · Bình Tân` },
  { id: 'vn_cam_hcm_12', lat: 10.8617, lng: 106.6194, kind: 'camera', speedLimit: 60, roadName: 'Quốc lộ 1A – Ngã tư An Sương', cameraNote: `${NOTE} · Cửa ngõ Tây Bắc` },

  // Đà Nẵng (5)
  { id: 'vn_cam_dn_01', lat: 16.0611, lng: 108.2275, kind: 'camera', speedLimit: 50, roadName: 'Cầu Rồng – Võ Văn Kiệt', cameraNote: `${NOTE} · Đầu cầu Rồng` },
  { id: 'vn_cam_dn_02', lat: 16.0719, lng: 108.2194, kind: 'camera', speedLimit: 50, roadName: 'Lê Duẩn – Trần Phú', cameraNote: `${NOTE} · Hải Châu` },
  { id: 'vn_cam_dn_03', lat: 16.0468, lng: 108.2116, kind: 'camera', speedLimit: 50, roadName: 'Nguyễn Hữu Thọ – Cách Mạng Tháng 8', cameraNote: `${NOTE} · Cẩm Lệ` },
  { id: 'vn_cam_dn_04', lat: 16.0604, lng: 108.1912, kind: 'camera', speedLimit: 50, roadName: 'Điện Biên Phủ – Nguyễn Tri Phương', cameraNote: `${NOTE} · Nút giao ngã ba Huế` },
  { id: 'vn_cam_dn_05', lat: 16.0209, lng: 108.2345, kind: 'camera', speedLimit: 60, roadName: 'Võ Chí Công – Cầu Hòa Xuân', cameraNote: `${NOTE} · Tốc độ` },

  // Hải Phòng (4)
  { id: 'vn_cam_hp_01', lat: 20.8565, lng: 106.6838, kind: 'camera', speedLimit: 50, roadName: 'Nguyễn Đức Cảnh – Trần Phú', cameraNote: `${NOTE} · Lê Chân` },
  { id: 'vn_cam_hp_02', lat: 20.8406, lng: 106.7124, kind: 'camera', speedLimit: 50, roadName: 'Lê Hồng Phong – Ngô Gia Tự', cameraNote: `${NOTE} · Hải An` },
  { id: 'vn_cam_hp_03', lat: 20.8311, lng: 106.6712, kind: 'camera', speedLimit: 50, roadName: 'Nguyễn Văn Linh – Võ Nguyên Giáp', cameraNote: `${NOTE} · Cầu Rào` },
  { id: 'vn_cam_hp_04', lat: 20.8692, lng: 106.6634, kind: 'camera', speedLimit: 60, roadName: 'Quốc lộ 5 – Ngã ba Sở Dầu', cameraNote: `${NOTE} · Hồng Bàng` },

  // Cần Thơ (3)
  { id: 'vn_cam_ct_01', lat: 10.0329, lng: 105.7834, kind: 'camera', speedLimit: 50, roadName: '30 Tháng 4 – Nguyễn Văn Linh', cameraNote: `${NOTE} · Ninh Kiều` },
  { id: 'vn_cam_ct_02', lat: 10.0458, lng: 105.7712, kind: 'camera', speedLimit: 50, roadName: '3 Tháng 2 – Mậu Thân', cameraNote: `${NOTE} · Ninh Kiều` },
  { id: 'vn_cam_ct_03', lat: 10.0112, lng: 105.7965, kind: 'camera', speedLimit: 60, roadName: 'Quốc lộ 1A – Cầu Cần Thơ', cameraNote: `${NOTE} · Cái Răng` },

  // Cao tốc CT.01 / CT.04 / CT.05 (9)
  { id: 'vn_cam_ct04_01', lat: 20.9462, lng: 106.0085, kind: 'camera', speedLimit: 120, roadName: 'Cao tốc Hà Nội – Hải Phòng (Km22)', cameraNote: `${NOTE} · Giám sát tốc độ CT.04` },
  { id: 'vn_cam_ct04_02', lat: 20.8712, lng: 106.2784, kind: 'camera', speedLimit: 120, roadName: 'Cao tốc Hà Nội – Hải Phòng (Km52)', cameraNote: `${NOTE} · Giám sát tốc độ CT.04` },
  { id: 'vn_cam_ct04_03', lat: 20.8191, lng: 106.5651, kind: 'camera', speedLimit: 100, roadName: 'Cao tốc Hà Nội – Hải Phòng (Km85)', cameraNote: `${NOTE} · Trước trạm An Lão` },
  { id: 'vn_cam_ct01_01', lat: 20.8315, lng: 105.8755, kind: 'camera', speedLimit: 100, roadName: 'Pháp Vân – Cầu Giẽ (Km196)', cameraNote: `${NOTE} · Giám sát CT.01` },
  { id: 'vn_cam_ct01_02', lat: 20.5484, lng: 105.9498, kind: 'camera', speedLimit: 100, roadName: 'Cầu Giẽ – Ninh Bình (Liêm Tuyền)', cameraNote: `${NOTE} · Giám sát CT.01` },
  { id: 'vn_cam_ct01_03', lat: 10.8065, lng: 106.8721, kind: 'camera', speedLimit: 100, roadName: 'TP.HCM – Long Thành (Cầu Long Thành)', cameraNote: `${NOTE} · Giám sát CT.01` },
  { id: 'vn_cam_ct01_04', lat: 10.9032, lng: 107.0921, kind: 'camera', speedLimit: 120, roadName: 'Long Thành – Dầu Giây (Km42)', cameraNote: `${NOTE} · Giám sát CT.01` },
  { id: 'vn_cam_ct05_01', lat: 21.3094, lng: 105.6124, kind: 'camera', speedLimit: 100, roadName: 'Nội Bài – Lào Cai (IC4 Tam Đảo)', cameraNote: `${NOTE} · Giám sát CT.05` },
  { id: 'vn_cam_ct05_02', lat: 21.5641, lng: 105.1128, kind: 'camera', speedLimit: 100, roadName: 'Nội Bài – Lào Cai (Km95)', cameraNote: `${NOTE} · Giám sát CT.05` },
];
