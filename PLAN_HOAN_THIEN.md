# KẾ HOẠCH HOÀN THIỆN: THÀNH TRÌ TÍ HON

> **Phiên bản tài liệu:** Vòng 5 — Cập nhật: **QA đã xong phân tích share** (xác nhận từ mã rủi ro ghi đè slot đang hoạt động sau chỉnh/undo); **Agent GridStore đang chạy sửa preview tách save + test**; **UX phím Photo đã xong** (bộ test Node hợp nhất **29/29**, build pass, retest Chrome pass `19 → 19 → 18`); vẫn cần test mobile, ảnh PNG thật và share E2E — **chưa hoàn thiện game**.
> **Ngày cập nhật:** 2026-12-19
> **Nguyên tắc ưu tiên bắt buộc:** **(1) An toàn dữ liệu → (2) Trải nghiệm lõi → (3) Tối ưu kỹ thuật.**
> **Phạm vi thực hiện của agent lập kế hoạch:** Chỉ cập nhật `PLAN_HOAN_THIEN.md`; giữ nguyên 100% thay đổi sẵn có trong workspace; **không** sửa code/test, **không** cài gói, **không** build/commit/push hay triển khai.

### Quy ước 4 mức trạng thái (không gộp lẫn bằng chứng)
- **`[ĐÃ XÁC MINH RUNTIME]`**: Chỉ dành cho hành vi đã được chơi thử / tái hiện trực tiếp trên trình duyệt thật (Chrome ẩn danh).
- **`[ĐANG CHẠY — CHƯA NGHIỆM THU]`**: Đã có mã sửa và/hoặc file unit test trong working tree, nhưng **chưa chạy nghiệm thu tổng hợp & chưa xác minh lại trên Chrome ẩn danh**.
- **`[CHƯA SỬA / CHƯA NGHIỆM THU]`**: Lỗ hổng còn mở trong mã nguồn hiện tại.
- **`[ĐỀ XUẤT KỸ THUẬT — CHƯA XÁC MINH RUNTIME]`**: Hạng mục do khảo sát mã / agent kỹ thuật đề xuất (404 asset/âm thanh, unit test mock, `LOW → HIGH`, lazy load GLB, on-demand rendering) — **tuyệt đối không coi là đã xác minh runtime**.

---

## 1. Ảnh chụp Working Tree hiện tại & Các luồng đang chạy song song

> **Ghi nhận `RULES.md #1`:** Hầu hết file `.js` đang sửa đều `<= 300` dòng (`HudUI.js` 296, `InputController.js` 295, `PhotoAndShare.js` 292, `CozySoundEngine.js` 280, `AssetBundle.js` 277, `main.js` 170, `GridSaveCodec.js` 80); **riêng `src/world/GridStore.js` tạm ở 307 dòng** trong lúc Agent GridStore đang tách preview share — cần rút về `<= 300` dòng khi hoàn tất. Chưa tuyên bố toàn bộ game hoàn thiện.

