# Quy Chuẩn Kỹ Thuật Dự Án: Thành Trì Tí Hon (Three.js + Vite)

1. **Giới hạn kích thước Module:** Mỗi file `.js` nên giữ gọn dưới 300 dòng, chỉ đảm nhiệm một vai trò rõ ràng. Tách biệt Dữ liệu (`GridStore`) khỏi Đồ họa (`Mesher`) và Giao diện (`UI`).
2. **Hệ tọa độ chuẩn:** Kích thước mỗi ô lưới `CELL = 2.0`, chiều cao mỗi tầng `LEVEL_H = 1.8`, mặt đất tại `y = 0`, mặt phẳng ngang là `XZ`, hướng chính diện nhìn về `-Z`.
3. **An toàn khi Gộp Lưới (`mergeGeometries`):**
   - Trước khi đưa mảng hình học vào `BufferGeometryUtils.mergeGeometries()`, phải chạy qua hàm chuẩn hóa `prepareForMerge(geo)`: nếu `geo.index !== null` thì gọi `geo = geo.toNonIndexed()`; kiểm tra có đủ đúng 3 attribute `position`, `normal` (gọi `computeVertexNormals()` nếu thiếu), và `uv` (tạo attribute `uv` mặc định bằng 0 nếu thiếu); xóa các attribute thừa không đồng nhất.
   - Gọi `.dispose()` cho các geometry trung gian ngay sau khi merge, và giải phóng mesh cũ mỗi khi rebuild một ô.
4. **Quy chuẩn Chiều UV Mái Ngói & Độ Mượt:**
   - Texture ngói vảy cá có đầu bầu tròn chúc xuống đáy ảnh (`v = 0`).
   - Với `LatheGeometry`: khai báo mảng điểm đi từ diềm mái ngoài (`v = 0`) lên đỉnh chóp (`v = 1`).
   - Với mái dốc 2 sườn (như mái giếng cổ): ghép từ 2 tấm phẳng đối xứng có trục `+Y` cục bộ hướng từ diềm lên sống nóc, tránh dùng `CylinderGeometry` xoay ngang làm lệch chiều ngói.
   - Vật liệu kiến trúc để `flatShading: false`, bật mipmap + `anisotropy` để bề mặt uốn cong mịn màng.
5. **Tối ưu Đa Thiết Bị (Web + Mobile yếu):**
   - Hỗ trợ 2 mức cấu hình `HIGH` (MSAA 4x trên `WebGLRenderTarget` + `UnrealBloomPass` nhẹ, `pixelRatio <= 1.75`) và `LOW` (render trực tiếp không qua post-processing, `pixelRatio <= 1.0`, dùng vật liệu nhẹ).
   - Đặt `renderer.shadowMap.autoUpdate = false`; chỉ bật `renderer.shadowMap.needsUpdate = true` khi thay đổi khối hoặc đổi góc mặt trời.
   - Bật `On-Demand Rendering`: tạm dừng gọi `renderer.render` khi camera đứng yên và không còn hiệu ứng chuyển động.