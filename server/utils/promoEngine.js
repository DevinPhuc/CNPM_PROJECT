"use strict";
// Động cơ tính khuyến mãi an toàn kinh tế (Single Source of Truth cho Admin + Client Checkout)
const fs = require("fs");
const path = require("path");

const PROMO_META_FILE = path.join(__dirname, "..", "data", "promo-meta.json");

// Chính sách bảo vệ biên lợi nhuận cho cửa hàng trang sức
const MAX_SINGLE_RULE_PERCENT = 50;          // Không 1 quy tắc đơn lẻ nào được vượt quá 50%
const MAX_TOTAL_ORDER_DISCOUNT_RATIO = 0.40; // Tổng giảm cộng dồn (SP + Hóa đơn + Voucher) tối đa 40% giá gốc
const MAX_ITEM_DISCOUNT_RATIO = 0.40;        // Giảm trực tiếp từng sản phẩm tối đa 40% giá niêm yết

function readPromoMeta() {
  try {
    if (!fs.existsSync(PROMO_META_FILE)) return {};
    const raw = fs.readFileSync(PROMO_META_FILE, "utf8");
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writePromoMeta(meta) {
  try {
    fs.mkdirSync(path.dirname(PROMO_META_FILE), { recursive: true });
    fs.writeFileSync(PROMO_META_FILE, JSON.stringify(meta || {}, null, 2), "utf8");
  } catch (err) {
    console.warn("Không thể ghi promo-meta.json:", err.message);
  }
}

/**
 * Chuẩn hóa mốc thời gian theo múi giờ Việt Nam (UTC+7) để so sánh chính xác cả ngày lẫn giờ phút.
 */
function parseVnDateTime(dtStr, isEnd = false) {
  if (!dtStr) return null;
  const raw = String(dtStr).trim();
  if (!raw) return null;
  // Nếu đã có timezone (Z hoặc +07:00) thì parse trực tiếp
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(raw)) {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  // YYYY-MM-DDTHH:mm hoặc YYYY-MM-DD HH:mm
  const dtMatch = raw.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})(?::(\d{2}))?/);
  if (dtMatch) {
    const sec = dtMatch[3] || (isEnd ? "59" : "00");
    const d = new Date(`${dtMatch[1]}T${dtMatch[2]}:${sec}+07:00`);
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  // Chỉ có YYYY-MM-DD
  const dMatch = raw.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dMatch) {
    const d = new Date(`${dMatch[1]}T${isEnd ? "23:59:59" : "00:00:00"}+07:00`);
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  const fallback = new Date(raw);
  return isNaN(fallback.getTime()) ? null : fallback.getTime();
}

function isPromotionActiveNow(discountRow, metaEntry = {}, nowMs = Date.now()) {
  if (!discountRow || !discountRow.is_active) return false;
  const startMs = parseVnDateTime(metaEntry?.beginDateTime || discountRow.begin_date, false);
  const endMs = parseVnDateTime(metaEntry?.endDateTime || discountRow.end_date, true);
  if (startMs != null && nowMs < startMs) return false;
  if (endMs != null && nowMs > endMs) return false;
  return true;
}

/**
 * Tính số tiền giảm cho 1 đơn giá / 1 mức tiền theo loại giảm (% hoặc cố định) kèm trần maxDiscount.
 */
function calcRuleAmount(baseAmount, { discountType = "percent", discountValue = 0, maxDiscount = null } = {}) {
  const base = Math.max(0, Number(baseAmount) || 0);
  const val = Math.max(0, Number(discountValue) || 0);
  if (base <= 0 || val <= 0) return 0;

  let disc = 0;
  if (discountType === "fixed") {
    disc = Math.round(val);
  } else {
    const safePct = Math.min(MAX_SINGLE_RULE_PERCENT, val);
    disc = Math.round((base * safePct) / 100);
    if (maxDiscount != null && Number(maxDiscount) > 0) {
      disc = Math.min(disc, Math.round(Number(maxDiscount)));
    }
  }
  return Math.max(0, Math.min(disc, base));
}