| Luồng / Chủ sở hữu | File trong phạm vi | Số dòng JS | Trạng thái git | Những gì đang có trong mã | Trạng thái nghiệm thu |
|---|---|---:|---|---|---|
| **Agent 1 — Onboarding / HudUI** *(đã bàn giao Desktop)* | `index.html`<br>`src/io/HudUI.js`<br>`src/style.css` | —<br>**296**<br>— | `M` | Đã sửa loading hint, thêm `#btn-help` / `#help-panel`, `#onboarding-pill`, **`hudBackdrop`** và **`_isPhotoMode()`** chặn `Ctrl/Cmd+Z` và `1`/`2` trong Photo Mode. Bộ test Node hợp nhất **29/29 pass**, build pass | **`[ĐÃ BÀN GIAO DESKTOP — CÒN TEST MOBILE & #help-panel]`** *(retest click-through `⚙️` pass `18` khối; retest Photo `19 → Ctrl+Z & 2 → 19 / Xây Nhà → Hoàn tác ngoài Photo về 18`)* |
| **Agent 2 — GridStore (save rỗng & preview share)** *(đang chạy)* | `src/world/GridStore.js`<br>`src/world/GridSaveCodec.js`<br>`src/io/SharePreviewUI.js`<br>`src/io/PhotoAndShare.js`<br>`src/main.js`<br>`tests/GridStore.test.js` | **307**<br>**80**<br>*(mới)*<br>**292**<br>**170**<br>*(18.0 KB)* | `M`<br>`??`<br>`??`<br>`M`<br>`M`<br>`??` | Trước đó đã pass **15/15** test Node + build & retest active slot (Đảo 2/`14`, Đảo 1/`18`). **Hiện đang sửa preview tách save** chống ghi đè slot khi xem link `#citadel=...` | **`[ĐANG CHẠY — CHƯA XONG TEST MỚI & CHƯA TEST SHARE E2E]`** *(tạm vượt 307 dòng ở `GridStore.js`; không giao agent khác đụng các file này)* |
| **Agent 3 — Photo / InputController** *(đã bàn giao)* | `src/io/PhotoAndShare.js` *(hiện Agent 2 đang nối preview)*<br>`src/core/InputController.js`<br>`tests/photoModeSafety.test.js` | **292**<br>**295**<br>*(23.3 KB)* | `M`<br>`M`<br>`??` | Khóa Photo Mode qua `CustomEvent('citadel:photo-mode')`, thêm `interactionLocked`, ẩn Ghost khi chụp PNG. Đã góp vào bộ test Node hợp nhất **29/29 pass** | **`[ĐÃ BÀN GIAO AGENT — ĐẠT DESKTOP CHUỘT+PHÍM; CHƯA TEST MOBILE & PNG THẬT]`** |
| **Agent Asset / Audio** *(đã xác nhận & bàn giao unit)* | `src/assets/AssetBundle.js`<br>`src/fx/CozySoundEngine.js`<br>`tests/assets-and-audio.test.js` | **277**<br>**280**<br>*(12.6 KB)* | `M`<br>`M`<br>`??` | Đặt đường dẫn `textures/hdri/sounds` không tồn tại về `null`; thay sóng sin đêm `523.25 Hz` bằng gió + tiếng dế procedural; **giữ nguyên `src/fx/CozyAudio.js`**. Agent báo **6/6 test Node pass** | **`[ĐÃ BÀN GIAO UNIT — XÁC MINH TỪNG PHẦN NETWORK; CHƯA NGHE ÂM THANH THẬT]`** *(Network sau reload + xây/undo chỉ thấy `favicon.ico` 404 (`1/87`), không thấy 404 texture/HDRI/sound trong lượt đó)* |
| **Agent QA — Phân tích Share** *(đã xong phân tích mã)* | *(Chỉ đọc / phân tích)* | — | — | Đã phân tích riêng luồng **chia sẻ (`#citadel=...`)**: xác nhận từ mã rủi ro ghi đè slot đang hoạt động sau chỉnh/undo | **`[ĐÃ XONG PHÂN TÍCH MÃ — CHƯA XÁC MINH E2E]`** *(đã chuyển Agent GridStore sửa)* |

---

## 2. Tách bạch Bằng chứng: Xác minh Runtime vs Lỗ hổng Mã vs Đề xuất Kỹ thuật

### 2.1. Đã xác minh trực tiếp trên Chrome ẩn danh `[ĐÃ XÁC MINH RUNTIME]`
- **Photo Mode (đã đạt cả chuột lẫn phím tắt trên Desktop Chrome ẩn danh):**
  - *Chuột:* vào Chụp ảnh, click đất và chuột phải lên tháp, thoát ra vẫn còn **18 khối** và tháp còn nguyên.
  - *Phím tắt (sau bản sửa UX `HudUI.js`, test Node hợp nhất **29/29 + build pass**):* dựng khối thử thành **19 khối** → vào Photo Mode nhấn **`Ctrl+Z`** và **`2`** → thoát ra vẫn **19 khối** và ở chế độ **Xây Nhà** → bấm **Hoàn tác** ngoài Photo Mode trở về **18 khối**.
  - **Giới hạn còn mở:** vẫn **chưa test trên Mobile** (chạm/long-press/zoom 2 ngón) và **chưa test chụp/lưu file PNG thật**.
- **Click ngoài nút/bảng `⚙️` (đã tái hiện lỗi trước đó → đã retest từng phần trên Desktop):** Chủ dự án tái hiện trước đó vừa đóng panel vừa dựng khối (đã hoàn tác). Sau khi Agent 1 thêm `hudBackdrop` (`HudUI.js#L102-L103`), **retest Chrome ẩn danh (Desktop) đã đạt cho `⚙️`**: đóng `⚙️` bằng click đất vẫn giữ **18 khối**. **Chưa nghiệm thu toàn bộ** vì chưa test `#help-panel` (`?`), chuột phải ngoài panel và Mobile.
- **Save / Slot (`ACTIVE_SLOT_KEY`) — Đã retest từng phần trên Desktop:** Đảo 2 có **14 khối** → reload giữ đúng **Đảo 2 / 14 khối**; chuyển trở lại Đảo 1 vẫn giữ **18 khối**. **Chưa test E2E** save trống 0 khối, save hỏng (`corrupt`) và luồng chia sẻ `#citadel=...`.
- **Network Asset (lượt test reload + xây/undo trên Desktop):** Chỉ thấy **1/87 request 404 là `favicon.ico`**, **không thấy 404 texture/HDRI/sound** trong lượt kiểm tra đó. **Giới hạn:** chưa nghe kiểm chứng âm thanh thật và chưa test các luồng khác (`LOW → HIGH`, chia sẻ).
- **Quan sát chơi thử trước đó:**
  - Thao tác cơ bản hoạt động (xây nhà, đổi màu, chuột phải phá, Hoàn tác, **`Ctrl+Z` khôi phục**, xây tường, xoay/zoom), reload khôi phục **18 khối** (14 khối mẫu + 4 khối thêm), Đảo `1→2→1` giữ công trình.
  - Hướng dẫn đầu tiên chỉ nói xây/phá/đổi chế độ, thiếu xoay/zoom/undo.
  - **Đính chính playtest — Click mái:** Click lại vào **giữa mái nhà thấp đã dựng tháp chồng lên bình thường**; **`Ctrl+Z` khôi phục hoạt động**. Nghi ngờ ban đầu về click mái lệch **chưa được xác nhận là lỗi** (không xếp là bug đã tái hiện; chỉ ghi nhận như **edge-case tiềm ẩn từ đọc mã** trên dải mép mái dốc > 45° / thân mái chóp nhọn & góc nghiêng Ghost Preview, cần kiểm chứng trực tiếp trước khi quyết định có sửa hay không).
  - Gợi ý “4 màu” và “6 khối tường” hoàn thành sớm ngay trên mẫu có sẵn.
  - Màu, chế độ và camera trở về mặc định sau reload.

