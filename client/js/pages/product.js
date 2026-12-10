(async () => {
  const { api, $, $$, money, esc, toast, variantLabel, requireLogin, refreshCartCount, productCard, navigate, continueShopping } = Jewels;
  const id = new URLSearchParams(location.search).get("id");
  const root = $("#productRoot");
  if (!root) return;
  if (!id) {
    root.innerHTML = '<div class="empty"><h3>Thiếu mã sản phẩm</h3><a class="btn" href="shop.html">Về cửa hàng</a></div>';
    document.dispatchEvent(new Event("jewels:page-content-ready"));
    return;
  }

  let p;
  try { p = await api("/products/" + encodeURIComponent(id)); }
  catch (e) {
    if (!root.isConnected) return;
    root.innerHTML = `<div class="empty"><h3>${esc(e.message)}</h3><a class="btn" href="shop.html">Về cửa hàng</a></div>`;
    document.dispatchEvent(new Event("jewels:page-content-ready"));
    return;
  }
  if (!root.isConnected) return;

  document.title = p.name + " - Jewels";
  $("#crumbName").textContent = p.name;
  let variant = p.variants.find((v) => v.stock > 0) || p.variants[0] || null;
  let qty = 1;
  let imgIndex = 0;

  function imageFor(v) {
    const i = p.images.findIndex((img) => v && img.variantId === v.id);
    return i >= 0 ? i : imgIndex;
  }

  function stockHtml(v) {
    if (!v) return '<div class="stock out">Sản phẩm tạm ngừng kinh doanh</div>';
    if (v.stock <= 0) return '<div class="stock out">Hết hàng</div>';
    if (v.stock <= 5) return `<div class="stock low">Chỉ còn ${v.stock} sản phẩm</div>`;
    return `<div class="stock ok">Còn hàng (${v.stock})</div>`;
  }

  function getProductQtyState(q, v) {
    const stock = v && v.stock > 0 ? Number(v.stock) : 0;
    const maxStock = stock > 0 ? stock : 1;
    const decDisabled = stock <= 0 || q <= 1;
    const incDisabled = stock <= 0 || q >= stock;
    const decTip = stock > 0 && q <= 1 ? "Tối thiểu 1 món" : "";
    const incTip = incDisabled
      ? (stock > 0 ? `Chỉ còn ${stock} sản phẩm trong kho` : "Sản phẩm hiện đã hết hàng")
      : "";
    return { maxStock, decDisabled, incDisabled, decTip, incTip };
  }

  function syncProductQtyControls() {
    const { maxStock, decDisabled, incDisabled, decTip, incTip } = getProductQtyState(qty, variant);
    const inp = $("#qtyVal");
    if (inp) {
      inp.value = qty;
      inp.max = String(maxStock);
    }
    const decBtn = root.querySelector('.qty button[data-q="-1"]');
    const incBtn = root.querySelector('.qty button[data-q="1"]');
    if (decBtn) {
      decBtn.classList.toggle("is-disabled", decDisabled);
      if (decDisabled) decBtn.setAttribute("aria-disabled", "true");
      else decBtn.removeAttribute("aria-disabled");
      if (decTip) decBtn.setAttribute("data-qty-tip", decTip);
      else decBtn.removeAttribute("data-qty-tip");
    }
    if (incBtn) {
      incBtn.classList.toggle("is-disabled", incDisabled);
      if (incDisabled) incBtn.setAttribute("aria-disabled", "true");
      else incBtn.removeAttribute("aria-disabled");
      if (incTip) incBtn.setAttribute("data-qty-tip", incTip);
      else incBtn.removeAttribute("data-qty-tip");
    }
  }

  function render() {
    const price = variant ? variant.price : p.basePrice;
    const origPrice = variant ? (variant.originalPrice || variant.price) : (p.originalBasePrice || p.basePrice);
    const hasDisc = Boolean(variant ? variant.hasDiscount : p.hasDiscount);
    const discPercent = Number(variant ? variant.discountPercent : p.discountPercent) || 0;
    const canBuy = variant && variant.stock > 0;
    const { maxStock, decDisabled, incDisabled, decTip, incTip } = getProductQtyState(qty, variant);
    root.innerHTML = `
      <div class="product">
        <div class="gallery">
          <div class="main">
            ${hasDisc && discPercent > 0 ? `<span class="tag" style="background:linear-gradient(135deg, #dc2626, #b91c1c);color:#fff;font-weight:700;box-shadow:0 2px 6px rgba(220,38,38,0.35);position:absolute;top:16px;left:16px;z-index:5;">🔥 GIẢM -${discPercent}%</span>` : ""}
            <img id="mainImg" src="${esc(p.images[imgIndex].url)}" alt="${esc(p.name)}">
            <div class="sparkle-container" aria-hidden="true">
              <span class="sparkle sp-1">✦</span>
              <span class="sparkle sp-2">✦</span>
              <span class="sparkle sp-3">✦</span>
            </div>
          </div>
          ${p.images.length > 1 ? `<div class="thumbs">${p.images.map((im, i) => `<button class="${i === imgIndex ? "active" : ""}" data-img="${i}" aria-label="Ảnh ${i + 1}"><img src="${esc(im.url)}" alt=""></button>`).join("")}</div>` : ""}
        </div>
        <div class="info">
          <p class="eyebrow">${esc(p.category)}</p>
          <h1>${esc(p.name)}</h1>
          ${hasDisc ? `
          <div style="display:flex;align-items:baseline;gap:12px;margin:8px 0 12px;flex-wrap:wrap;">
            <span class="price" style="color:#dc2626;font-size:1.8rem;font-weight:700;margin:0;">${money(price)}</span>
            ${origPrice > price ? `<span style="font-size:1.1rem;color:#888;text-decoration:line-through;">${money(origPrice)}</span>` : ""}
          </div>` : `<span class="price">${money(price)}</span>`}
          ${hasDisc && discPercent > 0 ? `
          <div style="margin-bottom:12px;padding:8px 12px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:0.85rem;color:#991b1b;display:flex;align-items:center;gap:6px">
            <span>⚡ <b>Khuyến mãi thời gian thực:</b> Sản phẩm đang được áp dụng mức giảm <b>-${discPercent}%</b> trực tiếp hôm nay!</span>
          </div>` : ""}
          <p class="muted">${esc(p.description || "")}</p>
          ${p.variants.length ? `<div class="opt-group"><span>Phiên bản</span><div class="chips">
            ${p.variants.map((v) => `<button class="chip ${variant && v.id === variant.id ? "active" : ""}" data-v="${v.id}" ${v.stock <= 0 ? "disabled" : ""}>${esc(variantLabel(v) || "Tiêu chuẩn")}${v.hasDiscount && v.discountPercent > 0 ? ` <span style="color:#dc2626;font-weight:700;font-size:0.75rem;">(-${v.discountPercent}%)</span>` : ""}</button>`).join("")}
          </div></div>` : ""}
          ${stockHtml(variant)}
          <div class="buy-row">
            <div class="qty" aria-label="Số lượng"><button type="button" data-q="-1" aria-label="Giảm"${decDisabled ? ' class="is-disabled" aria-disabled="true"' : ""}${decTip ? ` data-qty-tip="${esc(decTip)}"` : ""}>−</button><input type="number" id="qtyVal" class="qty-field" value="${qty}" min="1" max="${maxStock}" aria-label="Số lượng"><button type="button" data-q="1" aria-label="Tăng"${incDisabled ? ' class="is-disabled" aria-disabled="true"' : ""}${incTip ? ` data-qty-tip="${esc(incTip)}"` : ""}>+</button></div>
            <button class="btn gold" id="addBtn" ${canBuy ? "" : "disabled"}>Thêm vào giỏ hàng</button>
            <button class="btn outline" id="buyBtn" ${canBuy ? "" : "disabled"}>Mua ngay</button>
            <button type="button" class="btn outline" id="continueShopBtn">Tiếp tục mua sắm</button>
          </div>
          <div style="margin-top:24px;padding:16px 20px;background:var(--gold-wash);border-radius:12px;border:1px solid #ebd9b5;display:grid;gap:8px;font-size:0.88rem;color:#5a3f14">
            <div>✨ <b>Cam kết chính hãng:</b> Đầy đủ chứng thư kiểm định kèm theo kiện hàng</div>
            <div>🛡️ <b>Bảo hành trọn đời:</b> Miễn phí làm mới, siêu âm & kiểm tra chấu giữ đá</div>
            <div>🚚 <b>Giao hàng niêm phong:</b> Bảo hiểm vận chuyển 100% giá trị sản phẩm</div>
          </div>
          ${variant ? `<dl class="spec">
            ${variant.material ? `<div><dt>Chất liệu</dt><dd>${esc(variant.material)}</dd></div>` : ""}
            ${variant.gemstone ? `<div><dt>Đá quý</dt><dd>${esc(variant.gemstone)}</dd></div>` : ""}
            ${variant.size != null ? `<div><dt>Kích thước</dt><dd>${variant.size}</dd></div>` : ""}
            ${variant.certificate ? `<div><dt>Mã kiểm định</dt><dd>${esc(variant.certificate)}</dd></div>` : ""}
          </dl>` : ""}
        </div>
      </div>`;
  }

  async function addToCart(goCheckout) {
    try { await requireLogin(); } catch { return; }
    if (goCheckout) {
      if (!variant || !variant.id) {
        toast("Vui lòng chọn phiên bản sản phẩm.", "warn");
        return;
      }
      location.href = `checkout.html?buyNow=1&variantId=${encodeURIComponent(variant.id)}&qty=${encodeURIComponent(qty)}`;
      return;
    }
    const btn = $("#addBtn");
    if (btn) btn.disabled = true;
    try {
      await api("/cart/items", { method: "POST", body: { variantId: variant.id, quantity: qty } });
      await refreshCartCount();
      toast("Đã thêm vào giỏ hàng", "ok");
    } catch (e) { toast(e.message, "error"); }
    finally { if (btn) btn.disabled = false; }
  }

  root.addEventListener("click", (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.img) { imgIndex = +t.dataset.img; render(); }
    else if (t.dataset.v) { variant = p.variants.find((v) => v.id === +t.dataset.v); qty = Math.min(qty, variant.stock || 1); imgIndex = imageFor(variant); render(); }
    else if (t.dataset.q) {
      if (t.classList.contains("is-disabled")) return;
      const maxS = variant?.stock > 0 ? Number(variant.stock) : 1;
      qty = Math.max(1, Math.min(maxS, qty + +t.dataset.q));
      syncProductQtyControls();
    }
    else if (t.id === "addBtn") addToCart(false);
    else if (t.id === "buyBtn") addToCart(true);
    else if (t.id === "continueShopBtn") {
      if (typeof continueShopping === "function") continueShopping(e);
      else navigate("shop.html");
    }
  });

  root.addEventListener("input", (e) => {
    if (e.target.id === "qtyVal") {
      let val = parseInt(e.target.value);
      if (isNaN(val) || val < 1) val = 1;
      const maxStock = variant?.stock > 0 ? Number(variant.stock) : 1;
      if (val > maxStock) val = maxStock;
      qty = val;
      syncProductQtyControls();
    }
  });

  root.addEventListener("change", (e) => {
    if (e.target.id === "qtyVal") {
      let val = parseInt(e.target.value);
      if (isNaN(val) || val < 1) val = 1;
      const maxStock = variant?.stock > 0 ? Number(variant.stock) : 1;
      if (val > maxStock) val = maxStock;
      qty = val;
      syncProductQtyControls();
    }
  });

  render();
  if (p.related.length) {
    $("#relatedSection").hidden = false;
    $("#related").innerHTML = p.related.map((r) => productCard({ ...r, category: p.category, maxPrice: r.price })).join("");
  }
  document.dispatchEvent(new Event("jewels:page-content-ready"));
})();