/**
 * Tính số tiền giảm trực tiếp cho 1 đơn vị sản phẩm (Flash Sale) với trần an toàn MAX_ITEM_DISCOUNT_RATIO.
 */
function calcSafeProductUnitDiscount(originalPrice, { discountType = "percent", discountValue = 0, maxDiscount = null } = {}) {
  const orig = Math.max(0, Number(originalPrice) || 0);
  if (orig <= 0) return 0;
  const raw = calcRuleAmount(orig, { discountType, discountValue, maxDiscount });
  const maxSafe = Math.round(orig * MAX_ITEM_DISCOUNT_RATIO);
  return Math.min(raw, maxSafe);
}

/**
 * Xây dựng danh sách các bậc hóa đơn chuẩn hóa (ưu tiên cấu hình chi tiết trong promo-meta.json).
 */
function resolveInvoiceTiers(dbInvoiceRows = [], metaEntry = {}) {
  const metaTiers = Array.isArray(metaEntry?.invoiceTiersConfig) ? metaEntry.invoiceTiersConfig : [];
  if (metaTiers.length > 0) {
    return metaTiers
      .map((t) => ({
        minTotalPrice: Math.max(0, Number(t.minTotalPrice ?? 0)),
        maxTotalPrice: t.maxTotalPrice != null && t.maxTotalPrice !== "" ? Number(t.maxTotalPrice) : null,
        discountType: t.discountType || "percent",
        discountValue: Number(t.discountValue ?? t.discountPercentage ?? 0),
        maxDiscount: t.maxDiscount != null && t.maxDiscount !== "" ? Number(t.maxDiscount) : null,
        usageLimit: t.usageLimit != null && t.usageLimit !== "" ? Number(t.usageLimit) : null,
        conditionType: t.conditionType || "at_least",
      }))
      .filter((t) => t.discountValue > 0)
      .sort((a, b) => a.minTotalPrice - b.minTotalPrice);
  }
  return (dbInvoiceRows || [])
    .map((t) => ({
      minTotalPrice: Math.max(0, Number(t.min_total_price || 0)),
      maxTotalPrice: null,
      discountType: "percent",
      discountValue: Number(t.discount_percentage || 0),
      maxDiscount: null,
      usageLimit: null,
      conditionType: t.condition_type || "at_least",
    }))
    .filter((t) => t.discountValue > 0)
    .sort((a, b) => a.minTotalPrice - b.minTotalPrice);
}

/**
 * Chọn bậc hóa đơn phù hợp nhất: trong tất cả các bậc đủ điều kiện (Từ <= X và (Đến trống hoặc X < Đến)),
 * luôn chọn bậc có mức giảm tiền cao nhất (nếu bằng tiền thì ưu tiên % giảm cao hơn, rồi ngưỡng Từ cao hơn).
 */
function selectMatchingInvoiceTier(tiers = [], afterProductSubtotal = 0) {
  const amount = Math.max(0, Number(afterProductSubtotal) || 0);
  let best = null;
  let bestDisc = -1;
  for (const t of tiers) {
    const minOk = t.conditionType === "exact" ? amount === t.minTotalPrice : amount >= t.minTotalPrice;
    const maxOk = t.maxTotalPrice == null || amount < t.maxTotalPrice;
    if (minOk && maxOk) {
      const d = calcRuleAmount(amount, t);
      const isBetter =
        d > bestDisc ||
        (d === bestDisc && best && (
          Number(t.discountValue || 0) > Number(best.tier.discountValue || 0) ||
          (Number(t.discountValue || 0) === Number(best.tier.discountValue || 0) &&
            Number(t.minTotalPrice || 0) > Number(best.tier.minTotalPrice || 0))
        ));
      if (isBetter) {
        bestDisc = d;
        best = { tier: t, amount: d };
      }
    }
  }
  return best;
}