### 2.2. Rủi ro An toàn dữ liệu Chia sẻ ghi đè (`#citadel=...`) `[ĐÃ XÁC NHẬN TỪ MÃ — ĐANG SỬA, CHƯA XÁC MINH E2E]`
**QA đã hoàn tất phân tích mã**, xác nhận rủi ro ghi đè slot đang hoạt động sau chỉnh sửa / undo (**chưa xác minh E2E**). Hiện **Agent GridStore đang chạy** bản sửa preview tách khỏi save (mở rộng thêm `src/world/GridSaveCodec.js`, `src/io/SharePreviewUI.js`, `src/io/PhotoAndShare.js`, `src/main.js`) + test — **chưa hoàn tất và chưa nghiệm thu E2E**. Ba điểm phải kiểm chứng khi Agent GridStore bàn giao:
1. **Thiếu chế độ `sharedPreview` / `previewMode` trong `GridStore.js`:** Mở link `#citadel=...` qua `tryLoadSharedUrl` (`PhotoAndShare.js#L80`) nạp với `persist: false` nên chuyển slot ngay lập tức không ghi đè slot cũ (`_hasState === false`). **Tuy nhiên**, chỉ cần đặt hoặc xóa 1 khối (`setCell` `#L197`, `deleteCell` `#L208`, `clear` `#L231`, `undo` `#L245`) là hệ thống vẫn gọi `this.save()` **ghi đè sạch** slot đang mở (`slotIndex` đọc từ `ACTIVE_SLOT_KEY`, có thể là Đảo 1, 2 hoặc 3).
2. **`shareIsland()` vẫn giữ hash cũ trên URL (`PhotoAndShare.js#L286-L290`):** Vẫn gọi `window.history.replaceState(null, '', hash)` → nếu người chơi xây thêm sau khi bấm Chia sẻ rồi reload, `tryLoadSharedUrl` sẽ kéo về bản cũ trong hash. Ngoài ra lỗi `clipboard.writeText` vẫn bị nuốt nhưng vẫn toast `"Đã tạo & sao chép link..."`.
3. **Chưa sao lưu khi `lastLoadStatus === 'corrupt'`:** Khi gặp dữ liệu lưu hỏng, `GridStore.load()` trả `false` mà chưa sao lưu chuỗi thô sang khóa backup trước khi `CitadelMesher.ensureStarterCitadel()` có thể dựng lại 14 khối mẫu.

### 2.3. Đề xuất kỹ thuật `[ĐỀ XUẤT KỸ THUẬT — CHƯA XÁC MINH RUNTIME]`
Tất cả các mục sau **xếp sau An toàn dữ liệu và Trải nghiệm lõi**, và chưa được coi là đã kiểm chứng runtime:
- **404 asset/âm thanh:** `AssetBundle.js` đã đặt đường dẫn thiếu về `null`; **lượt test Network sau reload + xây/undo chỉ còn `favicon.ico` 404 (`1/87`)**, không thấy 404 texture/HDRI/sound trong lượt đó. Tuy nhiên **âm thanh thực tế (WebAudio ngày/đêm, mute) vẫn CHƯA kiểm chứng nghe thật**; agent hiện **giữ nguyên `src/fx/CozyAudio.js`**.
- **Unit test tổng hợp:** Bộ test Node hợp nhất đã báo **29/29 pass + build pass** (trước lượt sửa preview share đang chạy của Agent GridStore). Tuy nhiên vẫn **chưa có kiểm thử E2E trình duyệt** cho **mobile**, **chụp ảnh PNG thật**, **chia sẻ (`#citadel=...`) E2E**, save trống 0 khối, save hỏng (`corrupt`) và nghe âm thanh thật.
- **Chất lượng `LOW → HIGH` runtime:** `AssetManager.loadAll('LOW')` không tải HDRI và 5 GLB (`grassTuft`, `cloverPatch`, `wildflower`, `wallIvy`, `connectorGarden`) — **chưa sửa & chưa xác minh runtime**.
- **Lazy load GLB:** 21 GLB active `HIGH` nặng **31.18 MB** tải đồng bộ; 7 GLB kiến trúc (**14.32 MB**) chưa dùng — **chưa sửa & chưa đo thực tế thời gian tải**.
- **On-Demand Rendering / “GPU Nghỉ” (`RULES.md #5`):** `AutoDecorations.js` + `JuiceSystem.js` luôn trả `busy = true` — **chưa sửa & chưa đo GPU usage runtime**.

