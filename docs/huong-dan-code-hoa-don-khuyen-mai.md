# Hướng Dẫn Chi Tiết Vị Trí Code: Danh Sách Hóa Đơn & Chương Trình Khuyến Mãi

Tài liệu này tổng hợp đầy đủ vị trí code (**File + Số dòng + Tên hàm / API**) và giải thích chi tiết luồng hoạt động từ **Giao diện (HTML)** → **Xử lý Frontend (JS)** → **API Backend (Express)** → **Cơ sở dữ liệu (Supabase & JSON)** cho 2 module:
1. **Danh sách hóa đơn (`invoices`)**
2. **Chương trình khuyến mãi (`promotions`)**

> **Phân quyền truy cập** ([server/bll/permissions.js](../server/bll/permissions.js#L17-L29)):
> Cả 2 module `invoices` và `promotions` đều cho phép 2 vai trò truy cập là **`ADMIN`** và **`SALES_STAFF`** (được bảo vệ bởi middleware `guardFor("invoices")` và `guardFor("promotions")` ở backend).

---

## MỤC LỤC TRA CỨU NHANH

### A. Danh sách hóa đơn (`invoices`)

| Chức năng | Giao diện (HTML) | Xử lý Frontend (JS) | API Backend | Cơ sở dữ liệu / Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| **Xem danh sách** | `admin/dashboard.html` (L735–755) | `admin/js/admin.js`: `loadInvoices` (L1916–1924), `renderInvoicesTable` (L1926–1987) | `GET /api/admin/invoices` (`server/admin-routes.js` L1173–1256) | Đọc bảng `invoices`, `invoice_detail`, ghép thêm `orders`, `order_items`, `payments`, `discounts` |
| **Xem chi tiết & Xuất PDF** | `admin/dashboard.html` (`#invoiceDetailPanel`, L752) | `selectInvoiceRow` (L1996–2006), `renderInvoiceDetailPanel` (L2008–2214), `printInvoiceDetail` (L2216–2318), `viewInvoiceDetail` (L2320–2322) | `GET /api/admin/invoices/:id` (`server/admin-routes.js` L1258–1265) | Frontend dùng sẵn dữ liệu trong `state.invoices`, lưu dòng đang chọn vào `sessionStorage` |
| **Tìm kiếm** | `admin/dashboard.html` (`#invoiceSearch`, L744–745) | Gắn sự kiện debounce 180ms tại L8490 & L8496–8509 → lọc trong `renderInvoicesTable` (L1929–1935) | *Lọc trực tiếp tại Frontend (không gọi lại API)* | Lọc theo **Mã HĐ (`code`)**, **Tên người mua (`customer`)**, **SĐT (`phone`)** |
| **Thêm (Tạo hóa đơn)** | *Không có nút thêm thủ công ở tab Hóa đơn* | Thực hiện gián tiếp khi đổi trạng thái đơn sang `"Đã giao thành công"` (`orderForm` L8131–8184) | `PUT /api/admin/orders/:id/status` (`server/admin-routes.js` L2395–2431) | **Tự động insert** vào `invoices` & `invoice_detail`, cập nhật `payments.status = "completed"` |
| **Sửa / Chỉnh sửa** | *Không có form sửa hóa đơn* | *Không có (bảo toàn chứng từ tài chính)* | *Không có route `PUT /invoices/:id`* | Trạng thái hóa đơn tự đồng bộ theo trạng thái `orders` (L1247–1252) |
| **Xóa / Thu hồi (Void)** | *Không có nút xóa hóa đơn* | Hiển thị banner `"Đã thu hồi / Hoàn tiền"` khi đơn hàng bị hoàn/hủy (`isVoid`, L2027–2031, L2128–2136) | `PUT /api/admin/orders/:id/status` (L2433–2438) | Không xóa vật lý hóa đơn. Khi đơn chuyển `returned` / `cancelled`, hóa đơn được đánh dấu `isVoided = true` và bị loại khỏi doanh thu |

---

### B. Chương trình khuyến mãi (`promotions`)

| Chức năng | Giao diện (HTML) | Xử lý Frontend (JS) | API Backend | Cơ sở dữ liệu / Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| **Xem danh sách** | `admin/dashboard.html` (L758–843), Sidebar con (L110–170) | `loadPromotions` (L2969–2984), `renderPromotionsTable` (L3162–3401), `syncPromoSubSectionUI` (L2443–2469) | `GET /api/admin/promotions` (`server/admin-routes.js` L1277–1693) | Gom dữ liệu từ `discounts`, `discount_by_product`, `discount_by_invoice`, `discount_by_voucher`, `orders`, `users` + `server/data/promo-meta.json` |
| **Xem chi tiết (Hover / Ghim)** | `admin/dashboard.html` (`#promotionDetailPanel`, L845–859) | `previewPromotionRow` (L3418–3424), `selectPromotionRow` (L3426–3431), `togglePromoPin` (L3433–3443), `closePromoDetail` (L3445–3450), `renderPromotionDetailPanel` (L3452–3680) | *Dùng dữ liệu trong `state.promotions`* | Di chuột xem nhanh (preview), click để ghim (pin), hỗ trợ sao chép mã (`copyPromoCode` L3079–3087) |
| **Tìm kiếm & Lọc** | `#promotionSearch` (L803–812), `#promotionStatusFilter` (L814–820), 4 thẻ KPI (L775–796) | Debounce 180ms (L8491, L8503–8509), nút kính lúp (L2510–2517), `filterPromotionType` (L2471–2487), `filterPromotionStatus` (L3014–3035), `getFilteredPromotions` (L3132–3160) | *Lọc trực tiếp tại Frontend* | Lọc kết hợp: **Từ khóa (tên, mã, tên SP)** + **Loại ưu đãi** + **Trạng thái lịch chạy** |
| **Thêm (Tạo mới)** | Nút `[data-add="promotions"]` (L765–771), Modal `#promotionsModal` & `#promotionForm` (L863–1162) | Nút mở modal (L8554–8613) → `initPromotionFormForCreate` (L2897–2964) → Submit `promotionForm` nhánh `else` (L4001–4150, gọi POST tại L4140) | `POST /api/admin/promotions` (`server/admin-routes.js` L1995–2091) | Kiểm tra an toàn kinh tế (`validatePromotionEconomics` L1898–1993), insert `discounts` + `savePromotionRules` (L1722–1820) + `savePromotionMetaConfig` (L1822–1896) |
| **Sửa / Chỉnh sửa toàn bộ** | Nút sửa trong từng dòng bảng (L3387) & nút ở footer chi tiết (L3674), dùng chung `#promotionsModal` | `editPromotion(id)` (L3682–3824) đổ dữ liệu vào form → Submit `promotionForm` nhánh `if (id)` (L4135–4138) | `PUT /api/admin/promotions/:id` (`server/admin-routes.js` L2093–2191) | Update `discounts`, cập nhật `promo-meta.json`, xóa các rule cũ ở 3 bảng `discount_by_*` rồi ghi lại rule mới (giữ nguyên `times_used`) |
| **Sửa nhanh (Bật / Tắt)** | Nút pause/play ở từng dòng (L3388–3390), nút ở footer chi tiết (L3675–3677), thanh hàng loạt `#promoBulkBar` (L831–834) | `togglePromotion(id)` (L3826–3847) và `bulkTogglePromotions(enable)` (L3089–3113) | `PUT /api/admin/promotions/:id` (`server/admin-routes.js` L2093–2191) | Chỉ gửi `{ isActive, status }` nên chỉ update cột `is_active` trên bảng `discounts`, không đụng vào rule con |
| **Phát Voucher cho khách** | Nút `Phát voucher` ở panel chi tiết (L3600), Modal `#issueVoucherModal` (L1165–1185) | `openIssueVoucherModal` (L3868–3901), `renderIssueCustomerList` (L3915–3969), submit `#issueVoucherForm` (L3971–3998) | `POST /api/admin/promotions/:id/issue-voucher` (`server/admin-routes.js` L2193–2235) | Thêm khách hàng (chống trùng lặp) vào mảng `voucherGrants` trong `server/data/promo-meta.json` |
| **Xóa (Đơn lẻ & Hàng loạt)** | Nút thùng rác ở từng dòng (L3391), thanh hàng loạt `#promoBulkBar` (L835) | `deletePromotion(id)` (L3849–3865), `bulkDeletePromotions()` (L3047–3077) | `DELETE /api/admin/promotions/:id` (`server/admin-routes.js` L2237–2263) | **Xóa thông minh**: Đã có đơn dùng → **Xóa mềm** (`is_active = false`); Chưa có đơn dùng → **Xóa cứng** cả 4 bảng DB + `promo-meta.json` |

---

# PHẦN 1: CHI TIẾT MODULE "DANH SÁCH HÓA ĐƠN" (`invoices`)

## 1.1. Tổng quan giao diện & Cách mở tab

- **Menu Sidebar**: `admin/dashboard.html` dòng **101–109** (`<a class="admin-nav-item" href="#invoices">Danh sách hóa đơn</a>`).
- **Khung HTML chính**: `admin/dashboard.html` dòng **735–755** (`data-module="invoices"`), gồm:
  - Ô tìm kiếm: `<input id="invoiceSearch" ... />` (dòng 744–745).
  - Bố cục chia 2 cột (Master–Detail): `#invoiceSplitLayout` (dòng 748), bên trái là bảng `#invoicesTable` (dòng 750), bên phải là panel chi tiết `#invoiceDetailPanel` (dòng 752, mặc định `hidden`).
- **Kích hoạt khi chuyển tab**: Trong `admin/js/admin.js`, hàm `window.switchTab` (dòng **7587–7712**), tại `case "invoices":` (dòng **7692–7694**) sẽ tự động gọi `loadInvoices()`.

---

## 1.2. Chức năng XEM danh sách hóa đơn

### Luồng chạy:
1. **Frontend gọi API** — `admin/js/admin.js`, hàm `loadInvoices(keyword = "")` (dòng **1916–1924**):
   - Gọi `api("/invoices")` (tương ứng `GET /api/admin/invoices` kèm JWT Bearer token).
   - Lưu toàn bộ kết quả vào `state.invoices = data`.
   - Gọi `renderInvoicesTable(keyword)` để vẽ bảng.
2. **Backend truy vấn & ghép dữ liệu** — `server/admin-routes.js`, route `router.get("/invoices", ...)` (dòng **1173–1256**):
   - Truy vấn song song 2 bảng trên Supabase bằng `Promise.all`:
     - Bảng `invoices` kèm quan hệ `invoice_detail(...)`, sắp xếp mới nhất trước (`invoice_date DESC`).
     - Bảng `orders` kèm `discounts(code,name)`, `order_items(...)`, `payments(method,status)`.
   - Ghép thông tin bổ sung (ảnh sản phẩm, chất liệu `material`, đá quý `gemstone`, `size`, phí vận chuyển `shipping_fee`, phương thức thanh toán, mã giảm giá) từ `orders` sang từng hóa đơn.
   - Tạo mã hiển thị `code: "HD-" + padStart(5, "0")` và `orderCode: "#DH-" + padStart(6, "0")`.
   - Xác định cờ thu hồi: `isVoided: order?.status === "returned" || order?.status === "cancelled"`.
3. **Frontend vẽ bảng & phân trang** — `admin/js/admin.js`, hàm `renderInvoicesTable(keyword = "")` (dòng **1926–1987**):
   - Lọc dữ liệu theo `keyword` (xem mục Tìm kiếm).
   - Phân trang tối đa 10 dòng/trang bằng hàm dùng chung `paginateList("invoicesTable", ...)` (dòng **1944–1953**, định nghĩa ở dòng **766–864**).
   - Vẽ bảng 4 cột: **Mã hóa đơn | Ngày xuất | Thuế VAT | Tổng tiền**.
   - Mỗi dòng gắn sự kiện `onclick="selectInvoiceRow(${item.id})"` (dòng **1975**).
   - Cuối hàm gọi `renderInvoiceDetailPanel(state.selectedInvoiceId)` để giữ nguyên panel chi tiết nếu đang mở.

*(Ngoài ra ở trang **Tổng quan**, có bảng mini "Hóa đơn mới lập" `#overviewInvoices` ở `admin/dashboard.html` dòng 342–353, render tại `admin/js/admin.js` dòng 921–948 lấy từ `GET /api/admin/overview` dòng 140).*

---

## 1.3. Chức năng XEM CHI TIẾT & XUẤT PDF HÓA ĐƠN

1. **Chọn dòng hóa đơn**:
   - `window.selectInvoiceRow(id)` (`admin/js/admin.js`, dòng **1996–2006**):
     - Lưu `state.selectedInvoiceId = id` và ghi nhớ vào `sessionStorage` theo key `INV_SESSION_KEY` (dòng 1989–1994) để F5 hoặc đổi trang vẫn nhớ hóa đơn vừa xem.
     - Đổi class `.selected-row` cho dòng đang chọn và gọi `renderInvoiceDetailPanel(id)`.
   - `window.viewInvoiceDetail(id)` (dòng **2320–2322**): alias gọi thẳng `selectInvoiceRow(id)`.
2. **Hiển thị subform chi tiết bên phải**:
   - `window.renderInvoiceDetailPanel(id)` (`admin/js/admin.js`, dòng **2008–2214**):
     - Tìm `inv` trong `state.invoices`. Nếu không có → ẩn `#invoiceDetailPanel` và thêm class `.no-detail` cho layout.
     - Nếu có → hiện panel, render 3 khối:
       - **Khối 1 — Tổng kết thanh toán** (dòng 2139–2150): tổng tiền thanh toán.
       - **Khối 2 — Sản phẩm trong hóa đơn** (dòng 2153–2169): ảnh thumbnail (`resolveInvItemImg`), tên, quy cách (`material · gemstone · Size`), số lượng, đơn giá gốc / mức giảm dòng, thành tiền.
       - **Khối 3 — Thông tin chung** (dòng 2172–2203): khách hàng, SĐT, địa chỉ, phương thức thanh toán, mã đơn liên kết, ngày xuất.
       - **Banner cảnh báo thu hồi** (dòng 2128–2136): hiện khi `isVoid === true` (đơn hàng hoàn tiền / thu hồi).
       - **Footer trạng thái đơn hàng** (dòng 2206–2211).
3. **In / Xuất PDF hóa đơn**:
   - Nút `Xuất PDF` ở góc trên bên phải panel chi tiết gọi `printInvoiceDetail(${inv.id})` (dòng **2119**).
   - `window.printInvoiceDetail(id)` (`admin/js/admin.js`, dòng **2216–2318**): mở cửa sổ mới `window.open(...)`, ghi mẫu HTML hóa đơn bán hàng hoàn chỉnh (header SAIGON JEWELRY, thông tin khách, bảng mặt hàng, tạm tính, chiết khấu voucher, phí ship, tổng cộng đã gồm VAT) kèm nút `window.print()`.
4. **API chi tiết 1 hóa đơn ở Backend**:
   - `router.get("/invoices/:id", ...)` (`server/admin-routes.js`, dòng **1258–1265**): trả về bản ghi từ bảng `invoices` kèm `invoice_detail(*)` theo `invoice_id`.

---

## 1.4. Chức năng TÌM KIẾM hóa đơn

- **Ô nhập HTML**: `admin/dashboard.html` dòng **744–745**:
  ```html
  <input id="invoiceSearch" class="admin-search" type="search" placeholder="Tìm mã HĐ, tên người mua, sđt..." />
  ```
- **Gắn sự kiện lắng nghe**: `admin/js/admin.js` dòng **8485–8509** (cụ thể dòng **8490**):
  ```js
  ["invoiceSearch", (val) => renderInvoicesTable(val)],
  ```
  - Dùng hàm `debounce(fn, 180)` (chờ 180ms sau khi ngừng gõ mới lọc để tránh giật lag).
- **Logic lọc dữ liệu**: `admin/js/admin.js` dòng **1929–1935** (bên trong `renderInvoicesTable`):
  ```js
  const filter = String(keyword || "").toLowerCase();
  const rows = state.invoices.filter(
    (i) =>
      i.code.toLowerCase().includes(filter) ||
      i.customer.toLowerCase().includes(filter) ||
      i.phone.toLowerCase().includes(filter),
  );
  ```
  - Đây là **tìm kiếm phía Client (in-memory)** trên mảng `state.invoices`, so khớp không phân biệt hoa/thường theo **3 trường**: Mã hóa đơn (`code`), Tên khách hàng (`customer`), và Số điện thoại (`phone`). Khi từ khóa thay đổi, `paginateList` tự reset về trang 1.

---

## 1.5. Chức năng THÊM, SỬA, XÓA hóa đơn nằm ở đâu? (Quan trọng!)

> **Lưu ý nghiệp vụ của dự án:**
> Trong tab **Quản lý hóa đơn** (`#invoices`), **KHÔNG CÓ** nút hay API **Thêm thủ công**, **Sửa**, hay **Xóa** hóa đơn. Đây là thiết kế chuẩn kế toán/bán hàng để đảm bảo tính toàn vẹn chứng từ.

Thay vào đó, vòng đời của một hóa đơn được điều khiển tự động bởi **Module Đơn đặt hàng (`orders`)**:

1. **THÊM (Tạo hóa đơn tự động)**:
   - **Frontend kích hoạt**: Khi nhân viên/admin vào tab **Đơn đặt hàng**, bấm cập nhật trạng thái đơn sang **`"Đã giao thành công"`** (`delivered`), form `#orderForm` (`admin/js/admin.js` dòng **8131–8184**) gửi `PUT /api/admin/orders/:id/status` và sau đó tự tải lại `loadInvoices()`.
   - **Backend tạo hóa đơn**: `server/admin-routes.js` dòng **2395–2431** (trong `router.put("/orders/:id/status", ...)`):
     - Kiểm tra xem `invoices` đã có hóa đơn cho `order_id` này chưa (tránh tạo trùng).
     - Tính tạm tính `itemsSub`, giảm giá `disc`, tiền chịu thuế `taxable`, thuế VAT (`VAT_RATE`).
     - `INSERT` vào bảng **`invoices`** (dòng 2403–2413).
     - `INSERT` danh sách sản phẩm của đơn vào bảng **`invoice_detail`** (dòng 2415–2424).
     - Bắn sự kiện realtime `broadcastRealtime("INVOICE_CHANGED", ...)` (dòng 2426) để mọi tab admin tự gọi lại `loadInvoices()` (xử lý ở `admin/js/admin.js` dòng **8743–8747**).
     - Cập nhật `payments.status = "completed"` (dòng 2430).
   - *(Ghi chú thêm: File `server/dal/invoiceDal.js` dòng 6–16 cũng có sẵn 2 hàm helper `createInvoice` và `createInvoiceDetails`, hiện tại route admin đang insert trực tiếp qua `db.from("invoices")` và `db.from("invoice_detail")`).*

2. **SỬA / XÓA (Thu hồi / Hủy hóa đơn)**:
   - Hệ thống **không cho phép sửa số tiền/sản phẩm** trên hóa đơn đã xuất và **không xóa bản ghi khỏi bảng `invoices`**.
   - Nếu đơn hàng sau khi giao bị chuyển sang **`"Đã hoàn hàng"` (`returned`)** (FSM cho phép `delivered -> returned` tại `server/admin-routes.js` dòng 2377):
     - `payments.status` đổi thành `"refunded"` (dòng 2434–2435), tồn kho tự động cộng lại (dòng 2441–2454).
     - Khi tải lại `GET /api/admin/invoices`, hóa đơn đó tự động có `status: "Đã thu hồi / Hoàn tiền"`, `isVoided: true` (dòng 1247–1252).
     - Doanh thu ở `/overview` và `/analytics` sẽ **loại trừ** các hóa đơn không thuộc đơn `delivered` (`isRevenueInvoice`, `server/admin-routes.js` dòng 35–36 & 150).

---
---

# PHẦN 2: CHI TIẾT MODULE "CHƯƠNG TRÌNH KHUYẾN MÃI" (`promotions`)

## 2.1. Kiến trúc lưu trữ dữ liệu Khuyến mãi

Một chương trình khuyến mãi trong dự án này hỗ trợ **đa quy tắc (Multi-rule)** — tức là 1 chương trình có thể bật đồng thời 1, 2 hoặc cả 3 loại ưu đãi:
1. **Giảm giá sản phẩm** (`product`) — áp dụng cho từng sản phẩm hoặc cả danh mục.
2. **Giảm theo khoảng tiền hóa đơn** (`invoice`) — hỗ trợ nhiều bậc (tiers), tính trên tiền hàng sau giảm sản phẩm.
3. **Voucher một lần / khách hàng** (`voucher`) — có thể để công khai hoặc phát riêng cho từng khách hàng.

Dữ liệu được lưu song song ở **2 nơi**:
- **4 bảng Supabase**:
  - `discounts` (thông tin chung: `discount_id`, `name`, `code`, `begin_date`, `end_date`, `is_active`).
  - `discount_by_product` (liên kết `discount_id` ↔ `variant_id`, `discount_percentage`).
  - `discount_by_invoice` (`discount_id`, `min_total_price`, `discount_percentage`, `condition_type`).
  - `discount_by_voucher` (`discount_id`, `voucher_name`, `discount_percentage`, `usage_limit`, `times_used`, `limit_per_cus`).
- **File JSON mở rộng `server/data/promo-meta.json`** (đọc/ghi qua `readPromoMeta` / `writePromoMeta` ở `server/utils/promoEngine.js` dòng **13–31**):
  - Lưu các thông tin chi tiết mà schema SQL chưa có cột riêng: `description`, `beginDateTime` / `endDateTime` (có giờ phút), loại giảm `fixed` (số tiền cố định) & trần `maxDiscount`, danh sách bậc hóa đơn đầy đủ (`maxTotalPrice`, `usageLimit`), `minOrderAmount` của voucher, và danh sách khách hàng đã được phát voucher (`voucherGrants`).

---

## 2.2. Chức năng XEM danh sách & XEM CHI TIẾT (Master–Detail)

### A. Chuyển tab & Menu con bên Sidebar
- **HTML Sidebar**: `admin/dashboard.html` dòng **110–170**:
  - Mục cha `#promotions` (Tất cả) và 4 mục con: `#promotions-product` (Giảm sản phẩm), `#promotions-invoice` (Giảm hóa đơn), `#promotions-voucher` (Voucher), `#promotions-combo` (Tổng hợp — chứa các chương trình có từ 2 loại ưu đãi trở lên).
- **Routing JS**:
  - `window.switchTab` (`admin/js/admin.js` dòng **7587–7596**, **7617–7632**, **7695–7697**) tách hậu tố `promotions-*`, gọi `syncPromoSubSectionUI(nextSub)` (dòng **2443–2469**) để đổi tiêu đề & nút tạo tương ứng theo bảng `PROMO_SUB_META` (dòng **2400–2441**), rồi gọi `loadPromotions()`.

### B. Tải & Hiển thị danh sách
1. **Frontend tải dữ liệu**: `loadPromotions(keyword = "")` (`admin/js/admin.js` dòng **2969–2984**):
   - Gọi song song `api("/promotions")` và `api("/products")` (để có danh sách sản phẩm cho bộ chọn trong modal).
   - Lưu vào `state.promotions` rồi gọi `renderPromotionsTable(...)`.
2. **Backend tổng hợp dữ liệu**: `router.get("/promotions", ...)` (`server/admin-routes.js` dòng **1277–1693**):
   - Query song song 10 bảng (`discounts`, `discount_by_voucher`, `discount_by_invoice`, `discount_by_product`, `products`, `product_variants`, `product_images`, `categories`, `orders`, `users`) + đọc `promo-meta.json`.
   - Tính toán cho từng chương trình:
     - `applyTypes`: mảng các loại đang bật (`["product", "invoice", "voucher"]`).
     - `scheduleStatus`: tự động phân loại 4 trạng thái lịch chạy: `"active"` (Đang diễn ra), `"upcoming"` (Sắp diễn ra), `"expired"` (Đã hết hạn), `"paused"` (Ngưng áp dụng) (dòng **1463–1480**).
     - `productRule`, `invoiceTiers`, `voucherRule` (kèm danh sách sản phẩm giá gốc → giá sau giảm và danh sách khách hàng `recipients` đã phát / đã dùng).
     - Tự sinh mô tả `autoDesc` nếu admin không nhập mô tả tay (dòng **1580–1608**).
   - Sắp xếp ưu tiên: `active` → `upcoming` → `expired` → `paused`, cùng trạng thái thì ID mới nhất lên đầu (dòng **1680–1690**).
3. **Frontend vẽ bảng & thống kê KPI**: `renderPromotionsTable(keyword = "")` (`admin/js/admin.js` dòng **3162–3401**):
   - Cập nhật số lượng trên các mục con sidebar (`navCountPromoProduct`, `Invoice`, `Voucher`, `Combo`) và 4 thẻ KPI (`promoKpiTotal`, `Active`, `Upcoming`, `Stopped`).
   - Lọc qua `getFilteredPromotions(keyword)` và phân trang 10 dòng/trang bằng `paginateList("promotionsTable", ...)` (dòng **3230–3239**).
   - Tự động ghim dòng đầu tiên khi mới mở tab nếu chưa ghim dòng nào (dòng **3241–3251**).
   - Mỗi dòng (dòng **3365–3394**) có: checkbox chọn hàng loạt, tên & mã, phân loại / mức ưu đãi (`buildOfferSummaryCell`), khoảng thời gian hiệu lực, badge trạng thái, và 3 nút thao tác (**Chỉnh sửa**, **Tạm ngưng / Kích hoạt**, **Xóa**).

### C. Xem chi tiết bên cột phải (Hover xem nhanh, Click để ghim)
- **HTML panel chi tiết**: `admin/dashboard.html` dòng **845–859** (`#promotionDetailPanel`).
- **Tương tác chuột**:
  - Di chuột qua dòng (`onmouseenter`): `previewPromotionRow(id)` (`admin/js/admin.js` dòng **3418–3424**) — nếu chưa ghim chương trình nào thì hiển thị xem nhanh ngay lập tức.
  - Click vào dòng (`onclick`): `selectPromotionRow(id)` (dòng **3426–3431**) — ghim cố định chương trình đó (`state.promoPinnedId = id`) để di chuột ra ngoài không bị đổi.
  - Nút ghim/bỏ ghim: `togglePromoPin(id)` (dòng **3433–3443**).
  - Nút đóng panel: `closePromoDetail()` (dòng **3445–3450**).
  - Nút sao chép mã: `copyPromoCode(code)` (dòng **3079–3087**).
- **Render nội dung chi tiết**: `renderPromotionDetailPanel(id)` (`admin/js/admin.js` dòng **3452–3680**):
  - Hiển thị mã, trạng thái kích hoạt, tên, mô tả, thời gian Bắt đầu / Kết thúc.
  - Hiển thị tối đa 3 hộp quy tắc (ưu tiên đẩy loại đang xem lên đầu, dòng 3659–3670):
    1. **Ưu đãi sản phẩm** (dòng 3473–3515): mức giảm, lượt dùng, danh sách ảnh + giá gốc + giá sau giảm.
    2. **Các bậc hóa đơn** (dòng 3518–3564): bảng Khoảng tiền | Mức giảm | Đã dùng.
    3. **Voucher khách hàng** (dòng 3567–3615): mức giảm, đơn tối thiểu, nút **`Phát voucher`** (`openIssueVoucherModal`), chip Đã phát / Đã dùng, và danh sách từng khách hàng kèm trạng thái `Đã dùng` / `Chưa dùng`.
  - Footer có 2 nút hành động nhanh: **Chỉnh sửa chương trình** (`editPromotion`) và **Tạm ngưng / Kích hoạt lại** (`togglePromotion`).

---

## 2.3. Chức năng TÌM KIẾM & LỌC khuyến mãi

### A. Tìm kiếm & Lọc trên bảng chính
1. **Tìm theo từ khóa**:
   - **HTML**: `#promotionSearch` và nút kính lúp `#promotionSearchBtn` (`admin/dashboard.html` dòng **802–813**).
   - **JS gắn sự kiện**:
     - Gõ phím (debounce 180ms): `admin/js/admin.js` dòng **8491** (`["promotionSearch", (val) => renderPromotionsTable(val)]`).
     - Bấm nút kính lúp: dòng **2510–2517**.
2. **Lọc theo trạng thái**:
   - **Dropdown HTML**: `#promotionStatusFilter` (`admin/dashboard.html` dòng **814–820**) → sự kiện `change` tại `admin/js/admin.js` dòng **2489–2508**.
   - **4 thẻ KPI bấm lọc nhanh**: `admin/dashboard.html` dòng **775–796** (`onclick="filterPromotionStatus(...)"`) → hàm `filterPromotionStatus(status)` tại `admin/js/admin.js` dòng **3014–3035** (lưu ý: thẻ KPI `"Ngưng / Hết hạn"` gộp cả `paused` và `expired` nhờ cờ `state.promoStatusFromKpi`).
3. **Lọc theo loại ưu đãi**:
   - Hàm `filterPromotionType(type)` (`admin/js/admin.js` dòng **2471–2487**) và logic phân loại `matchesPromoTypeFilter(p, typeFilter)` (dòng **3123–3130**):
     - `all`: tất cả.
     - `combo`: chương trình có > 1 loại ưu đãi.
     - `product` / `invoice` / `voucher`: chỉ các chương trình có đúng 1 loại tương ứng.
4. **Hàm lọc tổng hợp**: `getFilteredPromotions(keyword = "")` (`admin/js/admin.js` dòng **3132–3160**):
   - Kết hợp cả 3 điều kiện `matchText && matchType && matchStatus`, trong đó `matchText` tìm không phân biệt hoa thường theo: **Tên chương trình (`p.name`)**, **Mã chương trình (`p.code`)**, và **Tên sản phẩm áp dụng (`p.productName`)**.

### B. Tìm kiếm phụ bên trong các Modal
- **Tìm sản phẩm khi tạo/sửa ưu đãi sản phẩm**: `#promoProductPickerSearch` (`admin/dashboard.html` L1012–1013) → `filterPromoProductPicker` & `renderPromoProductChecklist` (`admin/js/admin.js` L2567–2621) lọc theo tên & danh mục sản phẩm.
- **Tìm khách hàng trong modal tạo/sửa voucher**: `#promoModalCustomerSearch` (`admin/dashboard.html` L1121–1123) → `filterPromoModalCustomers` & `getFilteredPromoModalCustomers` (`admin/js/admin.js` L2753–2777) lọc theo tên, email, SĐT (có phân trang 10 khách/trang).
- **Tìm khách hàng trong modal Phát voucher riêng**: `#issueCustomerSearch` (`admin/dashboard.html` L1174–1176) → `renderIssueCustomerList` (`admin/js/admin.js` L3915–3969).

---

## 2.4. Chức năng THÊM (Tạo mới chương trình khuyến mãi)

### Bước 1: Mở modal & khởi tạo form trống
- **Nút tạo HTML**: `<button class="promo-create-btn" data-add="promotions">` (`admin/dashboard.html` dòng **765–771**).
- **Modal & Form HTML**: `#promotionsModal` & `#promotionForm` (`admin/dashboard.html` dòng **863–1162**), chia 2 phần:
  - *Phần 1 (L879–919)*: Tên, Mã (để trống sẽ tự sinh), Bắt đầu, Kết thúc, Mô tả, Trạng thái.
  - *Phần 2 (L922–1152)*: 3 thẻ Accordion độc lập:
    - Card A: Giảm giá sản phẩm (`#promoEnableProduct`, L930–1019)
    - Card B: Giảm theo khoảng tiền hóa đơn (`#promoEnableInvoice`, L1022–1051)
    - Card C: Voucher một lần / khách hàng (`#promoEnableVoucher`, L1054–1151)
- **Sự kiện click nút Thêm**: `admin/js/admin.js` dòng **8554–8613** (bắt `[data-add]`). Khi `type === "promotions"` (dòng **8595–8598**), gọi `window.initPromotionFormForCreate()` rồi mở `#promotionsModal`.
- **Hàm khởi tạo form**: `window.initPromotionFormForCreate()` (`admin/js/admin.js` dòng **2897–2964**):
  - Reset form, xóa rỗng `input[name="id"]` (để khi submit biết là **Tạo mới** chứ không phải Sửa).
  - Điền sẵn ngày bắt đầu là hôm nay (`00:00`) và kết thúc sau 90 ngày (`23:59`).
  - Tự động tick sẵn loại ưu đãi tương ứng với tab con đang đứng (VD đang ở tab *Giảm sản phẩm* thì tick sẵn Card A).
  - Tạo sẵn 1 bậc hóa đơn mặc định và tải danh sách sản phẩm + khách hàng.

### Các hàm tương tác cấu hình trong form:
- Bật/tắt từng loại ưu đãi: `togglePromoRuleSection(kind)` (L2519–2558).
- Đổi phạm vi sản phẩm (từng SP / theo danh mục): `handlePromoScopeChange(scope)` (L2560–2565).
- Tick chọn sản phẩm: `togglePromoPickedProduct(prodId, checked)` (L2572–2578).
- Đổi loại giảm `%` vs `VNĐ cố định`: `handlePromoDiscountTypeUI(scope, triggerEl)` (L2634–2658).
- Thêm / xóa bậc hóa đơn: `addPromoInvoiceTierRow` (L2660–2721), `removePromoInvoiceTierRow` (L2723–2730).
- Chọn khách nhận voucher ngay khi tạo: `togglePromoModalCustomer`, `toggleSelectPagePromoModalCustomers`, `toggleSelectAllPromoModalCustomers`, `changePromoModalCustPage` (L2779–2826).

### Bước 2: Gửi dữ liệu từ Frontend
- **Handler submit**: `promotionForm.addEventListener("submit", ...)` (`admin/js/admin.js` dòng **4001–4150**):
  - Kiểm tra validation phía client: phải bật ít nhất 1 trong 3 loại; nếu chọn theo từng SP phải chọn ≥ 1 SP; nếu bật hóa đơn phải có ≥ 1 bậc hợp lệ; `endDateTime >= beginDateTime`.
  - Gom toàn bộ dữ liệu thành object `body` (dòng **4090–4132**).
  - Vì `id` đang rỗng → đi vào nhánh `else` (dòng **4139–4143**):
    ```js
    const created = await api("/promotions", { method: "POST", body });
    ```
  - Ghim chương trình vừa tạo (`state.promoPinnedId = created.id`), đóng modal và gọi `loadPromotions()`.

### Bước 3: Backend xử lý & lưu Database
- **Route**: `router.post("/promotions", ...)` (`server/admin-routes.js` dòng **1995–2091**):
  1. Kiểm tra tên chương trình và ít nhất 1 loại áp dụng (L2017–2026).
  2. **Kiểm tra an toàn kinh tế** bằng `validatePromotionEconomics(payload)` (dòng **1898–1993**):
     - Thời gian kết thúc ≥ bắt đầu.
     - Không cho mức giảm `%` đơn lẻ vượt quá `MAX_SINGLE_RULE_PERCENT` (**50%**).
     - Không cho mức giảm tiền cố định (`fixed`) vượt quá `MAX_ITEM_DISCOUNT_RATIO` (**40%**) giá sản phẩm thấp nhất hoặc ngưỡng hóa đơn tối thiểu → tránh bán lỗ.
     - Kiểm tra các bậc hóa đơn không được chồng lấn khoảng tiền `[Từ, Đến)` (L1968–1974).
  3. **Xử lý mã `code`** (L2030–2059):
     - Nếu người dùng có nhập: chuẩn hóa viết hoa, bỏ khoảng trắng, kiểm tra trùng trong `discounts`.
     - Nếu để trống: tự sinh mã (`COMBO...`, `SP...`, `BILL...`, `VOUCHER...`) và tự thêm hậu tố `_2`, `_3` nếu bị trùng.
  4. **Insert bảng `discounts`** (L2072–2078) lấy về `discount_id`.
  5. **Lưu các bảng quy tắc con** qua `savePromotionRules(...)` (dòng **1722–1820**):
     - Nếu bật sản phẩm: gọi `resolvePromotionVariantIds(...)` (L1695–1720) để tìm toàn bộ `variant_id` từ danh sách `productIds` hoặc `categoryId` (bao gồm cả danh mục con), rồi insert vào `discount_by_product`.
     - Nếu bật hóa đơn: insert từng bậc vào `discount_by_invoice`.
     - Nếu bật voucher: insert vào `discount_by_voucher`.
  6. **Lưu metadata mở rộng** qua `savePromotionMetaConfig(...)` (dòng **1822–1896**): ghi `description`, `beginDateTime`/`endDateTime`, cấu hình chi tiết 3 loại ưu đãi, và `voucherGrants` (nếu có chọn sẵn khách hàng) vào `server/data/promo-meta.json`.
  7. Bắn realtime `broadcastRealtime("PROMOTION_CHANGED", { action: "created", id })` (L2089) và trả `201 Created`.

---

## 2.5. Chức năng SỬA / CHỈNH SỬA chương trình khuyến mãi

Trong module Khuyến mãi có **3 hình thức chỉnh sửa**:

### Hình thức 1: Chỉnh sửa đầy đủ chương trình (Form Modal)
1. **Nút bấm mở form sửa**:
   - Biểu tượng cây bút ở cột Thao tác mỗi dòng (`onclick="editPromotion(${item.id})"`, `admin/js/admin.js` dòng **3387**).
   - Nút `"Chỉnh sửa chương trình"` ở footer panel chi tiết (`onclick="editPromotion(${promo.id})"`, dòng **3674**).
2. **Đổ dữ liệu cũ lên form**: `window.editPromotion(id)` (`admin/js/admin.js` dòng **3682–3824**):
   - Tìm `item` trong `state.promotions`.
   - Gán `form.querySelector('[name="id"]').value = item.id` (dòng **3689**) — đây là cờ để lúc submit biết là **Cập nhật (`PUT`)**.
   - Đổ toàn bộ thông tin: tên, mã, mô tả, ngày giờ bắt đầu/kết thúc, trạng thái, tick lại 3 checkbox Sản phẩm / Hóa đơn / Voucher.
   - Khôi phục danh sách sản phẩm đã chọn (`state.promoPickedProductIds`), vẽ lại từng bậc hóa đơn (`addPromoInvoiceTierRow`), khôi phục cấu hình voucher và đánh dấu các khách hàng đã nhận voucher (`state.promoModalCustAlreadyIds` — bị disable để không phát trùng).
   - Đổi tiêu đề modal thành `"Cập nhật chương trình khuyến mãi"` và gọi `openFormModal("promotionsModal")`.
3. **Submit cập nhật**:
   - Dùng chung sự kiện submit của `#promotionForm` (`admin/js/admin.js` dòng **4001–4150**).
   - Vì `id` có giá trị → đi vào nhánh `if (id)` (dòng **4135–4138**):
     ```js
     await api(`/promotions/${id}`, { method: "PUT", body });
     ```
4. **Backend cập nhật**: `router.put("/promotions/:id", ...)` (`server/admin-routes.js` dòng **2093–2191**):
   - Phát hiện sửa đầy đủ qua biến `isFullRuleEdit` (dòng 2111–2112).
   - Chạy lại `validatePromotionEconomics(payload)` (dòng 2115).
   - Kiểm tra trùng `code` với các chương trình khác (`.neq("discount_id", id)`, dòng 2122–2129).
   - Update bảng `discounts` kèm `updated_at` (dòng 2148).
   - Cập nhật `server/data/promo-meta.json` qua `savePromotionMetaConfig` (dòng 2158).
   - **Cập nhật lại các bảng quy tắc con** (dòng 2161–2173):
     - Đọc giữ lại `prevTimesUsed` từ `discount_by_voucher` để không mất số lượt đã dùng.
     - Xóa hết dòng cũ theo `discount_id` ở 3 bảng `discount_by_product`, `discount_by_invoice`, `discount_by_voucher`.
     - Gọi `savePromotionRules(id, ..., prevTimesUsed)` để ghi bộ quy tắc mới.
   - Bắn realtime `PROMOTION_CHANGED` (`action: "updated"`).

### Hình thức 2: Sửa nhanh trạng thái (Kích hoạt / Tạm ngưng)
- **Đổi trạng thái 1 chương trình**:
  - Nút Pause/Play ở dòng bảng (L3388–3390) hoặc nút ở footer chi tiết (L3675–3677) → `window.togglePromotion(id)` (`admin/js/admin.js` dòng **3826–3847**).
  - Gửi `PUT /api/admin/promotions/${id}` chỉ với `{ isActive: nextEnable, status: ... }`.
  - Ở backend, vì `isFullRuleEdit === false` nên chỉ update đúng cột `is_active` trên bảng `discounts` (nhanh và an toàn, không xóa/tạo lại rule con).
- **Đổi trạng thái hàng loạt**:
  - Tick checkbox chọn nhiều chương trình (`togglePromoSelectOne` L2994–2999, `togglePromoSelectAll` L3001–3012) → hiện thanh `#promoBulkBar` (`admin/dashboard.html` L825–838).
  - Bấm `"Kích hoạt"` hoặc `"Tạm ngưng"` → `window.bulkTogglePromotions(enable)` (`admin/js/admin.js` dòng **3089–3113**) → dùng `Promise.all` gọi `PUT /api/admin/promotions/${id}` cho toàn bộ ID đã chọn.

### Hình thức 3: Phát bổ sung Voucher cho khách hàng
- Nút `"Phát voucher"` trong hộp Voucher ở panel chi tiết (`admin/js/admin.js` dòng **3600**).
- Mở modal `#issueVoucherModal` (`admin/dashboard.html` dòng **1165–1185**) bằng `window.openIssueVoucherModal(promoId)` (`admin/js/admin.js` dòng **3868–3901**).
- Chọn khách hàng (`toggleIssueCustomer` L3903–3913) và bấm submit `#issueVoucherForm` (L3971–3998) → gọi `POST /api/admin/promotions/${promoId}/issue-voucher`.
- Backend (`server/admin-routes.js` dòng **2193–2235**): truy vấn thông tin `users`, bỏ qua khách đã có trong `voucherGrants`, thêm khách mới vào `server/data/promo-meta.json`, bắn realtime `PROMOTION_CHANGED` (`action: "voucher_issued"`).

---

## 2.6. Chức năng XÓA chương trình khuyến mãi

### A. Xóa 1 chương trình
- **Nút xóa**: Biểu tượng thùng rác trên từng dòng (`onclick="deletePromotion(${item.id})"`, `admin/js/admin.js` dòng **3391**).
- **Frontend**: `window.deletePromotion(id)` (`admin/js/admin.js` dòng **3849–3865**):
  - Hiện hộp thoại `confirm(...)` xác nhận.
  - Gọi `api("/promotions/" + id, { method: "DELETE" })`.
  - Nếu đang ghim / xem nhanh chính chương trình vừa xóa thì bỏ ghim, xóa khỏi `state.promoSelectedIds`, hiện toast thông báo từ server (`res.message`) và tải lại `loadPromotions()`.

### B. Xóa hàng loạt
- **Nút xóa hàng loạt**: Nút `"Xóa"` trên thanh `#promoBulkBar` (`admin/dashboard.html` dòng **835**, `onclick="bulkDeletePromotions()"`).
- **Frontend**: `window.bulkDeletePromotions()` (`admin/js/admin.js` dòng **3047–3077**):
  - Hỏi xác nhận số lượng cần xóa.
  - Gọi song song `Promise.all(ids.map(id => api("/promotions/" + id, { method: "DELETE" })))`.
  - Đếm tách biệt số lượng đã **xóa cứng** (`!r.softDeleted`) và số lượng bị chuyển sang **ngưng áp dụng** (`softDeleted`) để hiện thông báo chính xác cho người dùng.

### C. Backend xử lý Xóa cứng vs Xóa mềm (Soft Delete)
- **Route**: `router.delete("/promotions/:id", ...)` (`server/admin-routes.js` dòng **2237–2263**):
  1. Kiểm tra trong bảng `orders` xem có đơn hàng nào đang tham chiếu `discount_id = id` hay chưa (dòng **2239**).
  2. **Trường hợp 1 — Đã có đơn hàng sử dụng (`used.length > 0`) → Xóa mềm (Soft Delete)** (dòng **2241–2250**):
     - Không xóa bản ghi để giữ toàn vẹn lịch sử đơn hàng & báo cáo doanh thu.
     - Chỉ cập nhật `discounts.is_active = false`.
     - Bắn realtime `PROMOTION_CHANGED` (`action: "paused"`) và trả `{ ok: true, softDeleted: true, message: "Chương trình đã có đơn hàng sử dụng. Chỉ ngưng áp dụng, không xóa." }`.
  3. **Trường hợp 2 — Chưa có đơn hàng nào dùng → Xóa cứng (Hard Delete)** (dòng **2252–2262**):
     - Lần lượt xóa các bảng con trước để tránh lỗi khóa ngoại: `discount_by_product` → `discount_by_invoice` → `discount_by_voucher`.
     - Xóa bản ghi chính ở bảng `discounts`.
     - Xóa metadata tương ứng trong `server/data/promo-meta.json` (`delete meta[String(id)]`).
     - Bắn realtime `PROMOTION_CHANGED` (`action: "deleted"`) và trả `{ ok: true, softDeleted: false }`.

---

## 2.7. Đồng bộ thời gian thực (Realtime SSE & BroadcastChannel)

Cả 2 module đều tự động cập nhật giao diện mà không cần F5 khi có thay đổi từ tab khác hoặc người dùng khác:
- **Backend phát sự kiện**: `broadcastRealtime("INVOICE_CHANGED", ...)` (`server/admin-routes.js` L2426) và `broadcastRealtime("PROMOTION_CHANGED", ...)` (L2089, L2189, L2233, L2244, L2261).
- **Frontend lắng nghe**: `handleAdminRealtime` trong `admin/js/admin.js` dòng **8739–8747**:
  - `PROMOTION_CHANGED` → tự động gọi `loadPromotions()`.
  - `INVOICE_CHANGED` → tự động gọi `loadInvoices()` và `loadOverview()`.