/**
 * Tính toán khuyến mãi chuẩn THÁC NƯỚC 3 TẦNG (chống giảm 2 lần + áp trần tổng giảm 40%).
 *
 * Thứ tự tính:
 *   1. Sản phẩm: Không bao giờ giảm 2 lần trên sản phẩm đã giảm trực tiếp trong giỏ (chỉ tính phần chênh lệch nếu có).
 *   2. Bậc hóa đơn: Tính trên tiền hàng SAU giảm sản phẩm (áp đúng khoảng Từ–Đến, loại giảm, giảm tối đa, giới hạn lượt).
 *   3. Voucher: Kiểm tra quyền nhận (nếu phát riêng), tiền hàng SAU giảm hóa đơn >= minOrderAmount, giới hạn lượt dùng,
 *      và tính giảm trên tiền hàng SAU giảm hóa đơn kèm giảm tối đa.
 *   4. Trần an toàn toàn đơn: Tổng (đã giảm trực tiếp ở giỏ + giảm thêm từ mã) <= 40% tổng giá niêm yết gốc.
 */
function calculatePromotionWaterfall({
  d,
  metaEntry = {},
  lines = [],
  uid = null,
  globalUsedOrders = 0,
  userUsedOrders = 0,
  nowMs = Date.now(),
}) {
  const list = (x) => [].concat(x || []).filter(Boolean);
  const voucherRow = list(d.discount_by_voucher)[0] || null;
  const dbInvoiceRows = list(d.discount_by_invoice);
  const dbProductRows = list(d.discount_by_product);

  const originalSubtotal = lines.reduce(
    (s, l) => s + Number(l.originalPrice ?? l.price ?? 0) * Number(l.quantity || 1),
    0
  );
  const cartSubtotal = lines.reduce((s, l) => s + Number(l.subtotal || 0), 0);
  const existingProductDiscount = Math.max(0, originalSubtotal - cartSubtotal);

  if (!isPromotionActiveNow(d, metaEntry, nowMs)) {
    return { eligible: false, error: "Mã giảm giá không hợp lệ hoặc đã hết thời gian áp dụng." };
  }

  const prodCfg = metaEntry?.productConfig || null;
  const vouchCfg = metaEntry?.voucherConfig || null;
  const invoiceTiers = resolveInvoiceTiers(dbInvoiceRows, metaEntry);
  const grants = Array.isArray(metaEntry?.voucherGrants) ? metaEntry.voucherGrants : [];

  const hasProductRule = dbProductRows.length > 0;
  const hasInvoiceRule = invoiceTiers.length > 0;
  const hasVoucherRule = Boolean(
    voucherRow &&
      (Number(vouchCfg?.discountValue ?? voucherRow.discount_percentage ?? 0) > 0 ||
        (!hasProductRule && !hasInvoiceRule) ||
        grants.length > 0)
  );

  // 0. Kiểm tra lượt dùng chung của voucher (nếu có)
  if (voucherRow) {
    const totalUsed = Math.max(Number(voucherRow.times_used || 0), Number(globalUsedOrders || 0));
    if (voucherRow.usage_limit != null && totalUsed >= Number(voucherRow.usage_limit)) {
      return { eligible: false, error: "Mã giảm giá đã hết lượt sử dụng." };
    }
    if (voucherRow.limit_per_cus != null && Number(userUsedOrders || 0) >= Number(voucherRow.limit_per_cus)) {
      return { eligible: false, error: "Bạn đã dùng hết lượt cho mã này." };
    }
  }

  // Nếu voucher được phát riêng cho danh sách khách hàng cụ thể -> chỉ khách trong danh sách mới dùng được (và mỗi tài khoản chỉ dùng 1 lần trừ khi Admin/NV hủy đơn reset lại)
  if (hasVoucherRule && grants.length > 0) {
    const uidStr = String(uid || "");
    const grant = grants.find((g) => String(g.customerId) === uidStr);
    if (!grant) {
      return { eligible: false, error: "Voucher này chỉ áp dụng riêng cho khách hàng được phát mã." };
    }
    if (grant.usedAt) {
      return { eligible: false, error: "Bạn đã sử dụng voucher này rồi." };
    }
  }

  const appliedDetails = [];

  // ---------- TẦNG 1: GIẢM GIÁ SẢN PHẨM (CHỐNG DOUBLE-DIPPING) ----------
  let extraProductDiscount = 0;
  let matchedProductLines = 0;
  let alreadyAppliedSameProductPromo = false;

  if (hasProductRule) {
    // Kiểm tra giới hạn lượt dùng của ưu đãi sản phẩm
    const prodLimit = prodCfg?.usageLimit != null && prodCfg.usageLimit !== "" ? Number(prodCfg.usageLimit) : null;
    if (prodLimit != null && Number(globalUsedOrders || 0) >= prodLimit) {
      return { eligible: false, error: "Ưu đãi sản phẩm của chương trình này đã hết lượt sử dụng." };
    }

    const ruleByVariant = new Map();
    dbProductRows.forEach((r) => {
      if (r.variant_id) ruleByVariant.set(Number(r.variant_id), r);
    });

    lines.forEach((line) => {
      const rule = ruleByVariant.get(Number(line.variantId));
      if (!rule) return;
      matchedProductLines++;

      const qty = Number(line.quantity || 1);
      const origUnit = Number(line.originalPrice ?? line.price ?? 0);
      const alreadyUnitDisc = Math.max(0, origUnit - Number(line.price ?? origUnit));

      // Nếu sản phẩm đã được giảm trực tiếp bởi CHÍNH chương trình này (hoặc mức cao hơn) trong giỏ hàng -> KHÔNG giảm lần 2!
      if (Number(line.discountId) === Number(d.discount_id)) {
        alreadyAppliedSameProductPromo = true;
        return;
      }

      const desiredUnitDisc = calcSafeProductUnitDiscount(origUnit, {
        discountType: prodCfg?.discountType || "percent",
        discountValue: prodCfg?.discountValue ?? rule.discount_percentage,
        maxDiscount: prodCfg?.maxDiscount ?? null,
      });

      const incrementalUnitDisc = Math.max(0, desiredUnitDisc - alreadyUnitDisc);
      if (incrementalUnitDisc > 0) {
        const lineExtra = incrementalUnitDisc * qty;
        extraProductDiscount += lineExtra;
        appliedDetails.push(`Giảm thêm cho "${line.name}" (-${lineExtra.toLocaleString("vi-VN")}đ)`);
      } else if (alreadyUnitDisc > 0) {
        alreadyAppliedSameProductPromo = true;
      }
    });
  }

  const afterProductSubtotal = Math.max(0, cartSubtotal - extraProductDiscount);

  // ---------- TẦNG 2: GIẢM THEO KHOẢNG TIỀN HÓA ĐƠN (TÍNH TRÊN TIỀN SAU GIẢM SẢN PHẨM) ----------
  let invoiceDiscountAmount = 0;
  let invoiceMet = false;
  let lowestMinInvoice = invoiceTiers.length > 0 ? invoiceTiers[0].minTotalPrice : 0;

  if (hasInvoiceRule) {
    const matched = selectMatchingInvoiceTier(invoiceTiers, afterProductSubtotal);
    if (matched) {
      const tLimit = matched.tier.usageLimit;
      if (tLimit != null && Number(globalUsedOrders || 0) >= tLimit) {
        return { eligible: false, error: "Bậc ưu đãi hóa đơn này đã hết lượt sử dụng." };
      }
      invoiceMet = true;
      invoiceDiscountAmount = matched.amount;
      if (invoiceDiscountAmount > 0) {
        const valLbl = matched.tier.discountType === "fixed"
          ? `${matched.tier.discountValue.toLocaleString("vi-VN")}đ`
          : `${matched.tier.discountValue}%`;
        appliedDetails.push(`Giảm hóa đơn ${valLbl} (-${invoiceDiscountAmount.toLocaleString("vi-VN")}đ)`);
      }
    }
  }

  const afterInvoiceSubtotal = Math.max(0, afterProductSubtotal - invoiceDiscountAmount);

  // ---------- TẦNG 3: VOUCHER (TÍNH TRÊN TIỀN SAU GIẢM HÓA ĐƠN) ----------
  let voucherDiscountAmount = 0;
  let voucherMinOrder = 0;
  let voucherMet = true;

  if (hasVoucherRule) {
    voucherMinOrder = Math.max(0, Number(vouchCfg?.minOrderAmount || 0));
    if (afterInvoiceSubtotal < voucherMinOrder) {
      voucherMet = false;
    } else {
      const vType = vouchCfg?.discountType || "percent";
      const vVal = vouchCfg?.discountValue != null ? Number(vouchCfg.discountValue) : Number(voucherRow?.discount_percentage || 0);
      const vMax = vouchCfg?.maxDiscount != null && vouchCfg.maxDiscount !== "" ? Number(vouchCfg.maxDiscount) : null;
      voucherDiscountAmount = calcRuleAmount(afterInvoiceSubtotal, {
        discountType: vType,
        discountValue: vVal,
        maxDiscount: vMax,
      });
      if (voucherDiscountAmount > 0) {
        const valLbl = vType === "fixed" ? `${vVal.toLocaleString("vi-VN")}đ` : `${vVal}%`;
        appliedDetails.push(`Voucher giảm ${valLbl} (-${voucherDiscountAmount.toLocaleString("vi-VN")}đ)`);
      }
    }
  }

  // ---------- KIỂM TRA ĐIỀU KIỆN BẮT BUỘC ----------
  if (hasProductRule && matchedProductLines === 0 && !hasInvoiceRule && !hasVoucherRule) {
    return { eligible: false, error: `Mã "${d.code}" chỉ áp dụng cho sản phẩm chỉ định, giỏ hàng chưa có sản phẩm phù hợp.` };
  }
  if (hasInvoiceRule && !invoiceMet && !hasVoucherRule) {
    const missing = Math.max(0, lowestMinInvoice - afterProductSubtotal);
    return {
      eligible: false,
      missingAmount: missing,
      minTotal: lowestMinInvoice,
      error: `Mã "${d.code}" yêu cầu tiền hàng sau giảm sản phẩm từ ${lowestMinInvoice.toLocaleString("vi-VN")}đ (hiện còn thiếu ${missing.toLocaleString("vi-VN")}đ).`,
    };
  }
  if (hasVoucherRule && !voucherMet) {
    const missing = Math.max(0, voucherMinOrder - afterInvoiceSubtotal);
    return {
      eligible: false,
      missingAmount: missing,
      minTotal: voucherMinOrder,
      error: `Voucher "${d.code}" yêu cầu tiền hàng sau giảm hóa đơn tối thiểu ${voucherMinOrder.toLocaleString("vi-VN")}đ (hiện còn thiếu ${missing.toLocaleString("vi-VN")}đ).`,
    };
  }
  if (hasProductRule && hasInvoiceRule && matchedProductLines === 0) {
    return { eligible: false, error: `Chương trình "${d.name}" yêu cầu giỏ hàng có sản phẩm thuộc phạm vi ưu đãi.` };
  }
  if (hasProductRule && hasInvoiceRule && !invoiceMet) {
    const missing = Math.max(0, lowestMinInvoice - afterProductSubtotal);
    return {
      eligible: false,
      missingAmount: missing,
      minTotal: lowestMinInvoice,
      error: `Chương trình "${d.name}" yêu cầu tiền hàng sau giảm sản phẩm từ ${lowestMinInvoice.toLocaleString("vi-VN")}đ (hiện còn thiếu ${missing.toLocaleString("vi-VN")}đ).`,
    };
  }

  // ---------- TRẦN AN TOÀN LỢI NHUẬN TOÀN ĐƠN (TỐI ĐA 40% GIÁ GỐC) ----------
  const rawCheckoutDiscount = extraProductDiscount + invoiceDiscountAmount + voucherDiscountAmount;
  const maxAllowedCombinedDiscount = Math.round(originalSubtotal * MAX_TOTAL_ORDER_DISCOUNT_RATIO);
  const remainingDiscountRoom = Math.max(0, maxAllowedCombinedDiscount - existingProductDiscount);
  const safeCheckoutDiscount = Math.min(rawCheckoutDiscount, remainingDiscountRoom, cartSubtotal);

  if (safeCheckoutDiscount <= 0) {
    if (alreadyAppliedSameProductPromo && !hasInvoiceRule && !hasVoucherRule) {
      return {
        eligible: false,
        error: `Ưu đãi sản phẩm của chương trình "${d.name}" đã được tự động giảm trực tiếp vào giá giỏ hàng (không áp dụng giảm 2 lần).`,
      };
    }
    if (rawCheckoutDiscount > 0 && remainingDiscountRoom <= 0) {
      return {
        eligible: false,
        error: `Đơn hàng đã đạt mức chiết khấu tối đa (${Math.round(MAX_TOTAL_ORDER_DISCOUNT_RATIO * 100)}% giá niêm yết) theo chính sách cửa hàng.`,
      };
    }
    return { eligible: false, error: "Đơn hàng chưa đạt điều kiện áp dụng mã giảm giá này." };
  }

  const cappedNote = safeCheckoutDiscount < rawCheckoutDiscount
    ? ` (đã giới hạn trần tối đa ${Math.round(MAX_TOTAL_ORDER_DISCOUNT_RATIO * 100)}% tổng đơn)`
    : "";

  return {
    eligible: true,
    discount_id: d.discount_id,
    code: d.code,
    label: appliedDetails.length ? `${d.name} (${appliedDetails.join(", ")})${cappedNote}` : `${d.name}${cappedNote}`,
    amount: safeCheckoutDiscount,
    voucher: Boolean(voucherRow),
    details: appliedDetails,
    wasCapped: safeCheckoutDiscount < rawCheckoutDiscount,
    breakdown: {
      originalSubtotal,
      existingProductDiscount,
      extraProductDiscount,
      invoiceDiscountAmount,
      voucherDiscountAmount,
      maxAllowedCombinedDiscount,
    },
  };
}