---

## 3. Lộ trình Ưu tiên: (1) An toàn dữ liệu → (2) Trải nghiệm lõi → (3) Tối ưu kỹ thuật

### Nhóm 1 — P0: An toàn dữ liệu *(làm trước mọi tối ưu)*

| Mã | Hạng mục | Trạng thái hiện tại | Agent | Điều kiện đạt |
|---|---|---|---|---|
| **P0-DATA-1** | Khóa kín lỗ hổng `#citadel=...` ghi đè slot: preview tách khỏi save (`GridStore` + `SharePreviewUI`), bỏ `history.replaceState` giữ hash cũ trong `shareIsland()` và báo lỗi clipboard trung thực | **`[ĐANG CHẠY (Agent GridStore) — CHƯA TEST SHARE E2E]`** *(QA đã xác nhận từ mã rủi ro ghi đè slot đang hoạt động sau chỉnh/undo; chưa xác minh E2E)* | Agent GridStore *(đang sửa)* → QA Share E2E | Mở link `#citadel=...` → đặt/xóa/undo/chuyển slot/reload **không** ghi đè Đảo 1/2/3; bấm Chia sẻ rồi xây tiếp + reload giữ bản mới; `GridStore.js <= 300` dòng |
| **P0-DATA-2** | Lưu đảo trống 0 khối, nhớ `ACTIVE_SLOT_KEY`, và thêm backup raw string khi `lastLoadStatus === 'corrupt'` | **`[NGHIỆM THU TỪNG PHẦN — CHƯA HOÀN THIỆN]`** *(agent báo **15/15** test Node + build pass; retest Chrome pass Đảo 2 `14` khối & Đảo 1 `18` khối; **còn thiếu:** test E2E save trống 0 khối, save hỏng `corrupt`, và backup `corrupt`)* | Agent 2 | Xóa sạch Đảo 2 về 0 khối → reload vẫn 0 khối; test E2E `corrupt` & backup an toàn |

### Nhóm 2 — P0: Trải nghiệm & Thao tác lõi

| Mã | Hạng mục | Trạng thái hiện tại | Agent | Điều kiện đạt |
|---|---|---|---|---|
| **P0-UX-1** | Vá **Photo Mode không dựng/phá khi tương tác** (khóa chuột/touch/phím tắt trong Photo Mode, chụp ảnh PNG thật) | **`[ĐẠT DESKTOP (CHUỘT + PHÍM) — CHƯA TEST MOBILE & ẢNH PNG THẬT]`** *(test Node hợp nhất **29/29** + build pass; retest Chrome pass chuột + `Ctrl+Z`/`2` giữ `19` khối & Xây Nhà, Hoàn tác ngoài Photo về `18`)* | Agent 3 + Agent 1 *(đã xong Desktop)* | Đạt thêm test **Mobile** (chạm/long-press/zoom 2 ngón) và **chụp/lưu file PNG thật** |
| **P0-UX-2** | Vá **click ngoài `⚙️` / `?` không lọt xuống canvas** (`hudBackdrop`) + bảng hướng dẫn `?` & onboarding pill (Desktop & Mobile) | **`[ĐÃ XONG PHÍM PHOTO & CLICK-THROUGH ⚙ DESKTOP — CÒN TEST MOBILE & #help-panel]`** *(retest đóng `⚙️` bằng click đất vẫn giữ **18 khối**; test Node hợp nhất **29/29** + build pass)* | Agent 1 *(đã bàn giao Desktop)* | Click/chạm/chuột phải ngoài cả `⚙️` lẫn `?` chỉ đóng panel, số khối giữ nguyên trên Desktop & Mobile |
| **P0-UX-4** | Bỏ nháy Ghost đỏ khi click trái xây (`InputController.js#L243`); sửa vùng chết touch `220–380ms` (`InputController.js#L274`); khớp `isBuildableCell` khỏi nước/đường bơi vịt (`constants.js`); mở rộng `collectWithNeighbors` ±2 + trụ chéo cổng vòm (`GridStore.js`) | **`[CHƯA SỬA]`** | Đợt 2 (Agent A & B2) | Click trái không nháy đỏ; chạm `250ms` nhận tap; không xây dưới nước; mái/vòm cập nhật tức thì |
| **P0-UX-5** | Chuẩn hóa gợi ý “Cảm hứng hôm nay” (chờ chốt Q1), hàng đợi toast khi mở nhiều gợi ý cùng lúc, chặn mở khóa từ link chia sẻ | **`[CHƯA SỬA]`** *(chờ chốt Q1)* | Đợt 2 (Agent B2) | Đúng spec Q1, không mất toast, xem link chia sẻ không mở khóa gợi ý |

