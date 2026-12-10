"use strict";

const discountDal = require("../dal/discountDal");
const { HttpError } = require("../utils/helpers");
// const { calculatePromotionWaterfall, getPromoMeta } = require("../utils/promoEngine");

class DiscountBll {
  async evaluateCode(code, lines = [], subtotal = 0, customerId) {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) throw new HttpError(400, "Vui lòng nhập mã giảm giá.");

    const d = await discountDal.findDiscountByCode(clean);
    if (!d) throw new HttpError(400, "Mã giảm giá không hợp lệ hoặc đã hết hạn.");

    // const [metaEntry, globalUsedOrders, userUsedOrders] = await Promise.all([
    //   getPromoMeta(d.discount_id),
    //   discountDal.countOrdersByDiscount(d.discount_id),
    //   discountDal.countVoucherUsedByCustomer(customerId, d.discount_id),
    // ]);

    const r = calculatePromotionWaterfall({
      d,
      metaEntry,
      lines,
      uid: customerId,
      globalUsedOrders,
      userUsedOrders,
    });
    if (!r.eligible) throw new HttpError(400, r.error);

    return {
      discount_id: r.discount_id,
      code: r.code,
      label: r.label,
      amount: Math.min(r.amount, subtotal),
      voucher: r.voucher,
    };
  }
}

module.exports = new DiscountBll();