function isIssuedVoucher(discountId) {
  if (!discountId) return false;
  const meta = readPromoMeta();
  const entry = meta[String(discountId)];
  return Boolean(entry && Array.isArray(entry.voucherGrants) && entry.voucherGrants.length > 0);
}

function markIssuedVoucherUsed(discountId, customerId, orderId = null) {
  if (!discountId || !customerId) return false;
  const meta = readPromoMeta();
  const key = String(discountId);
  const entry = meta[key];
  if (!entry || !Array.isArray(entry.voucherGrants) || !entry.voucherGrants.length) return false;
  const cid = String(customerId);
  const grant = entry.voucherGrants.find((g) => String(g.customerId) === cid);
  if (!grant) return true;
  if (!grant.usedAt) {
    grant.usedAt = new Date().toISOString();
  }
  if (orderId != null && !grant.usedOrderId) {
    grant.usedOrderId = Number(orderId);
  }
  meta[key] = entry;
  writePromoMeta(meta);
  return true;
}

function resetIssuedVoucherUsage(discountId, customerId) {
  if (!discountId || !customerId) return false;
  const meta = readPromoMeta();
  const key = String(discountId);
  const entry = meta[key];
  if (!entry || !Array.isArray(entry.voucherGrants) || !entry.voucherGrants.length) return false;
  const cid = String(customerId);
  const grant = entry.voucherGrants.find((g) => String(g.customerId) === cid);
  if (!grant) return false;
  grant.usedAt = null;
  grant.usedOrderId = null;
  meta[key] = entry;
  writePromoMeta(meta);
  return true;
}

module.exports = {
  PROMO_META_FILE,
  MAX_SINGLE_RULE_PERCENT,
  MAX_TOTAL_ORDER_DISCOUNT_RATIO,
  MAX_ITEM_DISCOUNT_RATIO,
  readPromoMeta,
  writePromoMeta,
  parseVnDateTime,
  isPromotionActiveNow,
  calcRuleAmount,
  calcSafeProductUnitDiscount,
  resolveInvoiceTiers,
  selectMatchingInvoiceTier,
  calculatePromotionWaterfall,
  isIssuedVoucher,
  markIssuedVoucherUsed,
  resetIssuedVoucherUsage,
};