### Nhóm 3 — P1: Tiện ích trải nghiệm & Kiểm chứng kỹ thuật cơ bản

| Mã | Hạng mục | Trạng thái hiện tại | Agent | Điều kiện đạt |
|---|---|---|---|---|
| **P1-UX-1** | `PreferencesStore.js` lưu tùy chọn sau reload theo **Q2** (ngoài `slotIndex`), `disabled` Undo, thêm Redo (`Ctrl+Y`/`Ctrl+Shift+Z`), phím `3` (Phá), Đặt lại camera (`R`) | **`[CHƯA SỬA]`** *(mới có `slotIndex`, chờ Q2)* | Đợt 3 (Agent C2) | Reload giữ đúng cấu hình Q2; phím tắt & trạng thái nút chính xác |
| **P1-UX-2** | Kiểm chứng edge-case click mép mái dốc > 45° / thân mái chóp & độ khớp Ghost Preview *(chỉ sửa bằng `PlacementSolver.js` nếu tái hiện gây lệch ngoài ý muốn và chốt **Q3**; ghi chú: **giữa mái nhà thấp đã xác nhận dựng chồng bình thường**)* | **`[CHƯA XÁC NHẬN LÀ LỖI — CHỈ LÀ RỦI RO TỪ MÃ, CẦN KIỂM CHỨNG]`** | Đợt 2 kiểm chứng / sửa có điều kiện (Agent A) | Có kết quả thử thực tế trên mép mái dốc & thân mái chóp; nếu mở sửa thì Ghost khớp 100% ô đích |
| **P1-EXP-1** | Scale DPR Postcard PNG & hardening xuất `.GLB` (chặn 0 khối + kiểm chứng `LOW` MatCap) | **`[SỬA MỘT PHẦN]`** *(ẩn Ghost ở Agent 3; còn lại CHƯA SỬA)* | Đợt 2 (Agent B2) | PNG nét đúng DPR, không đen, không dính Ghost; `.GLB` xuất ổn cả `HIGH` & `LOW` |
| **P1-QA-1** | Unit test tổng hợp & kiểm chứng runtime trên Chrome ẩn danh (nghe âm thanh thật ngày/đêm/mute, E2E save trống/hỏng, chia sẻ, mobile, ảnh PNG thật, xử lý `favicon.ico` 404 `1/87`) | **`[XÁC MINH TỪNG PHẦN — 29/29 NODE TRƯỚC SHARE PREVIEW; CÒN E2E & AUDIO THẬT]`** *(bộ test Node hợp nhất **29/29** + build pass trước bản sửa share preview; Network chỉ còn `favicon.ico` 404 `1/87`; **chưa test** mobile, ảnh PNG thật, share E2E, save trống/hỏng E2E, nghe âm thanh thật)* | Bước Tích hợp 1 + Đợt 3 | Chạy lại full unit test sau share preview + pass E2E chính + nghe âm thanh thật + dọn `favicon.ico` 404 |

### Nhóm 4 — P1/P2: Tối ưu kỹ thuật *(CHỈ triển khai sau khi Nhóm 1 & 2 nghiệm thu M1)*

| Mã | Hạng mục | Trạng thái hiện tại | Agent | Điều kiện đạt |
|---|---|---|---|---|
| **P1-OPT-1** | Sửa nạp bổ sung `LOW → HIGH` lúc runtime (HDRI + 5 GLB) | **`[ĐỀ XUẤT KỸ THUẬT — CHƯA XÁC MINH RUNTIME]`** | Đợt 3 (Agent D) | Đổi `LOW → HIGH` đủ HDRI, hoa GLB, dây leo tường, `connectorGarden` |
| **P1-OPT-2** | Tải nền (lazy load) **31.18 MB** GLB không chặn màn hình chờ | **`[ĐỀ XUẤT KỸ THUẬT — CHƯA XÁC MINH RUNTIME]`** | Đợt 3 (Agent D) | Đo thực tế thời gian vào game giảm rõ rệt |
| **P1-OPT-3** | On-Demand Rendering / “GPU Nghỉ” (`RULES.md #5`) theo **Q4** + ngủ khi tab nền *(ghi chú: agent Asset/Audio hiện **giữ nguyên `src/fx/CozyAudio.js`** — chỉ dọn nếu chủ dự án chốt xóa)* | **`[ĐỀ XUẤT KỸ THUẬT — CHƯA XÁC MINH RUNTIME]`** | Đợt 3 (Agent D) | Badge `💤 GPU Nghỉ` và GPU usage thực tế đạt Q4; xử lý `CozyAudio.js` theo quyết định chủ dự án |
| **P2-OPT-1** | Quyết định 7 GLB kiến trúc (**14.32 MB** chưa dùng) theo **Q5** & nén model nặng | **`[CHƯA SỬA]`** | Đợt 4 | Giảm dung lượng gói build theo Q5 |
| **P2-UX-1** | A11y (`prefers-reduced-motion`, focus trap), số khối trên nút slot, xóa sạch đảo (có Undo), tô màu lại khối | **`[CHƯA SỬA]`** | Đợt 4 | Điều hướng bàn phím & trải nghiệm sáng tạo hoàn chỉnh |

