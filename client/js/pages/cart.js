(async () => {
  const { api, $, money, esc, toast, variantLabel, setCartCount, openAuth, onLogin, navigate, ready, getLastShopUrl, continueShopping: goBackToShop } = Jewels;
  const root = $("#cartRoot");
  if (!root) return;

  const DEFAULT_SHIPPING_FEE = 30000;
  let cartState = null;
  let knownShippingFee = DEFAULT_SHIPPING_FEE;
  const pendingTimers = new Map(); // itemId -> { timer, qty }
  const inFlightPromises = new Set();
  const deletingIds = new Set();
  const itemSeq = new Map(); // itemId -> sequence number

  async function load() {
    if (!root.isConnected) return;
    if (!Jewels.state.user) {
      cartState = null;
      root.innerHTML = `<div class="empty"><h3>Vui lòng đăng nhập</h3><p>Đăng nhập để xem giỏ hàng và tiếp tục mua sắm.</p><button type="button" class="btn" id="goLogin">Đăng nhập / Đăng ký</button></div>`;
      $("#goLogin", root)?.addEventListener("click", () => openAuth());
      return;
    }
    try {
      const cart = await api("/cart");
      if (!root.isConnected) return;
      if (cart.shipping > 0) knownShippingFee = cart.shipping;
      cartState = cart;
      setCartCount(cart.count);
      render(cart);
    } catch (e) {
      if (!root.isConnected) return;
      root.innerHTML = `<div class="empty"><h3>Không tải được giỏ hàng</h3><p>${esc(e.message)}</p></div>`;
    }
  }

  function continueShopping(e) {
    if (typeof goBackToShop === "function") {
      goBackToShop(e);
      return;
    }
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const targetUrl = typeof getLastShopUrl === "function" ? getLastShopUrl() : "shop.html";
    if (navigate) navigate(targetUrl);
    else location.href = targetUrl;
  }

  function computeCartMetrics(cart) {
    const items = cart.items || [];
    const count = items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
    const subtotal = items.reduce((s, i) => s + (Number(i.subtotal) || 0), 0);
    const freeFrom = Number(cart.freeShippingFrom) || 10000000;
    const shipping = subtotal === 0 || subtotal >= freeFrom ? 0 : knownShippingFee;
    const total = subtotal + shipping;
    const blocked = items.some((i) => !i.available || i.quantity > i.stock);
    const remain = freeFrom - subtotal;
    const directSaved = items.reduce(
      (sum, i) => (i.hasDiscount && i.originalPrice > i.price ? sum + (i.originalPrice - i.price) * i.quantity : sum),
      0
    );
    cart.count = count;
    cart.subtotal = subtotal;
    cart.shipping = shipping;
    return { count, subtotal, shipping, total, blocked, remain, directSaved };
  }

  function recalcAndPatchSummary() {
    if (!cartState) return;
    const { count, subtotal, shipping, total, blocked, remain, directSaved } = computeCartMetrics(cartState);
    setCartCount(count);

    const countEl = $("#cartCountHeading", root);
    if (countEl) countEl.textContent = `Sản phẩm (${count})`;

    const subEl = $("#cartSubtotalVal", root);
    if (subEl) subEl.textContent = money(subtotal);

    const savedRow = $("#cartSavedRow", root);
    const savedVal = $("#cartSavedVal", root);
    if (savedRow && savedVal) {
      savedRow.hidden = !(directSaved > 0);
      savedVal.textContent = `-${money(directSaved)}`;
    }

    const shipEl = $("#cartShippingVal", root);
    if (shipEl) shipEl.textContent = shipping ? money(shipping) : "Miễn phí";

    const totEl = $("#cartTotalVal", root);
    if (totEl) totEl.textContent = money(total);

    const freeShipEl = $("#cartFreeShipBox", root);
    if (freeShipEl) {
      if (remain > 0) {
        freeShipEl.hidden = false;
        freeShipEl.innerHTML = `Mua thêm <b>${money(remain)}</b> để được miễn phí vận chuyển.`;
      } else {
        freeShipEl.hidden = true;
      }
    }

    const checkoutBtn = $("#checkoutBtn", root);
    if (checkoutBtn) {
      if (blocked) {
        checkoutBtn.setAttribute("aria-disabled", "true");
        checkoutBtn.style.opacity = ".5";
        checkoutBtn.style.pointerEvents = "none";
      } else {
        checkoutBtn.removeAttribute("aria-disabled");
        checkoutBtn.style.opacity = "";
        checkoutBtn.style.pointerEvents = "";
      }
    }

    const blockedWarn = $("#cartBlockedWarn", root);
    if (blockedWarn) blockedWarn.hidden = !blocked;
  }

  function getQtyButtonState(item) {
    const hasStockCap = Number(item.stock) > 0;
    const maxStock = hasStockCap ? Number(item.stock) : 99;
    const qty = Number(item.quantity) || 1;
    const decDisabled = !item.available || qty <= 1;
    const incDisabled = !item.available || (hasStockCap && qty >= Number(item.stock)) || qty >= maxStock;
    const decTip = qty <= 1 ? "Tối thiểu 1 món" : "";
    const incTip = !item.available
      ? "Sản phẩm đã hết hàng"
      : (hasStockCap && qty >= Number(item.stock) ? `Chỉ còn ${item.stock} sản phẩm trong kho` : "");
    return { maxStock, decDisabled, incDisabled, decTip, incTip };
  }

  function syncRowQtyButtons(row, item) {
    if (!row || !item) return;
    const { maxStock, decDisabled, incDisabled, decTip, incTip } = getQtyButtonState(item);
    const decBtn = row.querySelector('button[data-act="dec"]');
    const incBtn = row.querySelector('button[data-act="inc"]');
    const inp = row.querySelector(".cart-qty-inp");
    if (inp) inp.max = String(maxStock);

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

  function render(cart) {
    const lastShopHref = typeof getLastShopUrl === "function" ? getLastShopUrl() : "shop.html";
    if (!cart.items.length) {
      root.innerHTML = `<div class="empty"><h3>Giỏ hàng đang trống</h3><p>Hãy chọn cho mình món trang sức ưng ý.</p><a class="btn btn-continue-shopping" href="${esc(lastShopHref)}">Tiếp tục mua sắm</a></div>`;
      return;
    }
    const { count, subtotal, shipping, total, blocked, remain, directSaved } = computeCartMetrics(cart);
    root.innerHTML = `
      <div class="layout-2">
        <section class="panel" id="cartItemsPanel">
          <h3 id="cartCountHeading">Sản phẩm (${count})</h3>
          ${cart.items.map((i) => {
            const { maxStock, decDisabled, incDisabled, decTip, incTip } = getQtyButtonState(i);
            return `
            <article class="line-item ${i.available ? "" : "unavailable"}" data-id="${i.id}">
              <a href="product.html?id=${i.productId}"><img src="${esc(i.image)}" alt="${esc(i.name)}"></a>
              <div>
                <h4><a href="product.html?id=${i.productId}">${esc(i.name)}</a></h4>
                ${Array.isArray(i.variants) && i.variants.length >= 2 ? `
                  <div class="cart-variant-wrap">
                    <select class="cart-variant-select" data-cart-item-id="${i.id}" aria-label="Chọn loại sản phẩm">
                      ${i.variants.map((v) => {
                        const vText = variantLabel(v) || `Phiên bản #${v.id}`;
                        const extra = v.stock <= 0 ? " (Hết hàng)" : v.hasDiscount ? ` (-${v.discountPercent}%)` : "";
                        return `<option value="${v.id}" ${Number(v.id) === Number(i.variantId) ? "selected" : ""} ${v.stock <= 0 ? "disabled" : ""}>${esc(vText + extra)}</option>`;
                      }).join("")}
                    </select>
                  </div>
                ` : ""}
                <small class="line-variant-label">${esc(variantLabel(i))}</small>
                ${i.hasDiscount && i.originalPrice > i.price ? `
                  <div style="display:flex;align-items:center;gap:6px;margin:2px 0;">
                    <span style="color:#dc2626;font-weight:700;font-size:0.92rem;">${money(i.price)}</span>
                    <span style="color:#94a3b8;text-decoration:line-through;font-size:0.8rem;">${money(i.originalPrice)}</span>
                    <span style="background:#dc2626;color:#fff;font-size:0.72rem;font-weight:700;padding:1px 5px;border-radius:4px;">🔥 -${i.discountPercent}%</span>
                  </div>
                ` : `<small>${money(i.price)}</small>`}
                <small class="line-stock-info" style="display:block;color:var(--ink-soft);margin-top:2px;">Hiện có: ${Number(i.stock) || 0} sản phẩm</small>
                <span class="warn line-stock-warn" ${!i.available || i.quantity > i.stock ? "" : "hidden"}>${!i.available ? "Sản phẩm đã hết hàng hoặc ngừng kinh doanh" : `Chỉ còn ${i.stock} sản phẩm`}</span>
              </div>
              <div class="right">
                <strong class="price line-subtotal-val" style="${i.hasDiscount ? "color:#dc2626;" : ""}">${money(i.subtotal)}</strong>
                <div class="qty">
                  <button type="button" data-act="dec" aria-label="Giảm"${decDisabled ? ' class="is-disabled" aria-disabled="true"' : ""}${decTip ? ` data-qty-tip="${esc(decTip)}"` : ""}>−</button>
                  <input type="number" class="qty-field cart-qty-inp" value="${i.quantity}" min="1" max="${maxStock}" inputmode="numeric" aria-label="Số lượng">
                  <button type="button" data-act="inc" aria-label="Tăng"${incDisabled ? ' class="is-disabled" aria-disabled="true"' : ""}${incTip ? ` data-qty-tip="${esc(incTip)}"` : ""}>+</button>
                </div>
                <button type="button" class="remove" data-act="rm">Xóa</button>
              </div>
            </article>`;
          }).join("")}
          <a class="link-btn btn-continue-shopping" href="${esc(lastShopHref)}" style="display:inline-block;margin-top:14px">← Tiếp tục mua sắm</a>
        </section>
        <aside class="panel">
          <h3>Tóm tắt đơn hàng</h3>
          <div class="sum-row"><span>Tạm tính</span><strong id="cartSubtotalVal">${money(subtotal)}</strong></div>
          <div class="sum-row" id="cartSavedRow" style="color:#16a34a;" ${directSaved > 0 ? "" : "hidden"}><span>Tiết kiệm ưu đãi</span><strong id="cartSavedVal">-${money(directSaved)}</strong></div>
          <div class="sum-row"><span>Phí vận chuyển</span><strong id="cartShippingVal">${shipping ? money(shipping) : "Miễn phí"}</strong></div>
          <div class="sum-row total"><span>Tổng cộng</span><strong id="cartTotalVal">${money(total)}</strong></div>
          <div class="free-ship" id="cartFreeShipBox" ${remain > 0 ? "" : "hidden"}>Mua thêm <b>${money(Math.max(0, remain))}</b> để được miễn phí vận chuyển.</div>
          <p class="muted" style="font-size:.85rem">Mã giảm giá có thể nhập ở bước thanh toán.</p>
          <a class="btn gold block" id="checkoutBtn" href="checkout.html" ${blocked ? 'aria-disabled="true" style="opacity:.5;pointer-events:none"' : ""}>Tiến hành thanh toán</a>
          <p class="warn" id="cartBlockedWarn" style="margin-top:10px" ${blocked ? "" : "hidden"}>Vui lòng điều chỉnh các sản phẩm không đủ hàng.</p>
        </aside>
      </div>`;
  }

  function sendQtyPut(id, qty, seq) {
    const req = api("/cart/items/" + encodeURIComponent(id), {
      method: "PUT",
      body: { quantity: qty },
    }).catch(async (err) => {
      // Chỉ xử lý lỗi nếu đây là thao tác mới nhất của dòng này và dòng chưa bị xóa
      if (itemSeq.get(id) === seq && !deletingIds.has(id)) {
        toast(err.message || "Không thể cập nhật số lượng", "error");
        await load();
      }
    });
    inFlightPromises.add(req);
    req.finally(() => inFlightPromises.delete(req));
    return req;
  }

  function scheduleQtySync(id, qty) {
    const prev = pendingTimers.get(id);
    if (prev) clearTimeout(prev.timer);
    const seq = (itemSeq.get(id) || 0) + 1;
    itemSeq.set(id, seq);
    const timer = setTimeout(() => {
      pendingTimers.delete(id);
      if (!deletingIds.has(id)) {
        sendQtyPut(id, qty, seq);
      }
    }, 180);
    pendingTimers.set(id, { timer, qty, seq });
  }

  async function flushPendingSyncs() {
    const immediate = [];
    for (const [id, entry] of pendingTimers.entries()) {
      clearTimeout(entry.timer);
      pendingTimers.delete(id);
      if (!deletingIds.has(id)) {
        immediate.push(sendQtyPut(id, entry.qty, entry.seq));
      }
    }
    if (immediate.length || inFlightPromises.size) {
      await Promise.allSettled([...immediate, ...inFlightPromises]);
    }
  }

  function updateItemQtyOptimistic(row, item, nextQty) {
    const maxStock = item.stock > 0 ? item.stock : 99;
    let clamped = parseInt(nextQty, 10);
    if (isNaN(clamped) || clamped < 1) clamped = 1;
    if (clamped > maxStock) {
      clamped = maxStock;
    }

    const inp = row.querySelector(".cart-qty-inp");
    if (inp) inp.value = clamped;

    if (clamped === item.quantity) {
      syncRowQtyButtons(row, item);
      return;
    }

    item.quantity = clamped;
    item.subtotal = Number(item.price || 0) * clamped;
    syncRowQtyButtons(row, item);

    const subEl = row.querySelector(".line-subtotal-val");
    if (subEl) {
      subEl.textContent = money(item.subtotal);
      subEl.classList.remove("is-updating");
      void subEl.offsetWidth;
      subEl.classList.add("is-updating");
    }

    const warnEl = row.querySelector(".line-stock-warn");
    if (warnEl) {
      if (!item.available) {
        warnEl.hidden = false;
        warnEl.textContent = "Sản phẩm đã hết hàng hoặc ngừng kinh doanh";
      } else if (item.quantity > item.stock) {
        warnEl.hidden = false;
        warnEl.textContent = `Chỉ còn ${item.stock} sản phẩm`;
      } else {
        warnEl.hidden = true;
      }
    }

    recalcAndPatchSummary();
    scheduleQtySync(String(item.id), clamped);
  }

  async function removeItemOptimistic(row, item) {
    const id = String(item.id);
    if (deletingIds.has(id)) return;
    deletingIds.add(id);

    // Hủy mọi lệnh PUT đang chờ của sản phẩm này để tránh xung đột với DELETE
    const pending = pendingTimers.get(id);
    if (pending) {
      clearTimeout(pending.timer);
      pendingTimers.delete(id);
    }
    itemSeq.set(id, (itemSeq.get(id) || 0) + 1);

    if (cartState && Array.isArray(cartState.items)) {
      cartState.items = cartState.items.filter((x) => String(x.id) !== id);
    }
    recalcAndPatchSummary();

    row.classList.add("is-removing");
    const animDone = new Promise((r) => setTimeout(r, 180));

    const delReq = api("/cart/items/" + encodeURIComponent(id), { method: "DELETE" });
    inFlightPromises.add(delReq);

    try {
      await animDone;
      if (cartState && cartState.items.length === 0) {
        render(cartState);
      } else {
        row.remove();
      }
      await delReq;
    } catch (err) {
      toast(err.message || "Không thể xóa sản phẩm", "error");
      await load();
    } finally {
      inFlightPromises.delete(delReq);
      deletingIds.delete(id);
    }
  }

  // Ngăn blur của ô số lượng gây giật khi người dùng nhấn trực tiếp vào nút +/- hoặc Xóa
  root.addEventListener("mousedown", (e) => {
    if (e.target.closest("button[data-act]")) {
      e.preventDefault();
    }
  });

  root.addEventListener("click", async (e) => {
    const contBtn = e.target.closest(".btn-continue-shopping");
    if (contBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (pendingTimers.size > 0 || inFlightPromises.size > 0) {
        await flushPendingSyncs();
      }
      continueShopping(e);
      return;
    }

    const checkoutBtn = e.target.closest("#checkoutBtn");
    if (checkoutBtn && (pendingTimers.size > 0 || inFlightPromises.size > 0)) {
      e.preventDefault();
      e.stopPropagation();
      checkoutBtn.style.pointerEvents = "none";
      checkoutBtn.style.opacity = "0.7";
      await flushPendingSyncs();
      checkoutBtn.style.pointerEvents = "";
      checkoutBtn.style.opacity = "";
      if (navigate) navigate("checkout.html");
      else location.href = "checkout.html";
      return;
    }

    const b = e.target.closest("button[data-act]");
    if (!b || !cartState) return;
    e.preventDefault();

    const row = b.closest(".line-item");
    if (!row) return;
    const id = String(row.dataset.id || "");
    if (deletingIds.has(id)) return;

    const item = (cartState.items || []).find((x) => String(x.id) === id);
    if (!item) return;

    if (b.dataset.act === "rm") {
      await removeItemOptimistic(row, item);
    } else if (b.dataset.act === "inc") {
      const maxStock = item.stock > 0 ? item.stock : 99;
      if (b.classList.contains("is-disabled") || !item.available || item.quantity >= maxStock) {
        syncRowQtyButtons(row, item);
        return;
      }
      updateItemQtyOptimistic(row, item, item.quantity + 1);
    } else if (b.dataset.act === "dec") {
      if (b.classList.contains("is-disabled") || !item.available || item.quantity <= 1) {
        syncRowQtyButtons(row, item);
        return;
      }
      updateItemQtyOptimistic(row, item, item.quantity - 1);
    }
  });

  root.addEventListener("change", async (e) => {
    const varSel = e.target.closest(".cart-variant-select");
    if (varSel && cartState) {
      const id = String(varSel.dataset.cartItemId || "");
      const newVariantId = Number(varSel.value);
      const item = (cartState.items || []).find((x) => String(x.id) === id);
      if (!item || !newVariantId || newVariantId === Number(item.variantId)) return;

      const prevVariantId = item.variantId;
      const pickedVar = (item.variants || []).find((v) => Number(v.id) === newVariantId);
      const row = varSel.closest(".line-item");
      if (pickedVar && row) {
        const labelEl = row.querySelector(".line-variant-label");
        if (labelEl) labelEl.textContent = variantLabel(pickedVar);
        const stockEl = row.querySelector(".line-stock-info");
        if (stockEl) stockEl.textContent = `Hiện có: ${Number(pickedVar.stock) || 0} sản phẩm`;
      }

      varSel.disabled = true;
      try {
        await api("/cart/items/" + encodeURIComponent(id), {
          method: "PUT",
          body: { variantId: newVariantId, quantity: item.quantity },
        });
        await load();
      } catch (err) {
        toast(err.message || "Không thể đổi loại sản phẩm", "error");
        varSel.value = String(prevVariantId);
        if (row) {
          const labelEl = row.querySelector(".line-variant-label");
          if (labelEl) labelEl.textContent = variantLabel(item);
          const stockEl = row.querySelector(".line-stock-info");
          if (stockEl) stockEl.textContent = `Hiện có: ${Number(item.stock) || 0} sản phẩm`;
        }
        varSel.disabled = false;
      }
      return;
    }

    const inp = e.target.closest(".cart-qty-inp");
    if (!inp || !cartState) return;
    const row = inp.closest(".line-item");
    if (!row) return;
    const id = String(row.dataset.id || "");
    if (deletingIds.has(id)) return;
    const item = (cartState.items || []).find((x) => String(x.id) === id);
    if (!item) return;
    updateItemQtyOptimistic(row, item, inp.value);
  });

  onLogin(() => {
    if (root.isConnected) load();
  });
  await ready;
  await load();
  document.dispatchEvent(new Event("jewels:page-content-ready"));
})();