---

## 4. Phân công đa Agent không chồng file, Phụ thuộc & Bước Tích hợp

```mermaid
flowchart LR
  W0["Hiện tại:<br/>Agent 1 (UX — xong Desktop, 29/29)<br/>Agent 2 (ĐANG CHẠY preview share)<br/>Agent 3 (Photo — đã bàn giao)<br/>Agent Asset/Audio (6/6 — đã bàn giao)<br/>Agent QA (đã xong phân tích share)"]
  INT1["Bước Tích hợp 1:<br/>main.js + shareIsland +<br/>chạy tests/*.test.js + test Chrome 2 lỗi tái hiện"]
  W2["Đợt 2 (Trải nghiệm lõi P0):<br/>Agent A (Touch/Ghost/Biên)<br/>Agent B2 (Prompts/PNG/GLB/Neighbors)"]
  M1["M1: Nghiệm thu An toàn dữ liệu & Trải nghiệm lõi"]
  W3["Đợt 3 (Tiện ích & Tối ưu P1):<br/>Agent C2 (Prefs/Redo/Shortcuts)<br/>Agent D (LOW→HIGH/Lazy load/GPU Idle/Audio)"]
  M2["M2: Nghiệm thu P1 + Kiểm chứng runtime kỹ thuật"]
  M3["M3: P2 Đánh bóng & Phát hành"]

  W0 --> INT1 --> W2 --> M1 --> W3 --> M2 --> M3
```

### Quyền sở hữu file tuyệt đối (không chồng lấn trong cùng wave)

| Giai đoạn | Agent | File sở hữu độc quyền | Yêu cầu bàn giao |
|---|---|---|---|
| **Đã bàn giao Desktop** | **Agent 1** *(onboarding/HudUI)* | `index.html`, `src/io/HudUI.js`, `src/style.css` | Đã xong phím Photo Mode (`29/29` test Node hợp nhất, build pass; retest `19 → 19 → 18` & click-through `⚙️` `18` khối). Còn test Mobile & `#help-panel` click-through |
| **Đang chạy** | **Agent 2** *(GridStore — preview share)* | `src/world/GridStore.js`, `src/world/GridSaveCodec.js`, `src/io/SharePreviewUI.js`, `src/io/PhotoAndShare.js`, `src/main.js`, `tests/GridStore.test.js` | Đang sửa preview tách save + test mới sau phân tích QA; **giữ đóng băng các file này** không giao chồng. Cần rút `GridStore.js` từ **307** về `<= 300` dòng trước khi bàn giao |
| **Đã bàn giao** | **Agent 3** *(Photo/InputController)* | `src/core/InputController.js`, `tests/photoModeSafety.test.js` *(riêng `PhotoAndShare.js` đang do Agent 2 nối preview)* | Đã bàn giao (retest Desktop pass cả chuột + phím Photo qua Agent 1). Chờ test Mobile & chụp ảnh PNG thật |
| **Đã bàn giao** | **Agent Asset / Audio** | `src/assets/AssetBundle.js`, `src/fx/CozySoundEngine.js`, `tests/assets-and-audio.test.js` | Đã bàn giao (`6/6` test Node pass; **giữ `src/fx/CozyAudio.js`**; lượt Network chỉ còn `favicon.ico` 404 `1/87`). Chưa kiểm chứng nghe âm thanh thật |
| **Đã xong phân tích** | **Agent QA** *(phân tích Share)* | *(Chỉ đọc / phân tích)* | Đã xác nhận từ mã rủi ro ghi đè slot đang hoạt động sau chỉnh/undo (**chưa xác minh E2E**); đã bàn giao yêu cầu sang Agent 2 |
| **Tích hợp 1** | **Integrator** *(chạy tuần tự sau 3 agent)* | `src/main.js` + chỉnh nối `src/io/PhotoAndShare.js` *(sau khi Agent 3 bàn giao)* | Nối `store.loadSharedPreview`, bỏ `history.replaceState` giữ hash cũ trong `shareIsland()`, báo lỗi clipboard đúng, truyền `input` tường minh cho `PhotoAndShare`, chạy toàn bộ `tests/*.test.js` |
| **Đợt 2** | **Agent A** *(Touch/Ghost/Biên)* | `src/core/constants.js`, `src/core/InputController.js` *(chỉ thêm `src/core/PlacementSolver.js` & chạm `src/mesher/*` **có điều kiện** nếu `P1-UX-2` tái hiện lỗi và chốt Q3)* | Bỏ nháy đỏ click trái, sửa touch `220–380ms`, biên đất/nước; kiểm chứng & chỉ sửa mái/Ghost nếu cần |
| **Đợt 2** | **Agent B2** *(Prompts/Exports/Neighbors)* | `src/io/PhotoAndShare.js`, `src/io/GlbStudio.js`, `src/world/GridStore.js` | Sửa `PROMPTS` (Q1) + hàng đợi toast + chặn unlock từ share, scale DPR PNG, hardening `.GLB`, `collectWithNeighbors` ±2 + trụ chéo |
| **Đợt 3** | **Agent C2** *(Tiện ích UI)* | `src/io/PreferencesStore.js` *(mới)*, `index.html`, `src/style.css`, `src/io/HudUI.js` | Lưu tùy chọn Q2, `disabled` Undo, Redo, phím `3` & `R` |
| **Đợt 3** | **Agent D** *(Tối ưu kỹ thuật)* | `src/assets/*`, `src/core/Engine.js`, `src/core/QualityManager.js`, `src/core/PostFX.js`, `src/fx/*`, `src/world/AutoDecorations.js`, `src/world/NatureFoliage.js`, `src/world/Environment.js`, `src/world/SkyAndOcean.js` | Sửa `LOW → HIGH`, lazy load GLB, On-Demand Rendering / GPU Nghỉ (Q4), xử lý `favicon.ico` 404 *(giữ `CozyAudio.js` trừ khi chốt xóa)* |

### Phụ thuộc chặn chính
- **Bước Tích hợp 1** bị chặn bởi bàn giao của Agent 1, Agent 2, Agent 3.
- **P0-DATA-1** bắt buộc hoàn tất `sharedPreview` (Agent 2) trước khi nối `tryLoadSharedUrl` / `shareIsland()` (Tích hợp 1).
- **Đợt 3 (Tối ưu kỹ thuật)** chỉ bắt đầu sau khi **M1** (An toàn dữ liệu + Trải nghiệm lõi) đã nghiệm thu.
- **Q1 → P0-UX-5**; **Q2 → P1-UX-1**; **Q3 → P1-UX-2** *(có điều kiện sau kiểm chứng thực tế)*; **Q4 → P1-OPT-3**; **Q5 → P2-OPT-1**.

---

## 5. 5 Câu hỏi sản phẩm cần chốt `[GIẢ ĐỊNH / CẦN HỎI]`

| # | Câu hỏi | Đề xuất mặc định nếu chưa có phản hồi khác |
|---|---|---|
| **Q1** | Gợi ý “Cảm hứng hôm nay” có chủ ý tính luôn khối Tòa thành mẫu không? | Không tự mở khóa ngầm khi tải mẫu; không mở khóa khi mở link chia sẻ; điều chỉnh ngưỡng rõ ràng. |
| **Q2** | Sau reload muốn lưu thêm những gì ngoài `slotIndex`? | Bắt buộc `slotIndex` + `muted` + `quality` + `timeOfDay`; tùy chọn `colorId`, `toolMode`, camera theo từng slot. |
| **Q3** | Nếu kiểm chứng thực tế trên **mép mái dốc / thân mái chóp nhọn** xảy ra đặt ngang ngoài ý muốn, có muốn luôn ưu tiên chồng lên `gy + 1` không? *(Ghi chú: giữa mái nhà thấp đã xác nhận dựng chồng bình thường.)* | Ưu tiên chồng `gy + 1` (khi `< MAX_HEIGHT`) nếu có tái hiện lệch; chỉ nối ngang khi nhấn thân tường bên dưới; Ghost khớp 100%. |
| **Q4** | Chính sách On-Demand Rendering vs hoạt ảnh môi trường? | `LOW` ngủ hẳn khi đứng yên; `HIGH` giữ hoạt ảnh nhẹ và ngủ hẳn khi tab nền (`visibilitychange`). |
| **Q5** | Xác nhận nhánh `AssetBundle.js` tắt fetch 404 (dùng procedural hẳn) & xử lý 7 GLB kiến trúc (`14.32 MB` chưa dùng)? | Giữ tắt 404 nếu chưa có file thật; giữ quyết định 7 GLB sang P2-OPT-1. |

---

## 6. Tiêu chí kiểm thử, Nghiệm thu & Rủi ro còn mở

### 6.1. Ba cổng kiểm thử bắt buộc
1. **Cổng 1 — Unit test (`node --test tests/*.test.js`):**
   - **Mốc đã báo:** bộ test Node hợp nhất đạt **29/29 pass + build pass** *(gồm `GridStore`, `photoModeSafety`, `assets-and-audio`, **trước** đợt sửa preview share đang chạy của Agent 2)*.
   - **Còn phải chạy lại / bổ sung:** sau khi Agent 2 hoàn tất preview share + backup `corrupt`, chạy lại toàn bộ `tests/*.test.js` (và giữ `src/world/GridStore.js <= 300` dòng).
   - Đợt 2–3 bổ sung: `PlacementSolver` *(có điều kiện)*, `isBuildableCell`, `collectWithNeighbors` ±2 + trụ vòm, `PROMPTS`, `PreferencesStore`.
2. **Cổng 2 — Kiểm chứng Runtime bắt buộc trên Chrome ẩn danh + Mobile emulation *(trước tối ưu)*:**
   - **Đã đạt trên Desktop Chrome ẩn danh:**
     - *(a)* **Photo Mode (chuột + phím Desktop):** click đất & chuột phải lên tháp giữ **18 khối**; dựng khối thử **19** → vào Photo nhấn **`Ctrl+Z`** và **`2`** → thoát vẫn **19 khối** & **Xây Nhà**; bấm **Hoàn tác** ngoài Photo về **18 khối**.
     - *(b)* **Click-through `⚙️` (chuột trái Desktop):** đóng `⚙️` bằng click đất vẫn giữ **18 khối**.
     - *(c)* **Active slot (`ACTIVE_SLOT_KEY`):** Đảo 2 có `14` khối → reload giữ **Đảo 2 / 14 khối**; trở lại Đảo 1 giữ **18 khối**.
   - **Chưa test / Còn phải kiểm chứng:**
     - **Mobile toàn diện** (touch, long-press, zoom 2 ngón, responsive `#help-panel` & Photo Mode).
     - **Chụp / lưu file ảnh PNG thật** trong Photo Mode.
     - **Share E2E (`#citadel=...`)** *(sau khi Agent 2 bàn giao)*: có công trình trên Đảo 1 → mở link `#citadel=...` khác → đặt/xóa/undo → chuyển Đảo 2 → quay lại Đảo 1 → reload vẫn nguyên gốc; bấm Chia sẻ → xây thêm → reload giữ bản mới.
     - **Save trống 0 khối E2E** & **Save hỏng (`corrupt`) E2E**.
     - Click-through cho **`#help-panel` (`?`)** và chuột phải ngoài panel.
     - **Kiểm chứng edge-case mái dốc/mái chóp & cảm ứng** *(sau Đợt 2)*: giữa mái nhà thấp đã xác nhận dựng chồng + `Ctrl+Z` ok; thử riêng mép mái dốc & thân mái chóp nhọn để chốt `P1-UX-2`; kiểm chứng chạm `250ms` nhận tap.
3. **Cổng 3 — Kiểm chứng Runtime Kỹ thuật & Tối ưu *(chỉ tính đạt sau khi đo trên trình duyệt thật)*:**
   - DevTools Network tab: lượt reload + xây/undo đã xác nhận không còn 404 texture/HDRI/sound, chỉ còn **`favicon.ico` 404 (`1/87`)** — cần kiểm tra lại sau khi bổ sung favicon & trên các luồng khác (`LOW → HIGH`, chia sẻ).
   - **WebAudio thật (chưa nghe):** kéo sang Đêm trăng & bật/tắt mute xác nhận êm dịu, không tiếng bíp, không lỗi autoplay.
   - Đổi `LOW → HIGH` lúc runtime, đo thời gian tải GLB trước/sau lazy load, kiểm chứng badge `💤 GPU Nghỉ` + GPU usage khi đứng yên và khi ẩn tab.

### 6.2. Rủi ro còn mở cần theo dõi
- **Agent GridStore đang chạy preview tách save (chưa xong test & chưa xác minh E2E):** Đang chỉnh rộng (`GridStore.js`, `GridSaveCodec.js`, `SharePreviewUI.js`, `PhotoAndShare.js`, `main.js`) — **giữ đóng băng không giao chồng file**; lưu ý `src/world/GridStore.js` đang tạm **307 dòng** (vượt trần 300 của `RULES.md #1`), cần rút gọn trước khi bàn giao.
- **Chưa kiểm thử các luồng quan trọng:** **Mobile toàn diện**, **chụp/lưu ảnh PNG thật**, **Share E2E (`#citadel=...`)**, E2E save trống 0 khối & save hỏng `corrupt`, nghe âm thanh thật, `#help-panel` click-through.
- **Còn 1/87 request 404 (`favicon.ico`)** trong lượt kiểm tra Network (cần dọn sạch ở P1/P2).
- **File sát trần 300 dòng:** `HudUI.js` (296), `InputController.js` (295), `PhotoAndShare.js` (292) — dễ vượt trần nếu nhồi thêm logic mà không tách module.
- **Các đề xuất tối ưu kỹ thuật chưa làm / chưa xác minh runtime:** `LOW → HIGH`, lazy load GLB, On-Demand Rendering / GPU Nghỉ. **Không tuyên bố game đã hoàn thiện.**
