"use strict";
// Router API quản trị Jewels - kết nối trực tiếp với Supabase
const fs = require("fs");
const path = require("path");
const express = require("express");

const ORDER_HANDLERS_FILE = path.join(__dirname, "data", "order-handlers.json");
function readOrderHandlers() {
  try {
    if (!fs.existsSync(ORDER_HANDLERS_FILE)) return {};
    return JSON.parse(fs.readFileSync(ORDER_HANDLERS_FILE, "utf8") || "{}");
  } catch {
    return {};
  }
}
function writeOrderHandlers(map) {
  try {
    fs.mkdirSync(path.dirname(ORDER_HANDLERS_FILE), { recursive: true });
    fs.writeFileSync(ORDER_HANDLERS_FILE, JSON.stringify(map, null, 2), "utf8");
  } catch (e) {
    console.warn("Không thể lưu order-handlers.json:", e.message);
  }
}
const { buildQuarterBuckets } = require("./utils/reportBuckets");
const permissions = require("./bll/permissions");
const roleMgmt = require("./bll/role-management.bll");
const adminAuthBll = require("./bll/adminAuthBll");
const adminAuthController = require("./presentation/controllers/adminAuthController");
const adminAccountController = require("./presentation/controllers/adminAccountController");
const adminSupplierController = require("./presentation/controllers/adminSupplierController");
const adminCustomerController = require("./presentation/controllers/adminCustomerController");
const { VAT_RATE } = require("./utils/constants");
const { createRbac } = require("./presentation/middlewares/rbac.middleware");
const {
  MAX_SINGLE_RULE_PERCENT,
  MAX_ITEM_DISCOUNT_RATIO,
  readPromoMeta,
  writePromoMeta,
  parseVnDateTime,
  resetIssuedVoucherUsage,
} = require("./utils/promoEngine");

function createAdminRouter({ db, HttpError, wrap, must, one, splitName, fullName, bcrypt, jwt, JWT_SECRET, broadcastRealtime = () => { }, SERVER_INSTANCE_ID }) {
  const router = express.Router();

  const STATUS_MAP = {
    pending: "Đang chờ duyệt",
    processing: "Đã xác nhận",
    shipped: "Đang giao hàng",
    delivered: "Đã giao thành công",
    cancelled: "Đã hủy",
    returned: "Đã hoàn hàng",
  };

  // Doanh thu: chỉ hóa đơn của đơn đã giao.
  const isRevenueInvoice = (inv, statusOf) =>
    Boolean(inv && inv.order_id && statusOf(inv.order_id) === "delivered");

  // Ẩn bản ghi hóa đơn cũ chưa gắn order_id nếu đã có hóa đơn liên kết đơn khớp hoàn toàn (ngày + tổng tiền + người mua)
  const dedupeLegacyInvoices = (list) => {
    const linkedKeys = new Set(
      (list || [])
        .filter((i) => i && i.order_id)
        .map((i) => `${i.invoice_date || ""}|${Number(i.total_price || 0)}|${String(i.buyer_name || "").trim()}`)
    );
    return (list || []).filter((i) => {
      if (!i || i.order_id) return true;
      const key = `${i.invoice_date || ""}|${Number(i.total_price || 0)}|${String(i.buyer_name || "").trim()}`;
      return !linkedKeys.has(key);
    });
  };

  const rbac = createRbac({ db, HttpError, jwt, JWT_SECRET, permissions });

  // Mọi route bảo vệ phải gắn guardFor(module). Route thiếu guard bị test coverage chặn.
  const guardFor = (moduleKey) => rbac.requireModule(moduleKey);

  // Bộ đệm ngắn hạn (3.5s) + gộp truy vấn đồng thời cho /analytics và /reports giúp đổi Quý/Tháng phản hồi tức thì
  let analyticsRawCache = null;
  let analyticsRawCacheAt = 0;
  let analyticsRawInFlight = null;
  const ANALYTICS_CACHE_TTL_MS = 3500;

  function invalidateAnalyticsRawCache() {
    analyticsRawCache = null;
    analyticsRawCacheAt = 0;
  }

  router.use((req, _res, next) => {
    if (req.method !== "GET") invalidateAnalyticsRawCache();
    next();
  });

  async function getSharedAnalyticsDataset(forceRefresh = false) {
    const nowMs = Date.now();
    if (!forceRefresh && analyticsRawCache && nowMs - analyticsRawCacheAt < ANALYTICS_CACHE_TTL_MS) {
      return analyticsRawCache;
    }
    if (!forceRefresh && analyticsRawInFlight) {
      return analyticsRawInFlight;
    }
    analyticsRawInFlight = Promise.all([
      safeQuery(db.from("invoices").select("invoice_id,order_id,total_price,invoice_date,employee_id,customer_id")),
      safeQuery(db.from("orders").select("order_id,status,total_amount,order_date,customer_id")),
      safeQuery(db.from("goods_receipt").select("gr_id,total_amount,receipt_date,status")),
      safeQuery(db.from("order_items").select("order_item_id,order_id,product_name,quantity,subtotal")),
      safeQuery(db.from("invoice_detail").select("invoice_detail_id,invoice_id,product_name,quantity,subtotal")),
      safeQuery(db.from("users").select("id,first_name,last_name")),
    ]).then(([invRes, ordRes, rcpRes, ordItemRes, invDtlRes, usrRes]) => {
      const payload = {
        invoices: invRes.data || [],
        orders: ordRes.data || [],
        receipts: rcpRes.data || [],
        orderItems: ordItemRes.data || [],
        invoiceDetails: invDtlRes.data || [],
        users: usrRes.data || [],
      };
      analyticsRawCache = payload;
      analyticsRawCacheAt = Date.now();
      return payload;
    }).finally(() => {
      analyticsRawInFlight = null;
    });
    return analyticsRawInFlight;
  }

  // ---------- Đăng nhập Admin ----------
  router.post("/auth/login", wrap(async (req, res) => {
    const { token, user, roles } = await adminAuthBll.login(req.body);
    res.json({
      token,
      serverInstance: SERVER_INSTANCE_ID,
      user,
      roles,
      permissions: permissions.getPermissions(roles),
      scopes: permissions.getScopes(roles),
    });
  }));

  router.use(rbac.requireAuth);

  router.get("/auth/me", adminAuthController.me(SERVER_INSTANCE_ID));

  // ---------- 10. THỐNG KÊ & TỔNG QUAN ----------
  router.get("/overview", guardFor("overview"), wrap(async (_req, res) => {
    const [
      { count: usersCount },
      { count: employeesCount },
      { count: customersCount },
      { count: productsCount },
      { count: ordersCount },
      { count: invoicesCount },
      { count: receiptsCount },
      { count: suppliersCount },
      { count: discountsCount },
      { data: recentOrders },
      { data: recentInvoices },
      { data: recentReceipts },
      { data: allVariants },
      { data: invoicesSum },
      { data: allOrdersList },
    ] = await Promise.all([
      db.from("users").select("*", { count: "exact", head: true }),
      db.from("employees").select("*", { count: "exact", head: true }),
      db.from("customers").select("*", { count: "exact", head: true }),
      db.from("products").select("*", { count: "exact", head: true }),
      db.from("orders").select("*", { count: "exact", head: true }),
      db.from("invoices").select("*", { count: "exact", head: true }),
      db.from("goods_receipt").select("*", { count: "exact", head: true }),
      db.from("suppliers").select("*", { count: "exact", head: true }),
      db.from("discounts").select("*", { count: "exact", head: true }),
      db.from("orders").select("order_id,cus_name,total_amount,status,order_date").order("order_date", { ascending: false }).limit(50),
      db.from("invoices").select("invoice_id,order_id,buyer_name,total_price,invoice_date").order("invoice_date", { ascending: false }).limit(60),
      db.from("goods_receipt").select("gr_id,total_amount,receipt_date,suppliers(name)").order("receipt_date", { ascending: false }).limit(50),
      db.from("product_variants").select("stock_quantity"),
      db.from("invoices").select("total_price,order_id,invoice_date,buyer_name"),
      db.from("orders").select("order_id,status"),
    ]);

    const totalStock = (allVariants || []).reduce((acc, v) => acc + (Number(v.stock_quantity) || 0), 0);
    const orderStatusMap = new Map((allOrdersList || []).map((o) => [o.order_id, o.status]));
    // Tổng doanh thu thực tế: loại trừ các hóa đơn thuộc đơn hàng đã bị HỦY hoặc ĐÃ HOÀN HÀNG
    const validInvoicesForRevenue = (invoicesSum || []).filter((inv) =>
      isRevenueInvoice(inv, (id) => orderStatusMap.get(id))
    );
    const totalRevenue = validInvoicesForRevenue.reduce((acc, inv) => acc + (Number(inv.total_price) || 0), 0);
    const dedupedInvoicesCount = dedupeLegacyInvoices(invoicesSum || []).length;
    const dedupedRecentInvoices = dedupeLegacyInvoices(recentInvoices || []).slice(0, 50);

    res.json({
      kpis: {
        totalRevenue,
        ordersCount: ordersCount || 0,
        customersCount: customersCount || 0,
        productsCount: productsCount || 0,
        totalStock,
        usersCount: usersCount || 0,
        employeesCount: employeesCount || 0,
        invoicesCount: dedupedInvoicesCount || invoicesCount || 0,
        receiptsCount: receiptsCount || 0,
        suppliersCount: suppliersCount || 0,
        discountsCount: discountsCount || 0,
      },
      recentOrders: (recentOrders || []).map((o) => ({
        id: o.order_id,
        code: `#${o.order_id}`,
        customer: o.cus_name || "Khách vãng lai",
        total: Number(o.total_amount || 0),
        rawStatus: o.status,
        status: STATUS_MAP[o.status] || o.status,
        date: o.order_date,
      })).sort((a, b) => {
        const getPrio = (s) => {
          const str = String(s || "").toLowerCase();
          if (str.includes("chờ") || str === "pending") return 1;
          if (str.includes("xác nhận") || str === "processing") return 2;
          if (str.includes("giao") || str === "shipped") return 3;
          if (str.includes("thành công") || str === "delivered") return 4;
          return 5;
        };
        const diff = getPrio(a.rawStatus || a.status) - getPrio(b.rawStatus || b.status);
        if (diff !== 0) return diff;
        return new Date(b.date) - new Date(a.date);
      }),
      recentInvoices: dedupedRecentInvoices.map((i) => ({
        id: i.invoice_id,
        code: `HD-${String(i.invoice_id).padStart(5, "0")}`,
        customer: i.buyer_name || "Khách lẻ",
        total: Number(i.total_price || 0),
        date: i.invoice_date,
      })),
      recentReceipts: (recentReceipts || []).map((r) => ({
        id: r.gr_id,
        code: `PN-${String(r.gr_id).padStart(4, "0")}`,
        supplier: r.suppliers?.name || "Nhà cung cấp",
        total: Number(r.total_amount || 0),
        date: r.receipt_date,
      })),
    });
  }));

  router.get("/analytics", guardFor("analytics"), wrap(async (req, res) => {
    const { period = "month", startDate, endDate, month, quarter, year, refresh } = req.query || {};

    const {
      invoices,
      orders,
      receipts,
      orderItems,
      invoiceDetails,
    } = await getSharedAnalyticsDataset(Boolean(refresh));

    // Chuyển đổi timestamp ISO sang ngày/tháng theo múi giờ Việt Nam (UTC+7)
    const toVnDateKey = (dStr) => {
      if (!dStr) return "";
      const d = new Date(dStr);
      if (isNaN(d.getTime())) return "";
      const vnTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
      const y = vnTime.getUTCFullYear();
      const m = String(vnTime.getUTCMonth() + 1).padStart(2, "0");
      const day = String(vnTime.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };

    const toVnMonthKey = (dStr) => {
      if (!dStr) return "";
      const d = new Date(dStr);
      if (isNaN(d.getTime())) return "";
      const vnTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
      const y = vnTime.getUTCFullYear();
      const m = String(vnTime.getUTCMonth() + 1).padStart(2, "0");
      return `${y}-${m}`;
    };

    const now = new Date();
    const vnNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const currYear = vnNow.getUTCFullYear();
    const currMonthStr = `${currYear}-${String(vnNow.getUTCMonth() + 1).padStart(2, "0")}`;

    let isInRange = () => true;
    let filterDescription = "";

    if (period === "day") {
      let sKey = startDate || "2026-11-01";
      let eKey = endDate || `${currYear}-${String(vnNow.getUTCMonth() + 1).padStart(2, "0")}-${String(vnNow.getUTCDate()).padStart(2, "0")}`;
      if (sKey > eKey) { const tmp = sKey; sKey = eKey; eKey = tmp; }
      isInRange = (dStr) => {
        const k = toVnDateKey(dStr);
        return Boolean(k && k >= sKey && k <= eKey);
      };
      filterDescription = `Từ ngày ${sKey} đến ngày ${eKey}`;
    } else if (period === "year") {
      const targetYear = Number(year) || currYear;
      const yStr = String(targetYear);
      isInRange = (dStr) => {
        const k = toVnDateKey(dStr);
        return Boolean(k && k.startsWith(yStr));
      };
      filterDescription = `Năm ${targetYear}`;
    } else if (period === "quarter") {
      const targetYear = Number(year) || currYear;
      const qNum = Math.round(Number(quarter));
      const allQuarters = !Number.isFinite(qNum) || qNum < 1 || qNum > 4;
      if (allQuarters) {
        // Quý = "all" -> cả 4 quý của năm
        isInRange = (dStr) => {
          const k = toVnDateKey(dStr);
          return Boolean(k && k.startsWith(String(targetYear)));
        };
        filterDescription = `Các quý năm ${targetYear}`;
      } else {
        const targetQuarter = Math.min(qNum, 4);
        const qStartMonth = (targetQuarter - 1) * 3 + 1;
        const qEndMonth = qStartMonth + 2;
        isInRange = (dStr) => {
          const mk = toVnMonthKey(dStr);
          if (!mk) return false;
          const [yNum, mNum] = mk.split("-").map(Number);
          return yNum === targetYear && mNum >= qStartMonth && mNum <= qEndMonth;
        };
        filterDescription = `Quý ${targetQuarter}/${targetYear} (Tháng ${qStartMonth}–${qEndMonth})`;
      }
    } else {
      // period === "month"
      const targetMonth = (month && month.includes("-")) ? month : currMonthStr;
      isInRange = (dStr) => {
        const mk = toVnMonthKey(dStr);
        return Boolean(mk && mk === targetMonth);
      };
      filterDescription = `Tháng ${targetMonth}`;
    }

    // Map order_id -> order để kiểm tra trạng thái đơn
    const orderMap = {};
    (orders || []).forEach((o) => {
      orderMap[o.order_id] = o;
    });

    // Hóa đơn hợp lệ (bỏ qua nếu đơn hàng liên kết đã bị hủy)
    const isValidInvoice = (inv) => isRevenueInvoice(inv, (id) => orderMap[id]?.status);

    const validInvoices = (invoices || []).filter(isValidInvoice);
    const filteredInvoices = validInvoices.filter((i) => isInRange(i.invoice_date));
    const filteredOrders = (orders || []).filter((o) => isInRange(o.order_date));
    const receivedReceipts = (receipts || []).filter((r) => r.status === "received");
    const filteredReceipts = receivedReceipts.filter((r) => isInRange(r.receipt_date));

    // Thống kê tổng quan trong kỳ lọc
    const totalRevenue = filteredInvoices.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);
    const totalCost = filteredReceipts.reduce((acc, r) => acc + (Number(r.total_amount) || 0), 0);
    const estimatedProfit = totalRevenue - totalCost;
    const profitMargin = totalRevenue > 0 ? Math.round((estimatedProfit / totalRevenue) * 100) : 0;
    const completedOrders = filteredOrders.filter((o) => o.status === "delivered").length;
    const cancelledOrders = filteredOrders.filter((o) => o.status === "cancelled").length;
    const totalOrders = filteredOrders.length;
    const successRate = totalOrders > 0 ? Math.round((completedOrders / totalOrders) * 100) : 0;

    // Tỉ lệ trạng thái đơn hàng (cho biểu đồ tròn)
    const targetOrders = filteredOrders.length > 0 ? filteredOrders : (orders || []);
    const statusCounts = {
      delivered: 0,
      processing: 0,
      shipped: 0,
      pending: 0,
      cancelled: 0,
      returned: 0,
    };
    targetOrders.forEach((o) => {
      const s = o.status || "pending";
      if (statusCounts[s] !== undefined) statusCounts[s]++;
      else statusCounts[s] = 1;
    });

    // Tạo bảng chi tiết số liệu breakdown và dữ liệu cho biểu đồ cột
    const breakdown = [];
    const revenueByPeriod = {};

    if (period === "year") {
      const targetYear = Number(year) || currYear;
      for (let m = 1; m <= 12; m++) {
        const mKey = `${targetYear}-${String(m).padStart(2, "0")}`;
        const label = `Tháng ${String(m).padStart(2, "0")}`;

        const mInvs = validInvoices.filter((i) => toVnMonthKey(i.invoice_date) === mKey);
        const mOrders = (orders || []).filter((o) => toVnMonthKey(o.order_date) === mKey);
        const mRcps = receivedReceipts.filter((r) => toVnMonthKey(r.receipt_date) === mKey);

        const rev = mInvs.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);
        const cost = mRcps.reduce((acc, r) => acc + (Number(r.total_amount) || 0), 0);
        const delivered = mOrders.filter((o) => o.status === "delivered").length;

        revenueByPeriod[label] = rev;
        breakdown.push({
          periodLabel: `${label}/${targetYear}`,
          shortLabel: `T${m}`,
          monthNumber: m,
          orderCount: mOrders.length,
          deliveredCount: delivered,
          revenue: rev,
          cost: cost,
          profit: Math.max(0, rev - cost),
          successRate: mOrders.length > 0 ? Math.round((delivered / mOrders.length) * 100) : 0,
        });
      }
    } else if (period === "quarter") {
      const targetYear = Number(year) || currYear;
      const qNum = Math.round(Number(quarter));
      const allQuarters = !Number.isFinite(qNum) || qNum < 1 || qNum > 4;

      if (allQuarters) {
        // Quý = "all" -> 4 dòng quý của năm
        for (let q = 1; q <= 4; q++) {
          const start = (q - 1) * 3 + 1;
          const mKeys = [start, start + 1, start + 2].map((m) => `${targetYear}-${String(m).padStart(2, "0")}`);
          const label = `Quý ${q}`;

          const mInvs = validInvoices.filter((i) => mKeys.includes(toVnMonthKey(i.invoice_date)));
          const mOrders = (orders || []).filter((o) => mKeys.includes(toVnMonthKey(o.order_date)));
          const mRcps = receivedReceipts.filter((r) => mKeys.includes(toVnMonthKey(r.receipt_date)));

          const rev = mInvs.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);
          const cost = mRcps.reduce((acc, r) => acc + (Number(r.total_amount) || 0), 0);
          const delivered = mOrders.filter((o) => o.status === "delivered").length;

          revenueByPeriod[label] = rev;
          breakdown.push({
            periodLabel: `${label}/${targetYear}`,
            shortLabel: `Q${q}`,
            quarterNumber: q,
            orderCount: mOrders.length,
            deliveredCount: delivered,
            revenue: rev,
            cost: cost,
            profit: Math.max(0, rev - cost),
            successRate: mOrders.length > 0 ? Math.round((delivered / mOrders.length) * 100) : 0,
          });
        }
      } else {
        const targetQuarter = Math.min(qNum, 4);
        const qStartMonth = (targetQuarter - 1) * 3 + 1;
        for (let m = qStartMonth; m < qStartMonth + 3; m++) {
          const mKey = `${targetYear}-${String(m).padStart(2, "0")}`;
          const label = `Tháng ${String(m).padStart(2, "0")}`;

          const mInvs = validInvoices.filter((i) => toVnMonthKey(i.invoice_date) === mKey);
          const mOrders = (orders || []).filter((o) => toVnMonthKey(o.order_date) === mKey);
          const mRcps = receivedReceipts.filter((r) => toVnMonthKey(r.receipt_date) === mKey);

          const rev = mInvs.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);
          const cost = mRcps.reduce((acc, r) => acc + (Number(r.total_amount) || 0), 0);
          const delivered = mOrders.filter((o) => o.status === "delivered").length;

          revenueByPeriod[label] = rev;
          breakdown.push({
            periodLabel: `${label}/${targetYear}`,
            shortLabel: `Tháng ${m}`,
            monthNumber: m,
            orderCount: mOrders.length,
            deliveredCount: delivered,
            revenue: rev,
            cost: cost,
            profit: Math.max(0, rev - cost),
            successRate: mOrders.length > 0 ? Math.round((delivered / mOrders.length) * 100) : 0,
          });
        }
      }
    } else if (period === "month") {
      const targetMonth = (month && month.includes("-")) ? month : currMonthStr;
      const [y, m] = targetMonth.split("-").map(Number);
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

      for (let d = 1; d <= daysInMonth; d++) {
        const dKey = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        const dayStr = `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
        const label = `Ngày ${dayStr}`;

        const dInvs = validInvoices.filter((i) => toVnDateKey(i.invoice_date) === dKey);
        const dOrders = (orders || []).filter((o) => toVnDateKey(o.order_date) === dKey);
        const dRcps = receivedReceipts.filter((r) => toVnDateKey(r.receipt_date) === dKey);

        const rev = dInvs.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);
        const cost = dRcps.reduce((acc, r) => acc + (Number(r.total_amount) || 0), 0);
        const delivered = dOrders.filter((o) => o.status === "delivered").length;

        revenueByPeriod[dayStr] = rev;
        breakdown.push({
          periodLabel: `${label}/${y}`,
          shortLabel: dayStr,
          dayNumber: d,
          orderCount: dOrders.length,
          deliveredCount: delivered,
          revenue: rev,
          cost: cost,
          profit: rev - cost,
          successRate: dOrders.length > 0 ? Math.round((delivered / dOrders.length) * 100) : 0,
        });
      }
    } else {
      // period === "day"
      let sKey = startDate || "2026-11-01";
      let eKey = endDate || `${currYear}-${String(vnNow.getUTCMonth() + 1).padStart(2, "0")}-${String(vnNow.getUTCDate()).padStart(2, "0")}`;
      if (sKey > eKey) { const tmp = sKey; sKey = eKey; eKey = tmp; }

      const startD = new Date(`${sKey}T00:00:00Z`);
      const endD = new Date(`${eKey}T00:00:00Z`);
      const oneDayMs = 24 * 60 * 60 * 1000;

      for (let time = startD.getTime(); time <= endD.getTime(); time += oneDayMs) {
        const curr = new Date(time);
        const y = curr.getUTCFullYear();
        const m = String(curr.getUTCMonth() + 1).padStart(2, "0");
        const d = String(curr.getUTCDate()).padStart(2, "0");
        const dKey = `${y}-${m}-${d}`;
        const dayStr = `${d}/${m}`;
        const label = `Ngày ${dayStr}`;

        const dInvs = validInvoices.filter((i) => toVnDateKey(i.invoice_date) === dKey);
        const dOrders = (orders || []).filter((o) => toVnDateKey(o.order_date) === dKey);
        const dRcps = receivedReceipts.filter((r) => toVnDateKey(r.receipt_date) === dKey);

        const rev = dInvs.reduce((acc, i) => acc + (Number(i.total_price) || 0), 0);
        const cost = dRcps.reduce((acc, r) => acc + (Number(r.total_amount) || 0), 0);
        const delivered = dOrders.filter((o) => o.status === "delivered").length;

        revenueByPeriod[dayStr] = rev;
        breakdown.push({
          periodLabel: `${label}/${y}`,
          shortLabel: dayStr,
          dayNumber: Number(d),
          orderCount: dOrders.length,
          deliveredCount: delivered,
          revenue: rev,
          cost: cost,
          profit: rev - cost,
          successRate: dOrders.length > 0 ? Math.round((delivered / dOrders.length) * 100) : 0,
        });
      }
    }

    // Top sản phẩm bán chạy (lọc từ các đơn không hủy trong kỳ)
    const activeFilteredOrderIds = new Set(filteredOrders.filter((o) => o.status === "delivered").map((o) => o.order_id));
    const filteredInvoiceIds = new Set(filteredInvoices.map((i) => i.invoice_id));

    const productStats = {};
    const addProductStat = (name, qty, rev) => {
      const cleanName = String(name || "Trang sức cao cấp").trim();
      if (!productStats[cleanName]) {
        productStats[cleanName] = { name: cleanName, quantity: 0, revenue: 0 };
      }
      productStats[cleanName].quantity += Number(qty || 0);
      productStats[cleanName].revenue += Number(rev || 0);
    };

    (orderItems || []).forEach((it) => {
      if (activeFilteredOrderIds.has(it.order_id)) {
        addProductStat(it.product_name, it.quantity, it.subtotal);
      }
    });

    (invoiceDetails || []).forEach((idtl) => {
      if (filteredInvoiceIds.has(idtl.invoice_id)) {
        const inv = filteredInvoices.find((i) => i.invoice_id === idtl.invoice_id);
        if (inv && !inv.order_id) {
          addProductStat(idtl.product_name, idtl.quantity, idtl.subtotal);
        }
      }
    });

    let topProducts = Object.values(productStats).sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 5);
    let topProductsType = "in_period";

    if (topProducts.length === 0) {
      const allTimeStats = {};
      const activeOrderIds = new Set((orders || []).filter((o) => o.status === "delivered").map((o) => o.order_id));
      (orderItems || []).forEach((it) => {
        if (activeOrderIds.has(it.order_id)) {
          const name = String(it.product_name || "Trang sức cao cấp").trim();
          if (!allTimeStats[name]) allTimeStats[name] = { name, quantity: 0, revenue: 0 };
          allTimeStats[name].quantity += Number(it.quantity || 0);
          allTimeStats[name].revenue += Number(it.subtotal || 0);
        }
      });
      topProducts = Object.values(allTimeStats).sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue).slice(0, 5);
      topProductsType = "all_time";
    }

    res.json({
      period,
      filterDescription,
      revenueByPeriod,
      breakdown,
      statusCounts,
      topProducts,
      topProductsType,
      summary: {
        totalRevenue,
        totalCost,
        estimatedProfit,
        profitMargin,
        completedOrders,
        cancelledOrders,
        totalOrders,
        successRate,
      },
    });
  }));

  // ---------- BÁO CÁO THỐNG KÊ (sản phẩm/quý, thu-chi-lợi nhuận/quý, nhân viên/năm, khách hàng/quý) ----------
  router.get("/reports", guardFor("analytics"), wrap(async (req, res) => {
    const { year, refresh } = req.query || {};

    const {
      invoices,
      orders,
      receipts,
      invoiceDetails,
      users,
    } = await getSharedAnalyticsDataset(Boolean(refresh));

    // Chuyển đổi timestamp sang ngày theo múi giờ Việt Nam (UTC+7) - dùng lại kỹ thuật của /analytics
    const toVnDateKey = (dStr) => {
      if (!dStr) return "";
      const d = new Date(dStr);
      if (isNaN(d.getTime())) return "";
      const vnTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
      const y = vnTime.getUTCFullYear();
      const m = String(vnTime.getUTCMonth() + 1).padStart(2, "0");
      const day = String(vnTime.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };

    const now = new Date();
    const vnNow = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const currentYear = vnNow.getUTCFullYear();
    let targetYear = Number(year) || currentYear;
    if (!Number.isFinite(targetYear)) targetYear = currentYear;
    targetYear = Math.min(Math.max(2000, Math.round(targetYear)), currentYear);

    const quarterOf = (dStr) => {
      const k = toVnDateKey(dStr);
      if (!k) return 0;
      const m = Number(k.slice(5, 7));
      return Math.floor((m - 1) / 3) + 1;
    };
    const yearOf = (dStr) => {
      const k = toVnDateKey(dStr);
      return k ? Number(k.slice(0, 4)) : 0;
    };

    // Hóa đơn hợp lệ: loại bỏ hóa đơn thuộc đơn đã hủy / đã hoàn hàng (như /analytics)
    const orderStatusMap = {};
    (orders || []).forEach((o) => { orderStatusMap[o.order_id] = o.status; });
    const isValidInvoice = (inv) => isRevenueInvoice(inv, (id) => orderStatusMap[id]);
    const validInvoices = (invoices || []).filter(isValidInvoice);
    const validById = new Map(validInvoices.map((i) => [i.invoice_id, i]));

    const userNameMap = {};
    (users || []).forEach((u) => { userNameMap[u.id] = fullName(u); });
    const empName = (id) => (id && userNameMap[id]) ? userNameMap[id] : (id ? `Nhân viên #${id}` : "Admin");
    // Khách hàng: Ưu tiên customer_id của hóa đơn / đơn hàng liên kết -> tên trong bảng users; nếu không có thì dùng buyer_name
    const orderCustMap = {};
    (orders || []).forEach((o) => { orderCustMap[o.order_id] = o.customer_id; });
    const custIdOf = (inv) => inv.customer_id || orderCustMap[inv.order_id] || null;
    const custName = (id, buyerName) => {
      if (id) return userNameMap[id] || `Khách hàng #${id}`;
      const name = String(buyerName || "").trim();
      return name || "Khách lẻ";
    };

    // Phiếu nhập kho hợp lệ: chỉ tính các phiếu có trạng thái status = "received" (Đã nhập kho), đồng bộ với /analytics
    const receivedReceipts = (receipts || []).filter((r) => r.status === "received");

    // Tổng thu / tổng chi / lợi nhuận theo quý của năm được chọn
    const revenueQ = [0, 0, 0, 0];
    const costQ = [0, 0, 0, 0];
    validInvoices.forEach((i) => {
      if (yearOf(i.invoice_date) !== targetYear) return;
      const q = quarterOf(i.invoice_date);
      if (q) revenueQ[q - 1] += Number(i.total_price) || 0;
    });
    receivedReceipts.forEach((r) => {
      if (yearOf(r.receipt_date) !== targetYear) return;
      const q = quarterOf(r.receipt_date);
      if (q) costQ[q - 1] += Number(r.total_amount) || 0;
    });
    const profitQ = revenueQ.map((r, idx) => r - costQ[idx]);

    // Tổng hóa đơn theo sản phẩm × quý (từ chi tiết hóa đơn của hóa đơn hợp lệ)
    const buildProductQuarterRows = (yr) => {
      const map = {};
      (invoiceDetails || []).forEach((d) => {
        const inv = validById.get(d.invoice_id);
        if (!inv || yearOf(inv.invoice_date) !== yr) return;
        const q = quarterOf(inv.invoice_date);
        if (!q) return;
        const name = String(d.product_name || "Khác").trim() || "Khác";
        const row = map[name] || (map[name] = { name, q1: 0, q2: 0, q3: 0, q4: 0, total: 0 });
        row[`q${q}`] += Number(d.subtotal) || 0;
        row.total += Number(d.subtotal) || 0;
      });
      return Object.values(map).sort((a, b) => b.total - a.total);
    };
    const productQuarters = {
      year: targetYear,
      rows: buildProductQuarterRows(targetYear),
    };

    // ---------- Bộ lọc riêng cho 2 bảng chính (thu-chi-lợi nhuận & sản phẩm × quý) ----------
    // Mỗi chế độ lọc quyết định "trục thời gian" của bảng + biểu đồ:
    //  - Theo tháng: chọn tháng -> 1 cột tháng đó; chọn "Tất cả" -> 12 cột tháng của năm được chọn
    //  - Theo quý:   quý "Tất cả" -> 4 cột quý của năm; chọn quý -> 3 cột tháng của quý ("Tất cả") hoặc 1 tháng
    //  - Theo năm:   các cột năm từ năm được chọn đến năm hiện tại (chọn năm hiện tại = 1 cột)
    const sumBuckets = buildQuarterBuckets(String(req.query.sumMode || "").toLowerCase(), {
      month: req.query.sumMonth, quarter: req.query.sumQuarter, year: req.query.sumYear,
    }, currentYear);
    const prodBuckets = buildQuarterBuckets(String(req.query.prodMode || "").toLowerCase(), {
      month: req.query.prodMonth, quarter: req.query.prodQuarter, year: req.query.prodYear,
    }, currentYear);

    // Biểu đồ sản phẩm: "Theo quý" luôn có dữ liệu top 5 của từng quý trong năm của bộ lọc,
    // kể cả khi bảng chỉ đang xem 1 quý hoặc 1 tháng.
    let prodChartQuarters = null;
    if (prodBuckets.mode === "quarter") {
      let chartYear = Number(req.query.prodYear) || currentYear;
      if (!Number.isFinite(chartYear)) chartYear = currentYear;
      chartYear = Math.min(Math.max(2000, Math.round(chartYear)), currentYear);
      prodChartQuarters = { year: chartYear, rows: buildProductQuarterRows(chartYear) };
    }

    const aggBuckets = (win) => {
      const revenue = win.buckets.map(() => 0);
      const cost = win.buckets.map(() => 0);
      validInvoices.forEach((i) => {
        const bi = win.idxOf(toVnDateKey(i.invoice_date));
        if (bi >= 0) revenue[bi] += Number(i.total_price) || 0;
      });
      receivedReceipts.forEach((r) => {
        const bi = win.idxOf(toVnDateKey(r.receipt_date));
        if (bi >= 0) cost[bi] += Number(r.total_amount) || 0;
      });
      return {
        mode: win.mode,
        unit: win.unit,
        label: win.label,
        buckets: win.buckets,
        revenue,
        cost,
        profit: revenue.map((r, idx) => r - cost[idx]),
      };
    };
    const filteredSummary = aggBuckets(sumBuckets);

    const prodMapW = {};
    (invoiceDetails || []).forEach((d) => {
      const inv = validById.get(d.invoice_id);
      if (!inv) return;
      const bi = prodBuckets.idxOf(toVnDateKey(inv.invoice_date));
      if (bi < 0) return;
      const name = String(d.product_name || "Khác").trim() || "Khác";
      const row = prodMapW[name] || (prodMapW[name] = { name, values: prodBuckets.buckets.map(() => 0), total: 0 });
      row.values[bi] += Number(d.subtotal) || 0;
      row.total += Number(d.subtotal) || 0;
    });
    const filteredProducts = {
      mode: prodBuckets.mode,
      unit: prodBuckets.unit,
      label: prodBuckets.label,
      buckets: prodBuckets.buckets,
      rows: Object.values(prodMapW).sort((a, b) => b.total - a.total),
    };

    // ---------- Bộ lọc chung cho 2 bảng còn lại (nhân viên × kỳ, khách hàng × kỳ) ----------
    const sharedBuckets = buildQuarterBuckets(String(req.query.sharedMode || "").toLowerCase(), {
      month: req.query.sharedMonth, quarter: req.query.sharedQuarter, year: req.query.sharedYear,
    }, currentYear);
    const aggInvoicesByBuckets = (keyOf, nameOf, include = () => true) => {
      const map = {};
      validInvoices.forEach((i) => {
        const bi = sharedBuckets.idxOf(toVnDateKey(i.invoice_date));
        if (bi < 0 || !include(i)) return;
        const key = keyOf(i);
        const row = map[key] || (map[key] = { name: nameOf(i), values: sharedBuckets.buckets.map(() => 0), total: 0 });
        const val = Number(i.total_price) || 0;
        row.values[bi] += val;
        row.total += val;
      });
      return Object.values(map).sort((a, b) => b.total - a.total);
    };
    const filteredEmployeeYears = {
      mode: sharedBuckets.mode,
      unit: sharedBuckets.unit,
      label: sharedBuckets.label,
      buckets: sharedBuckets.buckets,
      rows: aggInvoicesByBuckets(
        (i) => (i.employee_id ? `u${i.employee_id}` : "null"),
        (i) => empName(i.employee_id)
      ),
    };
    const filteredCustomerQuarters = {
      mode: sharedBuckets.mode,
      unit: sharedBuckets.unit,
      label: sharedBuckets.label,
      buckets: sharedBuckets.buckets,
      rows: aggInvoicesByBuckets(
        (i) => {
          const custId = custIdOf(i);
          return custId ? `c${custId}` : `n${String(i.buyer_name || "").trim().toLowerCase()}`;
        },
        (i) => custName(custIdOf(i), i.buyer_name),
        // Bỏ qua khách vãng lai (không có customer_id và không có tên) khỏi báo cáo
        (i) => Boolean(custIdOf(i)) || Boolean(String(i.buyer_name || "").trim())
      ),
    };

    // Danh sách năm (từ dữ liệu hóa đơn, ≤ năm hiện tại)
    const yearSet = new Set([currentYear]);
    (invoices || []).forEach((i) => {
      const y = yearOf(i.invoice_date);
      if (y && y <= currentYear) yearSet.add(y);
    });
    const years = [...yearSet].sort((a, b) => b - a);

    // Tổng hóa đơn theo nhân viên × năm
    const empMap = {};
    validInvoices.forEach((i) => {
      const y = yearOf(i.invoice_date);
      if (!y || y > currentYear) return;
      const key = i.employee_id ? `u${i.employee_id}` : "null";
      const row = empMap[key] || (empMap[key] = { name: empName(i.employee_id), values: {} });
      row.values[y] = (row.values[y] || 0) + (Number(i.total_price) || 0);
    });
    const empTotal = (row) => Object.values(row.values).reduce((a, v) => a + v, 0);
    const employeeYears = {
      years,
      rows: Object.values(empMap).sort((a, b) => empTotal(b) - empTotal(a)),
    };

    // Tổng hóa đơn theo khách hàng × quý (năm được chọn)
    const custMap = {};
    validInvoices.forEach((i) => {
      if (yearOf(i.invoice_date) !== targetYear) return;
      const q = quarterOf(i.invoice_date);
      if (!q) return;
      const custId = custIdOf(i);
      // Bỏ qua khách vãng lai (không có customer_id và không có tên) khỏi báo cáo
      if (!custId && !String(i.buyer_name || "").trim()) return;
      const key = custId ? `c${custId}` : `n${String(i.buyer_name || "").trim().toLowerCase()}`;
      const row = custMap[key] || (custMap[key] = { name: custName(custId, i.buyer_name), q1: 0, q2: 0, q3: 0, q4: 0, total: 0 });
      row[`q${q}`] += Number(i.total_price) || 0;
      row.total += Number(i.total_price) || 0;
    });
    const customerQuarters = {
      year: targetYear,
      rows: Object.values(custMap).sort((a, b) => b.total - a.total),
    };

    res.json({
      currentYear,
      years,
      productQuarters,
      prodChartQuarters,
      quarterlySummary: { year: targetYear, revenue: revenueQ, cost: costQ, profit: profitQ },
      employeeYears,
      customerQuarters,
      filteredSummary,
      filteredProducts,
      filteredEmployeeYears,
      filteredCustomerQuarters,
    });
  }));

  // ---------- 1. QUẢN LÝ TÀI KHOẢN VÀ VAI TRÒ ----------
  router.get("/accounts", guardFor("accounts"), adminAccountController.list);
  router.post("/accounts", guardFor("accounts"), adminAccountController.create);
  router.put("/accounts/:id", guardFor("accounts"), adminAccountController.update);
  router.put("/accounts/:id/toggle", guardFor("accounts"), adminAccountController.toggleActive);

  // ---------- 2. QUẢN LÝ NHÂN VIÊN ----------
  router.get("/staff", guardFor("staff"), wrap(async (req, res) => {
    const scopes = permissions.getScopes(req.adminUser.roles || []);
    let query = db.from("employees")
      .select("user_id,address,created_at,users(id,email,first_name,last_name,phone,roles,is_active)");
    if (scopes.staffSelfOnly) query = query.eq("user_id", req.adminUser.id);
    const { data, error } = await query;
    if (error) throw new HttpError(500, error.message);

    // Chỉ hiển thị các nhân viên có thông tin hợp lệ thực sự còn tồn tại trong database
    const staffList = (data || [])
      .filter((e) => e.users && e.users.id && e.users.email && String(e.users.email).trim() !== "")
      .map((e) => ({
        id: e.users.id,
        name: fullName(e.users) || e.users.email,
        email: e.users.email,
        phone: e.users.phone || "",
        position: e.users.roles?.includes("ADMIN") ? "Quản trị viên" : e.users.roles?.includes("WAREHOUSE_STAFF") ? "Nhân viên kho" : "Nhân viên bán hàng",
        address: e.address || "Văn phòng Jewels",
        status: e.users.is_active ? "Làm việc" : "Nghỉ việc",
        isActive: Boolean(e.users.is_active),
        createdAt: e.created_at || e.users.created_at,
      }));

    staffList.sort((a, b) => {
      const isActA = Boolean(a.isActive);
      const isActB = Boolean(b.isActive);
      if (isActA !== isActB) return isActA ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    res.json(staffList);
  }));

  const roleFromPosition = (position) => {
    const p = String(position || "").toLowerCase();
    if (p.includes("quản trị")) return "ADMIN";
    if (p.includes("kho")) return "WAREHOUSE_STAFF";
    return "SALES_STAFF";
  };

  router.post("/staff", guardFor("staff"), wrap(async (req, res) => {
    const scopes = permissions.getScopes(req.adminUser.roles || []);
    if (scopes.staffSelfOnly) {
      throw new HttpError(403, "Bạn không được thêm nhân viên.", "FORBIDDEN_SCOPE");
    }
    const { name, email, password, phone, position, address, status = "Làm việc" } = req.body || {};
    const mail = String(email || "").trim().toLowerCase();
    if (!mail) throw new HttpError(400, "Vui lòng nhập email nhân viên.");
    const existing = one(must(await db.from("users").select("id").eq("email", mail).limit(1)));
    if (existing) throw new HttpError(400, "Email nhân viên đã tồn tại.");

    const roles = [roleFromPosition(position)];
    const hash = await bcrypt.hash(password || "Admin@123", 10);
    const user = one(must(await db.from("users").insert({
      email: mail,
      password_hash: hash,
      roles,
      phone: String(phone || "").trim(),
      is_active: status === "Làm việc",
      ...splitName(name),
    }).select("id")));

    const emp = one(must(await db.from("employees").select("user_id").eq("user_id", user.id).limit(1)));
    if (!emp) {
      await db.from("employees").insert({
        user_id: user.id,
        address: String(address || "Trụ sở Jewels").trim(),
      });
    }

    res.status(201).json({ id: user.id, ok: true });
  }));

  router.put("/staff/:id", guardFor("staff"), wrap(async (req, res) => {
    const { id } = req.params;
    const { name, phone, position, address, status } = req.body || {};
    const scopes = permissions.getScopes(req.adminUser.roles || []);
    roleMgmt.assertStaffSelf({
      scopes,
      actorId: req.adminUser.id,
      targetId: id,
      body: req.body,
    });

    const target = one(must(await db.from("users").select("id,email,roles,is_active").eq("id", id).limit(1)));
    if (!target) throw new HttpError(404, "Không tìm thấy nhân viên.");

    const activeAdmins = must(await db.from("users").select("id").contains("roles", ["ADMIN"]).eq("is_active", true));
    const adminCount = (activeAdmins || []).length;

    let roleChanged = false;
    if (position) {
      const newRole = roleFromPosition(position);
      if (newRole !== roleMgmt.primaryRole(target.roles || [])) {
        roleMgmt.assertRoleChange({
          actorId: req.adminUser.id,
          actorRoles: req.adminUser.roles || [],
          target,
          newRole,
          activeAdminCount: adminCount,
        });
        must(await db.rpc("app_set_user_roles", { p_user_id: id, p_roles: [newRole] }));
        roleChanged = true;
      }
    }

    let statusChangedTo = null;
    if (status !== undefined && status !== null) {
      const newActive = status === "Làm việc";
      if (newActive !== Boolean(target.is_active)) {
        roleMgmt.assertStatusChange({
          actorId: req.adminUser.id,
          actorRoles: req.adminUser.roles || [],
          target,
          newActive,
          activeAdminCount: adminCount,
        });
        must(await db.rpc("app_set_user_active", { p_user_id: id, p_active: newActive }));
        statusChangedTo = newActive;
      }
    }

    const baseUpdates = {};
    if (name) Object.assign(baseUpdates, splitName(name));
    if (phone !== undefined) baseUpdates.phone = String(phone).trim();
    if (Object.keys(baseUpdates).length > 0) {
      must(await db.from("users").update(baseUpdates).eq("id", id));
    }

    if (address !== undefined) {
      const emp = one(must(await db.from("employees").select("user_id").eq("user_id", id).limit(1)));
      if (emp) {
        must(await db.from("employees").update({ address: String(address).trim() }).eq("user_id", id));
      } else {
        must(await db.from("employees").insert({ user_id: id, address: String(address).trim() }));
      }
    }

    const effectiveActive = statusChangedTo !== null ? statusChangedTo : Boolean(target.is_active);
    broadcastRealtime(statusChangedTo !== null || roleChanged ? "ACCOUNT_CHANGED" : "STAFF_CHANGED", {
      userId: id,
      email: target.email,
      isActive: effectiveActive,
      status: effectiveActive ? "Làm việc" : "Nghỉ việc",
      action: statusChangedTo !== null ? "status_change" : roleChanged ? "role_change" : "profile_update",
    });
    res.json({ ok: true });
  }));

  router.delete("/staff/:id", guardFor("staff"), wrap(async (req, res) => {
    const { id } = req.params;
    const scopes = permissions.getScopes(req.adminUser.roles || []);
    if (scopes.staffSelfOnly) {
      throw new HttpError(403, "Bạn không được xóa nhân viên.", "FORBIDDEN_SCOPE");
    }
    const target = one(must(await db.from("users").select("id,email,roles,is_active").eq("id", id).limit(1)));
    if (!target) throw new HttpError(404, "Không tìm thấy nhân viên.");
    const admins = must(await db.from("users").select("id").contains("roles", ["ADMIN"]).eq("is_active", true));
    roleMgmt.assertStatusChange({
      actorId: req.adminUser.id,
      actorRoles: req.adminUser.roles || [],
      target,
      newActive: false,
      activeAdminCount: (admins || []).length,
    });

    try {
      await db.from("employees").delete().eq("user_id", id);
    } catch (e) {
      console.warn("Không xóa employees do ràng buộc khóa ngoại:", e.message);
    }
    try {
      // Keep roles intact: an internal account must never become CUSTOMER.
      await db.rpc("app_set_user_active", { p_user_id: id, p_active: false });
      broadcastRealtime("ACCOUNT_CHANGED", {
        userId: id,
        email: target.email,
        isActive: false,
        status: "Nghỉ việc",
      });
    } catch (e) {
      console.warn("Không thể khóa nhân viên:", e.message);
    }
    res.json({ ok: true });
  }));

  // ---------- 3. QUẢN LÝ KHÁCH HÀNG ----------
  router.get("/customers", guardFor("customers"), adminCustomerController.list);

  router.post("/customers", guardFor("customers"), adminCustomerController.create);

  router.put("/customers/:id", guardFor("customers"), adminCustomerController.update);

  router.put("/customers/:id/toggle", guardFor("customers"), adminCustomerController.toggleActive);

  // ---------- 4. QUẢN LÝ SẢN PHẨM & DANH MỤC ----------
  router.get("/categories", guardFor("products"), wrap(async (_req, res) => {
    const cats = must(await db.from("categories").select("*").order("cat_id"));
    res.json(cats);
  }));

  const DRAFT_RECEIPT_MARKER = "__DRAFT_FROM_RECEIPT__";
  const isDraftReceiptProduct = (p) => {
    if (!p || p.is_active) return false;
    if (String(p.description || "") === DRAFT_RECEIPT_MARKER) return true;
    const vars = p.product_variants || [];
    return (
      vars.length === 1 &&
      String(vars[0].material || "").trim() === "Chưa phân loại" &&
      !String(p.description || "").trim()
    );
  };

  router.get("/products", guardFor("products"), wrap(async (_req, res) => {
    // Một truy vấn Supabase duy nhất, dùng quan hệ khóa ngoại để lấy dữ liệu nhiều bảng.
    const rows = must(await db.from("products").select(`
      pro_id,
      name,
      base_price,
      description,
      is_active,
      cat_id,
      categories ( name ),
      product_variants ( variant_id, pro_id, price, stock_quantity, material, gemstone, size, is_active ),
      product_images ( pro_id, image_url, is_primary )
    `).order("pro_id", { ascending: false }));

    const result = (rows || []).map((p) => {
      const vars = [...(p.product_variants || [])].sort(
        (a, b) => Number(a.variant_id) - Number(b.variant_id)
      );
      const totalStock = vars.reduce((s, v) => s + (Number(v.stock_quantity) || 0), 0);
      const displayPrice = vars.length > 0 && vars[0].price ? Number(vars[0].price) : Number(p.base_price || 0);
      const images = p.product_images || [];
      const primaryImage = images.find((im) => im.is_primary) || images[0];
      const isReceiptDraft = isDraftReceiptProduct(p);
      return {
        id: p.pro_id,
        name: p.name,
        category: p.categories?.name || "Trang sức",
        categoryId: p.cat_id,
        price: displayPrice,
        stock: totalStock,
        description: isReceiptDraft ? "" : (p.description || ""),
        image: primaryImage?.image_url || "../shared/images/product-item1.jpg",
        status: !p.is_active ? "Tạm ngừng kinh doanh" : totalStock <= 0 ? "Hết hàng tạm thời" : "Đang mở bán",
        isActive: Boolean(p.is_active),
        isReceiptDraft,
        variants: vars,
      };
    });

    result.sort((a, b) => {
      const getPrio = (p) => {
        const s = String(p.status || "").toLowerCase();
        if (s.includes("mở bán") || (p.isActive && p.stock > 0)) return 1;
        if (s.includes("hết hàng") || (p.isActive && p.stock <= 0)) return 2;
        return 3;
      };
      const diff = getPrio(a) - getPrio(b);
      if (diff !== 0) return diff;
      return (b.id || 0) - (a.id || 0);
    });

    res.json(result);
  }));

  router.post("/products", guardFor("products"), wrap(async (req, res) => {
    roleMgmt.assertNoProductCreateDelete({ scopes: permissions.getScopes(req.adminUser.roles || []) });
    const { name, categoryId, price, stock, description, image, material, gemstone, variantId: selectedVariantId } = req.body || {};
    if (!name) throw new HttpError(400, "Vui lòng nhập tên sản phẩm.");

    const cleanName = String(name).trim();
    const basePrice = Number(price || 0);
    const stockQty = Number(stock || 0);
    if (!Number.isFinite(basePrice) || basePrice <= 0) {
      throw new HttpError(400, "Giá bán niêm yết phải lớn hơn 0.");
    }

    // Nếu sản phẩm mới đã được nhập kho từ phiếu nhập (đang ở trạng thái nháp chờ đăng bán),
    // kích hoạt & cập nhật trực tiếp bản ghi đó để giữ nguyên tồn kho và liên kết phiếu nhập.
    const existingCandidates = must(await db.from("products").select(`
      pro_id,
      name,
      description,
      is_active,
      product_variants ( variant_id, stock_quantity, material )
    `).ilike("name", cleanName));
    const draftProduct = (existingCandidates || []).find(
      (p) => String(p.name || "").trim().toLowerCase() === cleanName.toLowerCase() && isDraftReceiptProduct(p)
    );

    if (draftProduct) {
      const draftVariants = draftProduct.product_variants || [];
      const draftVariant = selectedVariantId
        ? draftVariants.find(
            (variant) =>
              String(variant.variant_id) === String(selectedVariantId),
          )
        : draftVariants[0];
      if (selectedVariantId && !draftVariant) {
        throw new HttpError(400, "Loại sản phẩm không hợp lệ.");
      }

      must(await db.from("products").update({
        name: cleanName,
        cat_id: categoryId ? Number(categoryId) : 1,
        base_price: basePrice,
        description: description || "",
        is_active: true,
        updated_at: new Date().toISOString(),
      }).eq("pro_id", draftProduct.pro_id));

      let variantId = draftVariant?.variant_id || null;
      if (draftVariant) {
        const finalStock = Number(draftVariant.stock_quantity || 0) > 0
          ? Number(draftVariant.stock_quantity)
          : stockQty;
        must(await db.from("product_variants").update({
          price: basePrice,
          stock_quantity: finalStock,
          is_active: true,
          updated_at: new Date().toISOString(),
        }).eq("variant_id", draftVariant.variant_id));
      } else {
        const createdVar = one(must(await db.from("product_variants").insert({
          pro_id: draftProduct.pro_id,
          price: basePrice,
          stock_quantity: stockQty,
          material: material || "Vàng 18K",
          gemstone: gemstone || "Kim cương",
          is_active: true,
        }).select("variant_id")));
        variantId = createdVar.variant_id;
      }

      if (image) {
        await db.from("product_images").delete().eq("pro_id", draftProduct.pro_id);
        must(await db.from("product_images").insert({
          pro_id: draftProduct.pro_id,
          variant_id: variantId,
          image_url: image,
          is_primary: true,
        }));
      }

      broadcastRealtime("PRODUCT_CHANGED", { action: "create", id: draftProduct.pro_id });
      res.status(201).json({ id: draftProduct.pro_id, ok: true });
      return;
    }

    const product = one(must(await db.from("products").insert({
      name: cleanName,
      cat_id: categoryId ? Number(categoryId) : 1,
      base_price: basePrice,
      description: description || "",
      is_active: true,
    }).select("pro_id")));

    const variant = one(must(await db.from("product_variants").insert({
      pro_id: product.pro_id,
      price: basePrice,
      stock_quantity: stockQty,
      material: material || "Vàng 18K",
      gemstone: gemstone || "Kim cương",
      is_active: true,
    }).select("variant_id")));

    if (image) {
      must(await db.from("product_images").insert({
        pro_id: product.pro_id,
        variant_id: variant.variant_id,
        image_url: image,
        is_primary: true,
      }));
    }

    broadcastRealtime("PRODUCT_CHANGED", { action: "create", id: product.pro_id });
    res.status(201).json({ id: product.pro_id, ok: true });
  }));

  router.put("/products/:id", guardFor("products"), wrap(async (req, res) => {
    const { id } = req.params;
    roleMgmt.assertStockOnly({ scopes: permissions.getScopes(req.adminUser.roles || []), body: req.body });
    const { name, categoryId, price, stock, description, status, image, variantId } = req.body || {};

    const updates = {};
    if (name) updates.name = String(name).trim();
    if (categoryId) updates.cat_id = Number(categoryId);
    if (price !== undefined) updates.base_price = Number(price);
    if (description !== undefined) updates.description = description;
    if (status !== undefined) updates.is_active = status !== "Tạm ngừng kinh doanh";
    updates.updated_at = new Date().toISOString();

    let variants = [];
    let selectedVariant = null;
    if (price !== undefined || stock !== undefined || variantId !== undefined) {
      variants = must(
        await db
          .from("product_variants")
          .select("variant_id")
          .eq("pro_id", id),
      );
      selectedVariant = variantId === undefined
        ? null
        : variants.find(
            (variant) => String(variant.variant_id) === String(variantId),
          );
      if (variantId !== undefined && !selectedVariant) {
        throw new HttpError(400, "Loại sản phẩm không hợp lệ.");
      }
    }

    must(await db.from("products").update(updates).eq("pro_id", id));

    // Keep price updates product-wide, but apply stock only to the selected variant.
    if (price !== undefined || stock !== undefined) {
      const variantUpdates = [];
      if (price !== undefined) {
        variants.forEach((variant) => {
          variantUpdates.push({
            id: variant.variant_id,
            values: { price: Number(price), updated_at: new Date().toISOString() },
          });
        });
      }
      if (stock !== undefined) {
        const stockVariants = selectedVariant ? [selectedVariant] : variants;
        stockVariants.forEach((variant) => {
          const existing = variantUpdates.find(
            (update) => String(update.id) === String(variant.variant_id),
          );
          if (existing) {
            existing.values.stock_quantity = Number(stock);
          } else {
            variantUpdates.push({
              id: variant.variant_id,
              values: {
                stock_quantity: Number(stock),
                updated_at: new Date().toISOString(),
              },
            });
          }
        });
      }
      await Promise.all(
        variantUpdates.map(({ id: variantIdToUpdate, values }) =>
          db
            .from("product_variants")
            .update(values)
            .eq("variant_id", variantIdToUpdate)
            .then(must),
        ),
      );
    }

    if (image) {
      const existingImg = one(must(await db.from("product_images").select("img_id").eq("pro_id", Number(id)).limit(1)));
      if (existingImg) {
        await db.from("product_images").update({
          image_url: image,
          is_primary: true,
        }).eq("img_id", existingImg.img_id);
      } else {
        await db.from("product_images").insert({
          pro_id: Number(id),
          image_url: image,
          is_primary: true,
        });
      }
    }

    broadcastRealtime("PRODUCT_CHANGED", { action: "update", id: Number(id) });
    res.json({ ok: true });
  }));

  router.delete("/products/:id", guardFor("products"), wrap(async (req, res) => {
    const { id } = req.params;
    roleMgmt.assertNoProductCreateDelete({ scopes: permissions.getScopes(req.adminUser.roles || []) });
    must(await db.from("products").update({ is_active: false, updated_at: new Date().toISOString() }).eq("pro_id", id));
    broadcastRealtime("PRODUCT_CHANGED", { action: "delete", id: Number(id) });
    res.json({ ok: true });
  }));

  // ---------- 5. QUẢN LÝ HÓA ĐƠN ----------
  router.get("/invoices", guardFor("invoices"), wrap(async (_req, res) => {
    const [invRes, ordRes] = await Promise.all([
      db.from("invoices")
        .select("invoice_id,order_id,invoice_date,vat_rate,vat_amount,discount_amount,total_price,buyer_name,buyer_phone,buyer_address,invoice_detail(invoice_detail_id,product_name,quantity,unit_price,subtotal)")
        .order("invoice_date", { ascending: false }),
      db.from("orders")
        .select("order_id,status,discount_id,shipping_fee,discount_amount,total_amount,discounts(code,name),order_items(order_item_id,product_name,material,gemstone,size,image_url,quantity,unit_price,subtotal),payments(method,status)")
    ]);
    const invoices = dedupeLegacyInvoices(must(invRes));
    const orders = ordRes.data || [];
    const orderMap = new Map();
    for (const o of orders) orderMap.set(o.order_id, o);

    const METHOD_NAMES = {
      cod: "Thanh toán khi nhận hàng (COD)",
      bank_transfer: "Chuyển khoản VietQR",
      e_wallet: "Ví điện tử MoMo / VNPay",
      credit_card: "Thẻ quốc tế Visa / MasterCard",
    };

    res.json(invoices.map((i) => {
      const order = i.order_id ? orderMap.get(i.order_id) : null;
      const orderItems = order?.order_items || [];
      const invoiceItems = (i.invoice_detail && i.invoice_detail.length) ? i.invoice_detail : [];

      // Ghép thông tin ảnh, quy cách (chất liệu, đá, size) cho từng mặt hàng
      const items = (invoiceItems.length ? invoiceItems : orderItems).map((invItem) => {
        const matched = orderItems.find((oi) => oi.product_name === invItem.product_name || oi.order_item_id === invItem.order_item_id);
        return {
          product_name: invItem.product_name || "Trang sức cao cấp",
          material: matched?.material || null,
          gemstone: matched?.gemstone || null,
          size: matched?.size || null,
          image_url: matched?.image_url || null,
          quantity: Number(invItem.quantity || 1),
          unit_price: Number(invItem.unit_price || 0),
          subtotal: Number(invItem.subtotal || (Number(invItem.unit_price || 0) * Number(invItem.quantity || 1))),
        };
      });

      const itemsSubtotal = items.reduce((s, it) => s + it.subtotal, 0);
      const shippingFee = order ? Number(order.shipping_fee || 0) : 0;
      const discountAmount = Number(i.discount_amount || order?.discount_amount || 0);
      const vatRate = Number(i.vat_rate || VAT_RATE);
      const totalPrice = Number(i.total_price || 0);
      const vatAmount = Number(i.vat_amount || 0);
      const payment = one(order?.payments) || null;
      const discountInfo = one(order?.discounts) || null;
      const ORDER_STATUS_VI = {
        pending: "Chờ duyệt",
        processing: "Đang xử lý",
        shipped: "Đang giao hàng",
        delivered: "Hoàn thành",
        cancelled: "Đã hủy",
        returned: "Đã hoàn tiền",
      };

      return {
        id: i.invoice_id,
        code: `HD-${String(i.invoice_id).padStart(5, "0")}`,
        orderId: i.order_id,
        orderCode: i.order_id ? `#DH-${String(i.order_id).padStart(6, "0")}` : null,
        customer: i.buyer_name || order?.cus_name || "Khách lẻ tại quầy",
        phone: i.buyer_phone || order?.cus_phone || "",
        address: i.buyer_address || order?.address || "Mua trực tiếp tại showroom",
        amount: totalPrice,
        subtotal: itemsSubtotal,
        shippingFee: shippingFee,
        discountAmount: discountAmount,
        voucherCode: discountInfo?.code || null,
        voucherName: discountInfo?.name || null,
        vatRate: vatRate,
        vatAmount: vatAmount,
        date: i.invoice_date,
        status: order?.status === "returned" ? "Đã thu hồi / Hoàn tiền" : (order?.status === "cancelled" ? "Đã hủy" : "Đã thanh toán"),
        orderStatusLabel: ORDER_STATUS_VI[order?.status] || "Hoàn thành",
        paymentMethod: METHOD_NAMES[payment?.method] || payment?.method || "Chuyển khoản VietQR",
        paymentStatus: order?.status === "returned" ? "refunded" : (order?.status === "cancelled" ? "cancelled" : (payment?.status || "completed")),
        isVoided: order?.status === "returned" || order?.status === "cancelled",
        voidReason: order?.status === "returned" ? "Khách hàng trả lại sản phẩm" : (order?.status === "cancelled" ? "Đơn hàng bị hủy" : null),
        items: items,
      };
    }));
  }));

  router.get("/invoices/:id", guardFor("invoices"), wrap(async (req, res) => {
    const { id } = req.params;
    const invoice = one(must(await db.from("invoices")
      .select("*,invoice_detail(*)")
      .eq("invoice_id", id).limit(1)));
    if (!invoice) throw new HttpError(404, "Không tìm thấy hóa đơn.");
    res.json(invoice);
  }));

  // ---------- 6. QUẢN LÝ KHUYẾN MÃI (3 LOẠI: THEO SẢN PHẨM, THEO VOUCHER, THEO HÓA ĐƠN) ----------
  const safeQuery = async (queryBuilder) => {
    try {
      const res = await queryBuilder;
      return res || { data: [] };
    } catch {
      return { data: [] };
    }
  };

  router.get("/promotions", guardFor("promotions"), wrap(async (_req, res) => {
    const [
      { data: discounts, error: dErr },
      { data: vouchers },
      { data: invoices },
      { data: productDiscounts },
      { data: productsList },
      { data: variantsList },
      { data: productImagesList },
      { data: categoriesList },
      { data: promoOrders },
      { data: usersList },
    ] = await Promise.all([
      db.from("discounts").select("*").order("discount_id", { ascending: false }),
      safeQuery(db.from("discount_by_voucher").select("*")),
      safeQuery(db.from("discount_by_invoice").select("*")),
      safeQuery(db.from("discount_by_product").select("*")),
      safeQuery(db.from("products").select("pro_id,cat_id,name,base_price")),
      safeQuery(db.from("product_variants").select("variant_id,pro_id,price,size,material,gemstone,stock_quantity,is_active")),
      safeQuery(db.from("product_images").select("pro_id,image_url,is_primary")),
      safeQuery(db.from("categories").select("cat_id,name,parent_cat_id")),
      safeQuery(db.from("orders").select("order_id,discount_id,customer_id,status,order_date,cus_name")),
      safeQuery(db.from("users").select("id,first_name,last_name,email,phone")),
    ]);
    if (dErr) throw new HttpError(500, dErr.message);

    const promoMeta = readPromoMeta();

    const vMap = {};
    for (const v of vouchers || []) vMap[v.discount_id] = v;

    const invMap = {};
    for (const inv of invoices || []) {
      if (!invMap[inv.discount_id]) invMap[inv.discount_id] = [];
      invMap[inv.discount_id].push(inv);
    }
    Object.values(invMap).forEach((arr) =>
      arr.sort((a, b) => Number(a.min_total_price || 0) - Number(b.min_total_price || 0))
    );

    const prodDiscMap = {};
    for (const pd of productDiscounts || []) {
      if (!prodDiscMap[pd.discount_id]) prodDiscMap[pd.discount_id] = [];
      prodDiscMap[pd.discount_id].push(pd);
    }

    const prodMap = {};
    for (const p of productsList || []) prodMap[p.pro_id] = p;

    const varMap = {};
    const prodMinPriceMap = {};
    const variantsByProMap = {};
    for (const va of variantsList || []) {
      varMap[va.variant_id] = va;
      if (va.is_active !== false) {
        if (!variantsByProMap[va.pro_id]) variantsByProMap[va.pro_id] = [];
        variantsByProMap[va.pro_id].push(va);
      }
      const vp = Number(va.price || 0);
      if (vp > 0 && (!prodMinPriceMap[va.pro_id] || vp < prodMinPriceMap[va.pro_id])) {
        prodMinPriceMap[va.pro_id] = vp;
      }
    }
    Object.values(variantsByProMap).forEach((arr) =>
      arr.sort((a, b) => {
        const sA = a.size != null ? Number(a.size) : Number.MAX_SAFE_INTEGER;
        const sB = b.size != null ? Number(b.size) : Number.MAX_SAFE_INTEGER;
        if (sA !== sB) return sA - sB;
        return Number(a.variant_id) - Number(b.variant_id);
      })
    );

    const prodImgMap = {};
    for (const im of productImagesList || []) {
      if (!prodImgMap[im.pro_id] || im.is_primary) {
        prodImgMap[im.pro_id] = im.image_url;
      }
    }

    const catMap = {};
    for (const c of categoriesList || []) catMap[c.cat_id] = c.name;

    const userMap = {};
    for (const u of usersList || []) {
      userMap[String(u.id)] = {
        id: u.id,
        name: fullName(u) || u.email || "Khách hàng",
        email: u.email || "",
        phone: u.phone || "",
      };
    }

    const ordersByDiscount = {};
    for (const o of promoOrders || []) {
      if (!o.discount_id || o.status === "cancelled") continue;
      if (!ordersByDiscount[o.discount_id]) ordersByDiscount[o.discount_id] = [];
      ordersByDiscount[o.discount_id].push(o);
    }

    const fmtMoneyShort = (n) => `${Math.round(Number(n || 0)).toLocaleString("vi-VN")} đ`;
    const todayStr = new Date().toISOString().slice(0, 10);

    const promoList = (discounts || []).map((d) => {
      const v = vMap[d.discount_id] || null;
      const invs = invMap[d.discount_id] || [];
      const inv = invs[0] || null;
      const pds = prodDiscMap[d.discount_id] || [];
      const pd = pds[0] || null;
      const metaEntry = promoMeta[String(d.discount_id)] || {};
      const usedOrders = ordersByDiscount[d.discount_id] || [];

      const formatVariantLabel = (va) => {
        if (!va) return "Mặc định";
        if (va.size != null && va.size !== "") return `Size ${Number(va.size)}`;
        const parts = [va.material, va.gemstone].filter(Boolean);
        return parts.length ? parts.join(" · ") : `Phiên bản #${va.variant_id}`;
      };

      // Tổng hợp danh sách sản phẩm & từng size/biến thể áp dụng kèm ảnh & giá trước/sau giảm
      const productItemsMap = new Map();
      const appliedVariantIdsSet = new Set();
      const catIds = new Set();
      let targetProduct = null;

      pds.forEach((item) => {
        const matchedVar = item.variant_id ? varMap[item.variant_id] : null;
        if (item.variant_id) appliedVariantIdsSet.add(Number(item.variant_id));
        const pId = item.pro_id || matchedVar?.pro_id;
        const p = pId ? prodMap[pId] : null;
        if (p) {
          targetProduct = p;
          if (p.cat_id) catIds.add(p.cat_id);
          const pct = Number(item.discount_percentage || 0);
          const origPrice = Number(matchedVar?.price || prodMinPriceMap[p.pro_id] || p.base_price || 0);
          const discPrice = Math.max(0, Math.round(origPrice * (1 - pct / 100)));

          if (!productItemsMap.has(p.pro_id)) {
            const allProVars = variantsByProMap[p.pro_id] || [];
            productItemsMap.set(p.pro_id, {
              id: p.pro_id,
              name: p.name,
              categoryId: p.cat_id,
              categoryName: catMap[p.cat_id] || "Trang sức",
              imageUrl: prodImgMap[p.pro_id] || "../shared/images/product-item1.jpg",
              originalPrice: origPrice,
              discountedPrice: discPrice,
              discountPercentage: pct,
              totalVariantsCount: allProVars.length || 1,
              allSizes: allProVars.map((v) => ({
                variantId: Number(v.variant_id),
                size: v.size != null ? Number(v.size) : null,
                label: formatVariantLabel(v),
                price: Number(v.price || p.base_price || 0),
              })),
              appliedVariants: [],
              _appliedVarSet: new Set(),
            });
          }

          const entry = productItemsMap.get(p.pro_id);
          if (matchedVar && !entry._appliedVarSet.has(Number(matchedVar.variant_id))) {
            entry._appliedVarSet.add(Number(matchedVar.variant_id));
            entry.appliedVariants.push({
              variantId: Number(matchedVar.variant_id),
              size: matchedVar.size != null ? Number(matchedVar.size) : null,
              label: formatVariantLabel(matchedVar),
              material: matchedVar.material || null,
              gemstone: matchedVar.gemstone || null,
              originalPrice: origPrice,
              discountedPrice: discPrice,
              discountPercentage: pct,
            });
          }
        }
      });

      const appliedProducts = Array.from(productItemsMap.values()).map((entry) => {
        entry.appliedVariants.sort((a, b) => {
          const sA = a.size != null ? a.size : Number.MAX_SAFE_INTEGER;
          const sB = b.size != null ? b.size : Number.MAX_SAFE_INTEGER;
          if (sA !== sB) return sA - sB;
          return a.variantId - b.variantId;
        });
        const appliedVariantIds = entry.appliedVariants.map((v) => v.variantId);
        const totalVariantsCount = Math.max(entry.totalVariantsCount || 1, entry.appliedVariants.length || 1);
        const allVariantsApplied = entry.appliedVariants.length >= totalVariantsCount;
        const sizeLabels = entry.appliedVariants.map((v) => v.label);
        let sizeSummary = "";
        if (totalVariantsCount > 1) {
          sizeSummary = allVariantsApplied
            ? `Tất cả size (${sizeLabels.join(", ")})`
            : `${sizeLabels.join(", ")} (${entry.appliedVariants.length}/${totalVariantsCount} size)`;
        } else if (entry.appliedVariants[0]?.size != null) {
          sizeSummary = entry.appliedVariants[0].label;
        }
        const { _appliedVarSet, ...cleanEntry } = entry;
        return {
          ...cleanEntry,
          appliedVariantIds,
          totalVariantsCount,
          allVariantsApplied,
          sizeSummary,
        };
      });
      const pNames = appliedProducts.map((p) => p.name);
      let resolvedProductName = null;
      if (pNames.length === 1) {
        resolvedProductName = pNames[0];
      } else if (pNames.length > 1 && catIds.size === 1) {
        const catName = catMap[Array.from(catIds)[0]];
        resolvedProductName = catName ? `Toàn bộ ${catName}` : pNames.join(", ");
      } else if (pNames.length > 1) {
        resolvedProductName = pNames.join(", ");
      }

      // Xác định các loại áp dụng (có thể đồng thời nhiều loại: Sản phẩm + Hóa đơn + Voucher)
      const hasProduct = pds.length > 0;
      const hasInvoice = invs.length > 0;
      const hasVoucherGrants = Array.isArray(metaEntry.voucherGrants) && metaEntry.voucherGrants.length > 0;
      const hasVoucher = Boolean(
        v && (Number(v.discount_percentage) > 0 || (!hasProduct && !hasInvoice) || hasVoucherGrants)
      );

      const applyTypes = [];
      if (hasProduct) applyTypes.push("product");
      if (hasInvoice) applyTypes.push("invoice");
      if (hasVoucher) applyTypes.push("voucher");
      if (applyTypes.length === 0) applyTypes.push("voucher");

      // Phân loại legacy để tương thích
      let type = "voucher";
      let typeLabel = "Theo voucher";
      let discountVal = 10;
      let invoiceDiscountVal = null;
      let minInvoiceAmount = null;

      if (applyTypes.length > 1) {
        type = "combo";
        typeLabel = "Chương trình kết hợp";
        discountVal = hasProduct
          ? Number(pd.discount_percentage || 10)
          : hasInvoice
            ? Number(inv.discount_percentage || 5)
            : Number(v?.discount_percentage || 10);
        invoiceDiscountVal = hasInvoice ? Number(inv.discount_percentage || 5) : null;
        minInvoiceAmount = hasInvoice ? Number(inv.min_total_price || 10000000) : null;
      } else if (hasProduct) {
        type = "product";
        typeLabel = "Theo sản phẩm";
        discountVal = Number(pd.discount_percentage || 15);
      } else if (hasInvoice) {
        type = "invoice";
        typeLabel = "Theo hóa đơn";
        discountVal = Number(inv.discount_percentage || 10);
        minInvoiceAmount = Number(inv.min_total_price || 10000000);
      } else {
        type = "voucher";
        typeLabel = "Theo voucher";
        discountVal = Number(v?.discount_percentage || 10);
      }

      // Trạng thái lịch chạy: active / upcoming / expired / paused
      const beginStr = d.begin_date ? String(d.begin_date).slice(0, 10) : null;
      const endStr = d.end_date ? String(d.end_date).slice(0, 10) : null;
      const isExpired = Boolean(endStr && endStr < todayStr);
      const isUpcoming = Boolean(beginStr && beginStr > todayStr);

      let scheduleStatus = "active";
      let scheduleLabel = "Đang diễn ra";
      if (!d.is_active) {
        scheduleStatus = "paused";
        scheduleLabel = "Ngưng áp dụng";
      } else if (isExpired) {
        scheduleStatus = "expired";
        scheduleLabel = "Đã hết hạn";
      } else if (isUpcoming) {
        scheduleStatus = "upcoming";
        scheduleLabel = "Sắp diễn ra";
      }

      // Xây dựng danh sách khách hàng phát/dùng voucher
      const usedCustomerMap = new Map();
      usedOrders.forEach((o) => {
        const cid = String(o.customer_id || "");
        if (!cid) return;
        if (!usedCustomerMap.has(cid)) {
          usedCustomerMap.set(cid, o.order_date || null);
        }
      });

      const recipientsMap = new Map();
      (metaEntry.voucherGrants || []).forEach((g) => {
        const cid = String(g.customerId || "");
        if (!cid) return;
        const u = userMap[cid];
        const usedAt = usedCustomerMap.get(cid) || g.usedAt || null;
        recipientsMap.set(cid, {
          customerId: cid,
          name: u?.name || g.name || "Khách hàng",
          email: u?.email || g.email || "",
          issuedAt: g.issuedAt || null,
          usedAt,
          status: usedAt ? "used" : "unused",
        });
      });

      usedOrders.forEach((o) => {
        const cid = String(o.customer_id || "");
        if (!cid || recipientsMap.has(cid)) return;
        const u = userMap[cid];
        recipientsMap.set(cid, {
          customerId: cid,
          name: u?.name || o.cus_name || "Khách hàng",
          email: u?.email || "",
          issuedAt: null,
          usedAt: o.order_date || null,
          status: "used",
        });
      });

      const recipients = Array.from(recipientsMap.values());
      const issuedCount = Math.max(recipients.length, (metaEntry.voucherGrants || []).length);
      const usedRecipientCount = recipients.filter((r) => r.status === "used").length;
      const realTimesUsed = Math.max(Number(v?.times_used || 0), usedOrders.length, usedRecipientCount);

      // Mô tả chương trình tự động hoặc tùy chỉnh
      const prodCfg = metaEntry.productConfig || {};
      const vouchCfg = metaEntry.voucherConfig || {};
      const invTiersMeta = Array.isArray(metaEntry.invoiceTiersConfig) ? metaEntry.invoiceTiersConfig : [];

      const prodDiscType = prodCfg.discountType || "percent";
      const prodDiscVal = prodCfg.discountValue != null ? Number(prodCfg.discountValue) : Number(pd?.discount_percentage || 0);
      const prodMaxDisc = prodCfg.maxDiscount != null && prodCfg.maxDiscount !== "" ? Number(prodCfg.maxDiscount) : null;
      const prodUsageLimit = prodCfg.usageLimit != null && prodCfg.usageLimit !== "" ? Number(prodCfg.usageLimit) : (v?.usage_limit || null);

      // Tính lại giá sau giảm của từng sản phẩm & từng size theo loại giảm (% + tối đa hoặc số tiền cố định)
      const calcProdDisc = (orig) => {
        let discAmt = 0;
        if (prodDiscType === "fixed") {
          discAmt = prodDiscVal;
        } else {
          discAmt = Math.round((orig * prodDiscVal) / 100);
          if (prodMaxDisc != null && prodMaxDisc > 0) discAmt = Math.min(discAmt, prodMaxDisc);
        }
        const finalPrice = Math.max(0, orig - discAmt);
        const effPct = prodDiscType === "percent" ? prodDiscVal : (orig > 0 ? Math.round((discAmt / orig) * 100) : 0);
        return { finalPrice, effPct };
      };

      const enrichedAppliedProducts = appliedProducts.map((p) => {
        const enrichedVars = (p.appliedVariants || []).map((v) => {
          const orig = Number(v.originalPrice || 0);
          const { finalPrice, effPct } = calcProdDisc(orig);
          return { ...v, discountedPrice: finalPrice, discountPercentage: effPct };
        });
        const baseOrig = enrichedVars.length
          ? Math.min(...enrichedVars.map((v) => v.originalPrice))
          : Number(p.originalPrice || 0);
        const { finalPrice, effPct } = calcProdDisc(baseOrig);
        return {
          ...p,
          originalPrice: baseOrig,
          discountPercentage: effPct,
          discountedPrice: finalPrice,
          appliedVariants: enrichedVars,
        };
      });

      const vouchDiscType = vouchCfg.discountType || "percent";
      const vouchDiscVal = vouchCfg.discountValue != null ? Number(vouchCfg.discountValue) : Number(v?.discount_percentage || discountVal || 0);
      const vouchMaxDisc = vouchCfg.maxDiscount != null && vouchCfg.maxDiscount !== "" ? Number(vouchCfg.maxDiscount) : null;
      const vouchMinOrder = vouchCfg.minOrderAmount != null && vouchCfg.minOrderAmount !== "" ? Number(vouchCfg.minOrderAmount) : 0;

      const invoiceTiers = (invTiersMeta.length > 0 ? invTiersMeta : invs.map((t) => ({
        minTotalPrice: Number(t.min_total_price || 0),
        maxTotalPrice: null,
        discountType: "percent",
        discountValue: Number(t.discount_percentage || 0),
        maxDiscount: null,
        usageLimit: v?.usage_limit || null,
        conditionType: t.condition_type || "at_least",
      }))).map((t) => ({
        minTotalPrice: Number(t.minTotalPrice ?? t.min_total_price ?? 0),
        maxTotalPrice: t.maxTotalPrice != null && t.maxTotalPrice !== "" ? Number(t.maxTotalPrice) : null,
        discountType: t.discountType || "percent",
        discountValue: Number(t.discountValue ?? t.discountPercentage ?? t.discount_percentage ?? 0),
        discountPercentage: Number(t.discountValue ?? t.discountPercentage ?? t.discount_percentage ?? 0),
        maxDiscount: t.maxDiscount != null && t.maxDiscount !== "" ? Number(t.maxDiscount) : null,
        usageLimit: t.usageLimit != null && t.usageLimit !== "" ? Number(t.usageLimit) : null,
        conditionType: t.conditionType || "at_least",
        timesUsed: usedOrders.length,
      }));

      const summaryParts = [];
      if (hasProduct) {
        const valText = prodDiscType === "fixed" ? fmtMoneyShort(prodDiscVal) : `${prodDiscVal}%`;
        const singleProd = enrichedAppliedProducts.length === 1 ? enrichedAppliedProducts[0] : null;
        const singleTarget = singleProd
          ? `${singleProd.name}${singleProd.sizeSummary ? ` (${singleProd.sizeSummary})` : ""}`
          : (resolvedProductName || "sản phẩm chỉ định");
        summaryParts.push(
          `giảm ${valText} cho ${enrichedAppliedProducts.length > 1
            ? `${enrichedAppliedProducts.length} sản phẩm áp dụng`
            : singleTarget
          }`
        );
      }
      if (hasInvoice && invoiceTiers.length) {
        const invDesc = invoiceTiers
          .map((t) => {
            const vTxt = t.discountType === "fixed" ? fmtMoneyShort(t.discountValue) : `${t.discountValue}%`;
            return `giảm ${vTxt} cho hóa đơn từ ${fmtMoneyShort(t.minTotalPrice)}`;
          })
          .join(", ");
        summaryParts.push(invDesc);
      }
      if (hasVoucher) {
        const vTxt = vouchDiscType === "fixed" ? fmtMoneyShort(vouchDiscVal) : `${vouchDiscVal}%`;
        summaryParts.push(
          `voucher thêm ${vTxt} (${d.code || "mã ưu đãi"}) cho khách hàng được phát`
        );
      }
      const autoDesc = summaryParts.length
        ? summaryParts[0].charAt(0).toUpperCase() + summaryParts[0].slice(1) +
        (summaryParts.length > 1 ? ", " + summaryParts.slice(1).join(" và ") : "") + "."
        : "Chương trình ưu đãi dành cho khách hàng Jewels.";

      const productRule = hasProduct
        ? {
          discountType: prodDiscType,
          discountValue: prodDiscVal,
          discountPercentage: prodDiscVal,
          maxDiscount: prodMaxDisc,
          usageLimit: prodUsageLimit,
          timesUsed: usedOrders.length,
          categoryId: catIds.size === 1 ? Array.from(catIds)[0] : null,
          variantIds: Array.from(appliedVariantIdsSet),
          productIds: enrichedAppliedProducts.map((p) => p.id),
          products: enrichedAppliedProducts,
        }
        : null;

      const voucherRule = hasVoucher
        ? {
          voucherName: v?.voucher_name || d.name,
          code: d.code,
          discountType: vouchDiscType,
          discountValue: vouchDiscVal,
          discountPercentage: vouchDiscVal,
          maxDiscount: vouchMaxDisc,
          minOrderAmount: vouchMinOrder,
          usageLimit: v?.usage_limit != null ? Number(v.usage_limit) : null,
          timesUsed: realTimesUsed,
          limitPerCus: v?.limit_per_cus != null ? Number(v.limit_per_cus) : 1,
          issuedCount,
          usedCount: Math.max(usedRecipientCount, realTimesUsed),
          recipients,
        }
        : null;

      return {
        id: d.discount_id,
        name: d.name,
        code: d.code,
        description: metaEntry.description || autoDesc,
        customDescription: metaEntry.description || "",
        type,
        typeLabel,
        applyTypes,
        discount: discountVal,
        invoiceDiscount: invoiceDiscountVal,
        voucherDiscount: hasVoucher ? vouchDiscVal : null,
        productId: targetProduct?.pro_id || null,
        productIds: enrichedAppliedProducts.map((p) => p.id),
        categoryId: catIds.size === 1 ? Array.from(catIds)[0] : null,
        productName:
          resolvedProductName ||
          targetProduct?.name ||
          (hasProduct ? "Sản phẩm áp dụng" : null),
        minInvoiceAmount: minInvoiceAmount || (hasInvoice ? Number(inv?.min_total_price || 0) : null),
        usageLimit: v?.usage_limit || 100,
        limitPerCus: v?.limit_per_cus || 1,
        timesUsed: realTimesUsed,
        beginDate: d.begin_date,
        endDate: d.end_date,
        beginDateTime: metaEntry.beginDateTime || (d.begin_date ? `${String(d.begin_date).slice(0, 10)}T00:00` : null),
        endDateTime: metaEntry.endDateTime || (d.end_date ? `${String(d.end_date).slice(0, 10)}T23:59` : null),
        isEnabled: Boolean(d.is_active),
        scheduleStatus,
        scheduleLabel,
        status: !d.is_active ? "Đã ngưng" : isExpired ? "Hết hạn" : "Hoạt động",
        isActive: Boolean(d.is_active) && !isExpired,
        productRule,
        invoiceTiers,
        voucherRule,
      };
    });

    promoList.sort((a, b) => {
      const rank = (p) => {
        if (p.scheduleStatus === "active") return 0;
        if (p.scheduleStatus === "upcoming") return 1;
        if (p.scheduleStatus === "expired") return 2;
        return 3;
      };
      const rDiff = rank(a) - rank(b);
      if (rDiff !== 0) return rDiff;
      return (b.id || 0) - (a.id || 0);
    });

    res.json(promoList);
  }));

  async function resolvePromotionVariantIds({ variantIds, productIds, productId, categoryId, productScope }) {
    const cleanVarIds = Array.isArray(variantIds)
      ? [...new Set(variantIds.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0))]
      : [];
    if (productScope !== "category" && cleanVarIds.length > 0) {
      const { data: vList } = await db.from("product_variants").select("variant_id").in("variant_id", cleanVarIds);
      return (vList || []).map((v) => v.variant_id);
    }
    const cleanProdIds = Array.isArray(productIds)
      ? productIds.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0)
      : [];
    if (productScope !== "category" && cleanProdIds.length > 0) {
      const { data: vList } = await db.from("product_variants").select("variant_id").in("pro_id", cleanProdIds);
      return (vList || []).map((v) => v.variant_id);
    }
    if (productId) {
      const { data: vList } = await db.from("product_variants").select("variant_id").eq("pro_id", Number(productId));
      return (vList || []).map((v) => v.variant_id);
    }
    if (categoryId) {
      const { data: allCats } = await db.from("categories").select("cat_id,parent_cat_id");
      const targetCatIds = [Number(categoryId)];
      (allCats || []).forEach((c) => {
        if (c.parent_cat_id === Number(categoryId)) targetCatIds.push(c.cat_id);
      });
      const { data: prods } = await db.from("products").select("pro_id").in("cat_id", targetCatIds);
      const proIds = (prods || []).map((p) => p.pro_id);
      if (!proIds.length) return [];
      const { data: vList } = await db.from("product_variants").select("variant_id").in("pro_id", proIds);
      return (vList || []).map((v) => v.variant_id);
    }
    return [];
  }

  async function savePromotionRules(discountId, name, payload, preserveTimesUsed = 0) {
    const {
      hasProduct,
      hasInvoice,
      hasVoucher,
      type,
      discount = 10,
      productDiscount,
      invoiceDiscount,
      voucherDiscount,
      usageLimit = 100,
      limitPerCus = 1,
      productId,
      productIds,
      variantIds,
      categoryId,
      productScope,
      minInvoiceAmount,
      invoiceTiers,
    } = payload;

    const enableProduct =
      hasProduct !== undefined ? Boolean(hasProduct) : (type === "product" || type === "combo");
    const enableInvoice =
      hasInvoice !== undefined ? Boolean(hasInvoice) : (type === "invoice" || type === "combo");
    const enableVoucher =
      hasVoucher !== undefined ? Boolean(hasVoucher) : (!enableProduct && !enableInvoice) || type === "voucher";

    // 1. Ưu đãi sản phẩm
    if (enableProduct) {
      const targetVariantIds = await resolvePromotionVariantIds({ variantIds, productIds, productId, categoryId, productScope });
      const prodDiscType = payload.productDiscountType || "percent";
      const rawVal = Number(productDiscount ?? discount ?? 10);
      const dbPct = prodDiscType === "percent" ? Math.min(100, Math.max(0, rawVal)) : 0;
      for (const varId of targetVariantIds) {
        try {
          await db.from("discount_by_product").insert({
            discount_id: discountId,
            variant_id: varId,
            discount_percentage: dbPct,
          });
        } catch (err) {
          console.warn("Lưu discount_by_product:", err.message);
        }
      }
    }

    // 2. Các bậc hóa đơn
    if (enableInvoice) {
      const tiers = Array.isArray(invoiceTiers) && invoiceTiers.length > 0
        ? invoiceTiers
          .map((t) => ({
            minTotalPrice: Number(t.minTotalPrice ?? t.min_total_price ?? 0),
            discountType: t.discountType || "percent",
            discountValue: Number(t.discountValue ?? t.discountPercentage ?? t.discount_percentage ?? 0),
            conditionType: t.conditionType || "at_least",
          }))
          .filter((t) => t.minTotalPrice >= 0 && t.discountValue > 0)
        : [
          {
            minTotalPrice: Number(minInvoiceAmount || 10000000),
            discountType: "percent",
            discountValue: Number(invoiceDiscount ?? discount ?? 5),
            conditionType: "at_least",
          },
        ];

      for (const tier of tiers) {
        try {
          await db.from("discount_by_invoice").insert({
            discount_id: discountId,
            min_total_price: tier.minTotalPrice,
            discount_percentage: tier.discountType === "percent" ? Math.min(100, Math.max(0, tier.discountValue)) : 0,
            condition_type: tier.conditionType || "at_least",
          });
        } catch (err) {
          console.warn("Lưu discount_by_invoice:", err.message);
        }
      }
    }

    // 3. Voucher khách hàng
    if (enableVoucher) {
      const vouchDiscType = payload.voucherDiscountType || "percent";
      const rawVVal = Number(voucherDiscount ?? discount ?? 10);
      const dbVPct = vouchDiscType === "percent" ? Math.min(100, Math.max(0, rawVVal)) : 0;
      try {
        await db.from("discount_by_voucher").insert({
          discount_id: discountId,
          voucher_name: String(name).trim(),
          discount_percentage: dbVPct,
          usage_limit: usageLimit ? Number(usageLimit) : 100,
          times_used: Number(preserveTimesUsed || 0),
          limit_per_cus: limitPerCus ? Number(limitPerCus) : 1,
        });
      } catch (err) {
        console.warn("Lưu discount_by_voucher:", err.message);
      }
    }
  }

  async function savePromotionMetaConfig(discountId, payload) {
    const meta = readPromoMeta();
    const prev = meta[String(discountId)] || {};
    const next = { ...prev };

    if (payload.description !== undefined) {
      next.description = String(payload.description || "").trim();
    }
    if (payload.beginDateTime !== undefined) {
      next.beginDateTime = payload.beginDateTime || null;
    }
    if (payload.endDateTime !== undefined) {
      next.endDateTime = payload.endDateTime || null;
    }
    if (payload.hasProduct !== undefined) {
      next.productConfig = payload.hasProduct
        ? {
          discountType: payload.productDiscountType || "percent",
          discountValue: Number(payload.productDiscount ?? 10),
          maxDiscount: payload.productMaxDiscount !== "" && payload.productMaxDiscount != null ? Number(payload.productMaxDiscount) : null,
          usageLimit: payload.productUsageLimit !== "" && payload.productUsageLimit != null ? Number(payload.productUsageLimit) : null,
        }
        : null;
    }
    if (payload.hasInvoice !== undefined) {
      next.invoiceTiersConfig = payload.hasInvoice && Array.isArray(payload.invoiceTiers)
        ? payload.invoiceTiers.map((t) => ({
          minTotalPrice: Number(t.minTotalPrice ?? 0),
          maxTotalPrice: t.maxTotalPrice !== "" && t.maxTotalPrice != null ? Number(t.maxTotalPrice) : null,
          discountType: t.discountType || "percent",
          discountValue: Number(t.discountValue ?? t.discountPercentage ?? 0),
          maxDiscount: t.maxDiscount !== "" && t.maxDiscount != null ? Number(t.maxDiscount) : null,
          usageLimit: t.usageLimit !== "" && t.usageLimit != null ? Number(t.usageLimit) : null,
          conditionType: t.conditionType || "at_least",
        }))
        : [];
    }
    if (payload.hasVoucher !== undefined) {
      next.voucherConfig = payload.hasVoucher
        ? {
          discountType: payload.voucherDiscountType || "percent",
          discountValue: Number(payload.voucherDiscount ?? 10),
          maxDiscount: payload.voucherMaxDiscount !== "" && payload.voucherMaxDiscount != null ? Number(payload.voucherMaxDiscount) : null,
          minOrderAmount: payload.voucherMinOrderAmount !== "" && payload.voucherMinOrderAmount != null ? Number(payload.voucherMinOrderAmount) : 0,
        }
        : null;
    }

    // Nếu admin chọn phát sẵn voucher cho khách hàng ngay trong modal tạo/sửa
    if (Array.isArray(payload.voucherCustomerIds) && payload.voucherCustomerIds.length > 0) {
      const cleanIds = [...new Set(payload.voucherCustomerIds.map((x) => String(x || "").trim()).filter(Boolean))];
      if (cleanIds.length) {
        const { data: users } = await db.from("users").select("id,first_name,last_name,email").in("id", cleanIds);
        const existingGrants = Array.isArray(next.voucherGrants) ? next.voucherGrants : [];
        const existingSet = new Set(existingGrants.map((g) => String(g.customerId)));
        const nowIso = new Date().toISOString();
        (users || []).forEach((u) => {
          const uid = String(u.id);
          if (!existingSet.has(uid)) {
            existingGrants.unshift({
              customerId: uid,
              name: fullName(u) || u.email || "Khách hàng",
              email: u.email || "",
              issuedAt: nowIso,
            });
            existingSet.add(uid);
          }
        });
        next.voucherGrants = existingGrants;
      }
    }

    meta[String(discountId)] = next;
    writePromoMeta(meta);
  }

  async function validatePromotionEconomics(payload) {
    const startMs = parseVnDateTime(payload.beginDateTime || payload.beginDate, false);
    const endMs = parseVnDateTime(payload.endDateTime || payload.endDate, true);
    if (startMs != null && endMs != null && endMs < startMs) {
      throw new HttpError(400, "Thời gian kết thúc phải sau thời gian bắt đầu.");
    }

    const enableProduct = payload.hasProduct !== undefined ? Boolean(payload.hasProduct) : (payload.type === "product" || payload.type === "combo");
    const enableInvoice = payload.hasInvoice !== undefined ? Boolean(payload.hasInvoice) : (payload.type === "invoice" || payload.type === "combo");
    const enableVoucher = payload.hasVoucher !== undefined ? Boolean(payload.hasVoucher) : (!enableProduct && !enableInvoice) || payload.type === "voucher";

    // 1. Kiểm tra an toàn kinh tế cho Giảm giá sản phẩm
    if (enableProduct) {
      const pType = payload.productDiscountType || "percent";
      const pVal = Number(payload.productDiscount ?? payload.discount ?? 0);
      if (!(pVal > 0)) throw new HttpError(400, "Mức giảm giá sản phẩm phải lớn hơn 0.");
      if (pType === "percent" && pVal > MAX_SINGLE_RULE_PERCENT) {
        throw new HttpError(400, `Để tránh bán lỗ, mức giảm theo % cho sản phẩm không được vượt quá ${MAX_SINGLE_RULE_PERCENT}%.`);
      }
      if (pType === "fixed") {
        const variantIds = await resolvePromotionVariantIds({
          variantIds: payload.variantIds,
          productIds: payload.productIds,
          productId: payload.productId,
          categoryId: payload.categoryId,
          productScope: payload.productScope,
        });
        if (variantIds.length > 0) {
          const { data: vRows } = await db.from("product_variants").select("variant_id,price,products(name)").in("variant_id", variantIds);
          const minVar = (vRows || []).reduce((m, v) => (!m || Number(v.price) < Number(m.price) ? v : m), null);
          if (minVar && Number(minVar.price) > 0) {
            const maxSafeFixed = Math.round(Number(minVar.price) * MAX_ITEM_DISCOUNT_RATIO);
            if (pVal > maxSafeFixed) {
              throw new HttpError(
                400,
                `Mức giảm cố định ${pVal.toLocaleString("vi-VN")}đ vượt quá 40% giá niêm yết của "${minVar.products?.name || "sản phẩm"}" (tối đa an toàn: ${maxSafeFixed.toLocaleString("vi-VN")}đ).`
              );
            }
          }
        }
      }
    }

    // 2. Kiểm tra an toàn kinh tế cho Các bậc hóa đơn
    if (enableInvoice) {
      const tiers = Array.isArray(payload.invoiceTiers) && payload.invoiceTiers.length > 0
        ? payload.invoiceTiers
        : [{ minTotalPrice: Number(payload.minInvoiceAmount || 0), maxTotalPrice: null, discountType: "percent", discountValue: Number(payload.invoiceDiscount ?? payload.discount ?? 0) }];

      const normalized = tiers.map((t, idx) => {
        const minV = Number(t.minTotalPrice ?? t.min_total_price ?? 0);
        const maxV = t.maxTotalPrice != null && t.maxTotalPrice !== "" ? Number(t.maxTotalPrice) : null;
        const dType = t.discountType || "percent";
        const dVal = Number(t.discountValue ?? t.discountPercentage ?? t.discount_percentage ?? 0);
        if (minV < 0) throw new HttpError(400, `Bậc hóa đơn ${idx + 1}: Giá trị "Từ (đ)" không được âm.`);
        if (maxV != null && maxV <= minV) {
          throw new HttpError(400, `Bậc hóa đơn ${idx + 1}: Giá trị "Đến (đ)" phải lớn hơn "Từ (đ)".`);
        }
        if (!(dVal > 0)) throw new HttpError(400, `Bậc hóa đơn ${idx + 1}: Mức giảm phải lớn hơn 0.`);
        if (dType === "percent" && dVal > MAX_SINGLE_RULE_PERCENT) {
          throw new HttpError(400, `Bậc hóa đơn ${idx + 1}: Để bảo vệ lợi nhuận, mức giảm theo % không được vượt quá ${MAX_SINGLE_RULE_PERCENT}%.`);
        }
        if (dType === "fixed" && minV > 0 && dVal > Math.round(minV * MAX_ITEM_DISCOUNT_RATIO)) {
          throw new HttpError(
            400,
            `Bậc hóa đơn ${idx + 1}: Giảm cố định ${dVal.toLocaleString("vi-VN")}đ vượt quá 40% ngưỡng hóa đơn tối thiểu (${minV.toLocaleString("vi-VN")}đ).`
          );
        }
        return { minV, maxV, dVal };
      }).sort((a, b) => a.minV - b.minV || (a.maxV ?? Infinity) - (b.maxV ?? Infinity));

      for (let i = 0; i < normalized.length - 1; i++) {
        const cur = normalized[i];
        const next = normalized[i + 1];
        // Cho phép nhiều bậc "từ X trở lên" (Đến để trống) để khi hóa đơn đủ nhiều bậc sẽ tự áp bậc có mức giảm cao nhất.
        // Chỉ chặn khi 2 bậc trùng hệt nhau hoặc bậc có cận trên hữu hạn chồng lấn sang bậc kế tiếp.
        if (cur.minV === next.minV && cur.maxV === next.maxV) {
          throw new HttpError(400, `Bậc hóa đơn ${i + 1} và bậc ${i + 2} có cùng ngưỡng tiền "Từ/Đến". Vui lòng chỉnh lại.`);
        }
        if (cur.maxV != null && cur.maxV > next.minV) {
          throw new HttpError(400, `Khoảng tiền của các bậc hóa đơn đang bị chồng lấn nhau (bậc ${i + 1} và bậc ${i + 2}). Vui lòng chỉnh lại "Từ" và "Đến".`);
        }
      }
    }

    // 3. Kiểm tra an toàn kinh tế cho Voucher
    if (enableVoucher) {
      const vType = payload.voucherDiscountType || "percent";
      const vVal = Number(payload.voucherDiscount ?? payload.discount ?? 0);
      const vMin = Number(payload.voucherMinOrderAmount ?? 0);
      if (!(vVal > 0)) throw new HttpError(400, "Mức giảm voucher phải lớn hơn 0.");
      if (vType === "percent" && vVal > MAX_SINGLE_RULE_PERCENT) {
        throw new HttpError(400, `Để tránh bán lỗ, mức giảm voucher theo % không được vượt quá ${MAX_SINGLE_RULE_PERCENT}%.`);
      }
      if (vType === "fixed" && vMin > 0 && vVal > Math.round(vMin * MAX_ITEM_DISCOUNT_RATIO)) {
        throw new HttpError(
          400,
          `Voucher giảm cố định ${vVal.toLocaleString("vi-VN")}đ vượt quá 40% đơn hàng tối thiểu (${vMin.toLocaleString("vi-VN")}đ).`
        );
      }
    }
  }

  router.post("/promotions", guardFor("promotions"), wrap(async (req, res) => {
    const payload = req.body || {};
    const {
      type = "voucher",
      hasProduct,
      hasInvoice,
      hasVoucher,
      name,
      code,
      description,
      discount = 10,
      productDiscount,
      voucherDiscount,
      beginDate,
      endDate,
      productId,
      categoryId,
      minInvoiceAmount,
      status,
      isActive,
    } = payload;

    if (!name || !String(name).trim()) {
      throw new HttpError(400, "Vui lòng nhập tên chương trình khuyến mãi.");
    }

    const enableProduct = hasProduct !== undefined ? Boolean(hasProduct) : (type === "product" || type === "combo");
    const enableInvoice = hasInvoice !== undefined ? Boolean(hasInvoice) : (type === "invoice" || type === "combo");
    const enableVoucher = hasVoucher !== undefined ? Boolean(hasVoucher) : (!enableProduct && !enableInvoice) || type === "voucher";
    if (!enableProduct && !enableInvoice && !enableVoucher) {
      throw new HttpError(400, "Vui lòng chọn ít nhất một loại áp dụng (Sản phẩm, Hóa đơn hoặc Voucher).");
    }

    await validatePromotionEconomics(payload);

    let finalCode = "";
    if (code && String(code).trim()) {
      finalCode = String(code).trim().toUpperCase().replace(/\s+/g, "");
      const { data: dupCheck } = await db.from("discounts")
        .select("discount_id,name,is_active")
        .ilike("code", finalCode)
        .limit(1);
      if (dupCheck && dupCheck.length > 0) {
        throw new HttpError(400, `Mã khuyến mãi "${finalCode}" đã tồn tại trên hệ thống (thuộc chương trình: "${dupCheck[0].name}"). Vui lòng chọn mã khác!`);
      }
    } else {
      const ruleCount = [enableProduct, enableInvoice, enableVoucher].filter(Boolean).length;
      let baseCode = "";
      if (ruleCount > 1) baseCode = "COMBO" + Math.round(Number(productDiscount ?? voucherDiscount ?? discount ?? 10));
      else if (enableProduct) baseCode = "SP" + (productId || (categoryId ? "CAT" + categoryId : "SALE")) + "_" + Math.round(Number(productDiscount ?? discount ?? 10));
      else if (enableInvoice) baseCode = "BILL" + Math.round(Number(minInvoiceAmount || 10000000) / 1000000) + "M";
      else baseCode = "VOUCHER" + Math.round(Number(voucherDiscount ?? discount ?? 10));

      let candidate = baseCode;
      let counter = 1;
      while (true) {
        const { data: exist } = await db.from("discounts").select("discount_id").ilike("code", candidate).limit(1);
        if (!exist || exist.length === 0) {
          finalCode = candidate;
          break;
        }
        counter++;
        candidate = `${baseCode}_${counter}`;
      }
    }

    const activeFlag =
      isActive !== undefined
        ? Boolean(isActive)
        : status !== undefined
          ? (status === "Hoạt động" || status === "Kích hoạt")
          : true;

    let disc;
    try {
      const cleanBegin = (payload.beginDateTime || beginDate || new Date().toISOString()).slice(0, 10);
      const cleanEnd = (payload.endDateTime || endDate) ? String(payload.endDateTime || endDate).slice(0, 10) : null;
      disc = one(must(await db.from("discounts").insert({
        name: String(name).trim(),
        code: finalCode,
        begin_date: cleanBegin,
        end_date: cleanEnd,
        is_active: activeFlag,
      }).select("discount_id")));
    } catch (err) {
      if (err.message && err.message.includes("discounts_code_key")) {
        throw new HttpError(400, `Mã khuyến mãi "${finalCode}" đã được sử dụng. Vui lòng chọn mã khác!`);
      }
      throw err;
    }

    await savePromotionRules(disc.discount_id, name, payload, 0);
    await savePromotionMetaConfig(disc.discount_id, payload);

    broadcastRealtime("PROMOTION_CHANGED", { action: "created", id: disc.discount_id });
    res.status(201).json({ id: disc.discount_id, code: finalCode, ok: true });
  }));

  router.put("/promotions/:id", guardFor("promotions"), wrap(async (req, res) => {
    const id = Number(req.params.id);
    const payload = req.body || {};
    const {
      name,
      code,
      description,
      discount,
      status,
      isActive,
      beginDate,
      endDate,
      minInvoiceAmount,
      hasProduct,
      hasInvoice,
      hasVoucher,
    } = payload;

    const isFullRuleEdit =
      hasProduct !== undefined || hasInvoice !== undefined || hasVoucher !== undefined;

    if (isFullRuleEdit) {
      await validatePromotionEconomics(payload);
    }

    const updates = {};
    if (name) updates.name = String(name).trim();
    if (code) {
      const cleanCode = String(code).trim().toUpperCase().replace(/\s+/g, "");
      const { data: dupCheck } = await db.from("discounts")
        .select("discount_id,name")
        .ilike("code", cleanCode)
        .neq("discount_id", id)
        .limit(1);
      if (dupCheck && dupCheck.length > 0) {
        throw new HttpError(400, `Mã khuyến mãi "${cleanCode}" đã trùng với chương trình: "${dupCheck[0].name}". Vui lòng chọn mã khác!`);
      }
      updates.code = cleanCode;
    }
    if (payload.beginDateTime !== undefined || beginDate !== undefined) {
      const rawBegin = payload.beginDateTime || beginDate;
      updates.begin_date = rawBegin ? String(rawBegin).slice(0, 10) : null;
    }
    if (payload.endDateTime !== undefined || endDate !== undefined) {
      const rawEnd = payload.endDateTime || endDate;
      updates.end_date = rawEnd ? String(rawEnd).slice(0, 10) : null;
    }
    if (isActive !== undefined) {
      updates.is_active = Boolean(isActive);
    } else if (status !== undefined) {
      updates.is_active = status === "Hoạt động" || status === "Kích hoạt";
    }
    updates.updated_at = new Date().toISOString();

    try {
      must(await db.from("discounts").update(updates).eq("discount_id", id));
    } catch (err) {
      if (err.message && err.message.includes("discounts_code_key")) {
        throw new HttpError(400, `Mã khuyến mãi "${updates.code}" đã được sử dụng. Vui lòng chọn mã khác!`);
      }
      throw err;
    }

    // Nếu gửi đầy đủ cấu hình đa quy tắc (hasProduct/hasInvoice/hasVoucher) thì cập nhật lại quy tắc & metadata
    if (isFullRuleEdit || description !== undefined || payload.beginDateTime !== undefined || payload.endDateTime !== undefined) {
      await savePromotionMetaConfig(id, payload);
    }

    if (isFullRuleEdit) {
      const { data: existingV } = await db
        .from("discount_by_voucher")
        .select("times_used")
        .eq("discount_id", id)
        .limit(1);
      const prevTimesUsed = existingV?.[0]?.times_used || 0;

      await db.from("discount_by_product").delete().eq("discount_id", id);
      await db.from("discount_by_invoice").delete().eq("discount_id", id);
      await db.from("discount_by_voucher").delete().eq("discount_id", id);

      await savePromotionRules(id, name || "Chương trình ưu đãi", payload, prevTimesUsed);
    } else if (discount !== undefined) {
      // Tương thích ngược nếu chỉ cập nhật mức giảm đơn giản
      try {
        await db.from("discount_by_voucher").update({ discount_percentage: Number(discount) }).eq("discount_id", id);
      } catch { }
      try {
        await db.from("discount_by_product").update({ discount_percentage: Number(discount) }).eq("discount_id", id);
      } catch { }
      try {
        const invUpdates = { discount_percentage: Number(discount) };
        if (minInvoiceAmount !== undefined) invUpdates.min_total_price = Number(minInvoiceAmount);
        await db.from("discount_by_invoice").update(invUpdates).eq("discount_id", id);
      } catch { }
    }

    broadcastRealtime("PROMOTION_CHANGED", { action: "updated", id });
    res.json({ ok: true });
  }));

  router.post("/promotions/:id/issue-voucher", guardFor("promotions"), wrap(async (req, res) => {
    const id = Number(req.params.id);
    const rawIds = Array.isArray(req.body?.customerIds) ? req.body.customerIds : [];
    const customerIds = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
    if (!customerIds.length) {
      throw new HttpError(400, "Vui lòng chọn ít nhất 1 khách hàng để phát voucher.");
    }

    const disc = one(must(await db.from("discounts").select("discount_id,name,code").eq("discount_id", id).limit(1)));
    if (!disc) throw new HttpError(404, "Không tìm thấy chương trình khuyến mãi.");

    const { data: users } = await db
      .from("users")
      .select("id,first_name,last_name,email")
      .in("id", customerIds);

    const meta = readPromoMeta();
    const entry = meta[String(id)] || {};
    const existingGrants = Array.isArray(entry.voucherGrants) ? entry.voucherGrants : [];
    const existingSet = new Set(existingGrants.map((g) => String(g.customerId)));

    const nowIso = new Date().toISOString();
    let addedCount = 0;
    (users || []).forEach((u) => {
      const uid = String(u.id);
      if (!existingSet.has(uid)) {
        existingGrants.unshift({
          customerId: uid,
          name: fullName(u) || u.email || "Khách hàng",
          email: u.email || "",
          issuedAt: nowIso,
        });
        existingSet.add(uid);
        addedCount++;
      }
    });

    meta[String(id)] = { ...entry, voucherGrants: existingGrants };
    writePromoMeta(meta);

    broadcastRealtime("PROMOTION_CHANGED", { action: "voucher_issued", id });
    res.json({ ok: true, addedCount, totalIssued: existingGrants.length });
  }));

    router.delete("/promotions/:id", guardFor("promotions"), wrap(async (req, res) => {
    const id = Number(req.params.id);
    const used = must(await db.from("orders").select("order_id").eq("discount_id", id).limit(1));

    // Đã có đơn dùng: giữ lại để không mất lịch sử. Chỉ ngưng.
    if (used.length > 0) {
      must(await db.from("discounts").update({ is_active: false, updated_at: new Date().toISOString() }).eq("discount_id", id));
      broadcastRealtime("PROMOTION_CHANGED", { action: "paused", id });
      return res.json({
        ok: true,
        softDeleted: true,
        message: "Chương trình đã có đơn hàng sử dụng. Chỉ ngưng áp dụng, không xóa.",
      });
    }

    must(await db.from("discount_by_product").delete().eq("discount_id", id));
    must(await db.from("discount_by_invoice").delete().eq("discount_id", id));
    must(await db.from("discount_by_voucher").delete().eq("discount_id", id));
    must(await db.from("discounts").delete().eq("discount_id", id));

    const meta = readPromoMeta();
    delete meta[String(id)];
    writePromoMeta(meta);

    broadcastRealtime("PROMOTION_CHANGED", { action: "deleted", id });
    res.json({ ok: true, softDeleted: false, message: "Đã xóa chương trình khuyến mãi." });
  }));

  router.get("/orders", guardFor("orders"), wrap(async (req, res) => {
    const [orders, invoicesRes, usersRes] = await Promise.all([
      db.from("orders")
        .select("order_id,cus_name,cus_phone,address,status,shipping_fee,discount_amount,total_amount,order_date,order_items(order_item_id,product_name,quantity,unit_price,subtotal),payments(method,status)")
        .order("order_date", { ascending: false }),
      safeQuery(db.from("invoices").select("invoice_id,order_id,employee_id")),
      safeQuery(db.from("users").select("id,first_name,last_name,email,roles")),
    ]);
    const orderRows = must(orders);
    const invByOrderId = new Map();
    (invoicesRes.data || []).forEach((inv) => {
      if (inv.order_id != null && !invByOrderId.has(inv.order_id)) {
        invByOrderId.set(inv.order_id, inv);
      }
    });
    const userNameById = new Map();
    const userRolesById = new Map();
    (usersRes.data || []).forEach((u) => {
      userNameById.set(String(u.id), fullName(u) || u.email || "Admin");
      userRolesById.set(String(u.id), Array.isArray(u.roles) ? u.roles : []);
    });
    const orderHandlers = readOrderHandlers();
    const isCallerAdmin = (req.adminUser?.roles || []).includes("ADMIN");
    const callerId = String(req.adminUser?.id || "");

    const STATUS_MAP = {
      pending: "Đang chờ duyệt",
      processing: "Đã xác nhận",
      shipped: "Đang giao hàng",
      delivered: "Đã giao thành công",
      cancelled: "Đã hủy",
      returned: "Đã hoàn hàng",
    };

    const orderList = orderRows.map((o) => {
      const itemsSub = (o.order_items || []).reduce((s, it) => s + Number(it.subtotal || 0), 0);
      const disc = Number(o.discount_amount || 0);
      const taxable = Math.max(0, itemsSub - disc);
      const vat = Math.round((taxable * VAT_RATE) / 100);
      const shipping = Number(o.shipping_fee || 0);
      const total = Number(o.total_amount || 0);
      const pay = one(o.payments) || null;
      const inv = invByOrderId.get(o.order_id) || null;
      const handler = orderHandlers[String(o.order_id)] || null;
      const isOnlineTransfer = Boolean(pay && pay.method && pay.method !== "cod");

      let handlerEmployeeId = null;
      let isAdminOwned = false;
      let invoiceEmployeeName = "Chưa xuất hóa đơn";

      if (isOnlineTransfer) {
        isAdminOwned = true;
        invoiceEmployeeName = "Admin";
      } else if (handler) {
        isAdminOwned = Boolean(handler.isAdmin);
        handlerEmployeeId = handler.employeeId || null;
        invoiceEmployeeName = isAdminOwned
          ? "Admin"
          : (userNameById.get(String(handler.employeeId)) || handler.employeeName || "Admin");
      } else if (inv) {
        handlerEmployeeId = inv.employee_id || null;
        const empRoles = userRolesById.get(String(inv.employee_id || "")) || [];
        isAdminOwned = !inv.employee_id || empRoles.includes("ADMIN");
        invoiceEmployeeName = isAdminOwned
          ? "Admin"
          : (userNameById.get(String(inv.employee_id)) || "Admin");
      }

      let canUpdate = true;
      if (!isCallerAdmin) {
        if (isAdminOwned) {
          canUpdate = false;
        } else if (handlerEmployeeId && String(handlerEmployeeId) !== callerId) {
          canUpdate = false;
        } else if (!handlerEmployeeId && o.status !== "pending") {
          canUpdate = false;
        }
      }

      return {
        id: o.order_id,
        code: `#${o.order_id}`,
        customer: o.cus_name || "Khách hàng",
        phone: o.cus_phone || "",
        address: o.address || "",
        total: total,
        subtotal: itemsSub,
        discountAmount: disc,
        vatAmount: vat,
        shippingFee: shipping,
        rawStatus: o.status,
        status: STATUS_MAP[o.status] || o.status,
        date: o.order_date,
        items: o.order_items || [],
        payment: pay,
        invoiceEmployeeId: handlerEmployeeId,
        invoiceEmployeeName,
        isAdminOwned,
        canUpdate,
      };
    });

    const now = new Date();
    const isTodayOrder = (d) => {
      if (!d) return false;
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return false;
      return (
        dt.getDate() === now.getDate() &&
        dt.getMonth() === now.getMonth() &&
        dt.getFullYear() === now.getFullYear()
      );
    };
    orderList.sort((a, b) => {
      const aToday = isTodayOrder(a.date);
      const bToday = isTodayOrder(b.date);
      if (aToday !== bToday) return aToday ? -1 : 1;
      const timeDiff = new Date(b.date || 0) - new Date(a.date || 0);
      if (timeDiff !== 0) return timeDiff;
      return Number(b.id || 0) - Number(a.id || 0);
    });

    res.json(orderList);
  }));

  router.get("/orders/:id", guardFor("orders"), wrap(async (req, res) => {
    const { id } = req.params;
    const order = one(must(await db.from("orders")
      .select("*,order_items(*),payments(*),discounts(name,code)")
      .eq("order_id", id).limit(1)));
    if (!order) throw new HttpError(404, "Không tìm thấy đơn hàng.");
    res.json(order);
  }));

  router.put("/orders/:id/status", guardFor("orders"), wrap(async (req, res) => {
    const { id } = req.params;
    const { status } = req.body || {};

    const STATUS_REVERSE = {
      "Đang chờ duyệt": "pending",
      "Đã xác nhận": "processing",
      "Đang giao hàng": "shipped",
      "Đã giao thành công": "delivered",
      "Đã hủy": "cancelled",
      "Đã hoàn hàng": "returned",
      "Đang xử lý": "pending",
      "Đang giao": "shipped",
      "Đã giao": "delivered",
      pending: "pending",
      processing: "processing",
      shipped: "shipped",
      delivered: "delivered",
      cancelled: "cancelled",
      returned: "returned",
    };

    const STATUS_VN = {
      pending: "Đang chờ duyệt",
      processing: "Đã xác nhận",
      shipped: "Đang giao hàng",
      delivered: "Đã giao thành công",
      cancelled: "Đã hủy",
      returned: "Đã hoàn hàng",
    };

    const targetDbStatus = STATUS_REVERSE[status] || "processing";

    // 1. Lấy thông tin đơn hàng hiện tại
    const currentOrder = one(must(await db.from("orders")
      .select("*,order_items(*)")
      .eq("order_id", id).limit(1)));
    if (!currentOrder) throw new HttpError(404, "Không tìm thấy đơn hàng.");

    const currentDbStatus = currentOrder.status;

    // 1b. Kiểm tra quyền sở hữu cập nhật đơn hàng của nhân viên
    const [existingInvRes, payRes] = await Promise.all([
      db.from("invoices").select("invoice_id,employee_id").eq("order_id", id).limit(1),
      db.from("payments").select("method").eq("order_id", id).limit(1),
    ]);
    const existingInv = one(must(existingInvRes));
    const payRow = one(must(payRes));
    const isOnlineTransfer = Boolean(payRow && payRow.method && payRow.method !== "cod");
    const isCallerAdmin = (req.adminUser?.roles || []).includes("ADMIN");
    const callerId = String(req.adminUser?.id || "");
    const orderHandlers = readOrderHandlers();
    const existingHandler = orderHandlers[String(id)] || null;

    if (!isCallerAdmin) {
      if (isOnlineTransfer || existingHandler?.isAdmin) {
        throw new HttpError(403, "Đơn hàng do Admin xuất hóa đơn, nhân viên không được phép cập nhật.");
      }
      if (existingHandler && existingHandler.employeeId && String(existingHandler.employeeId) !== callerId) {
        throw new HttpError(403, "Đơn hàng này đã được nhân viên khác xác nhận và phụ trách.");
      }
      if (!existingHandler && existingInv && existingInv.employee_id && String(existingInv.employee_id) !== callerId) {
        throw new HttpError(403, "Đơn hàng này đã thuộc nhân viên khác phụ trách.");
      }
      if (!existingHandler && currentDbStatus !== "pending") {
        throw new HttpError(403, "Nhân viên chỉ được cập nhật đơn chưa xác nhận hoặc đơn do chính mình phụ trách.");
      }
    }

    // 2. Kiểm tra quy tắc chuyển trạng thái (Finite State Machine)
    const ALLOWED_TRANSITIONS = {
      pending: ["processing", "cancelled"],
      processing: ["shipped", "cancelled"],
      shipped: ["delivered", "returned"],
      delivered: ["returned"],
      cancelled: [],
      returned: [],
    };

    if (currentDbStatus !== targetDbStatus) {
      const allowed = ALLOWED_TRANSITIONS[currentDbStatus] || [];
      if (!allowed.includes(targetDbStatus)) {
        throw new HttpError(400, `Không thể chuyển trạng thái từ "${STATUS_VN[currentDbStatus] || currentDbStatus}" sang "${STATUS_VN[targetDbStatus] || targetDbStatus}".`);
      }
    }

    // 3. Cập nhật trạng thái đơn hàng
    must(await db.from("orders").update({
      status: targetDbStatus,
      updated_at: new Date().toISOString()
    }).eq("order_id", id));

    // 3b. Ghi nhận nhân viên xác nhận đơn COD (chưa tạo hóa đơn / chưa tính doanh thu cho đến bước Đã giao thành công)
    let activeHandler = existingHandler;
    if (!isOnlineTransfer && !activeHandler && ["processing", "shipped", "delivered"].includes(targetDbStatus)) {
      const callerName = isCallerAdmin
        ? "Admin"
        : (fullName(req.adminUser) || req.adminUser?.email || "Nhân viên");
      activeHandler = {
        employeeId: req.adminUser?.id || null,
        employeeName: callerName,
        isAdmin: isCallerAdmin,
        assignedAt: new Date().toISOString(),
      };
      orderHandlers[String(id)] = activeHandler;
      writeOrderHandlers(orderHandlers);
    }

    // 4. delivered: tạo hóa đơn (nếu chưa có) + chốt thanh toán + lưu employee_id người xuất hóa đơn COD vào DB để tính doanh thu báo cáo
    if (targetDbStatus === "delivered") {
      const isCodOrder = !isOnlineTransfer;
      const issuerEmployeeId = isCodOrder
        ? (activeHandler?.isAdmin ? null : (activeHandler?.employeeId || (isCallerAdmin ? null : req.adminUser?.id || null)))
        : null;

      if (!existingInv) {
        const itemsSub = (currentOrder.order_items || []).reduce((s, it) => s + Number(it.subtotal || 0), 0);
        const disc = Number(currentOrder.discount_amount || 0);
        const taxable = Math.max(0, itemsSub - disc);
        const vat = Math.round((taxable * VAT_RATE) / 100);
        const inv = one(must(await db.from("invoices").insert({
          order_id: currentOrder.order_id,
          customer_id: currentOrder.customer_id || null,
          employee_id: issuerEmployeeId,
          buyer_name: currentOrder.cus_name,
          buyer_phone: currentOrder.cus_phone,
          buyer_address: currentOrder.address,
          vat_rate: VAT_RATE,
          vat_amount: vat,
          discount_amount: disc,
          total_price: Number(currentOrder.total_amount),
          invoice_date: new Date().toISOString(),
        }).select("invoice_id")));

        if (currentOrder.order_items?.length) {
          must(await db.from("invoice_detail").insert(currentOrder.order_items.map((it) => ({
            invoice_id: inv.invoice_id,
            variant_id: it.variant_id,
            product_name: it.product_name,
            quantity: it.quantity,
            unit_price: it.unit_price,
            subtotal: it.subtotal,
          }))));
        }

        broadcastRealtime("INVOICE_CHANGED", { id: inv.invoice_id, orderId: currentOrder.order_id });
      } else if (isCodOrder && !existingInv.employee_id && issuerEmployeeId) {
        await db.from("invoices")
          .update({ employee_id: issuerEmployeeId })
          .eq("invoice_id", existingInv.invoice_id);
        broadcastRealtime("INVOICE_CHANGED", { id: existingInv.invoice_id, orderId: currentOrder.order_id });
      }

      // Luôn chốt thanh toán, kể cả khi hóa đơn đã tồn tại
      must(await db.from("payments").update({ status: "completed" }).eq("order_id", id));
    }

    // 5. Thanh toán theo trạng thái còn lại
    if (targetDbStatus === "returned") {
      await db.from("payments").update({ status: "refunded" }).eq("order_id", id);
    } else if (targetDbStatus === "cancelled") {
      await db.from("payments").update({ status: "cancelled" }).eq("order_id", id);
    }

    // 6. Khi đơn bị Hủy (cancelled) hoặc Hoàn hàng (returned): Tự động hoàn tồn kho cho từng sản phẩm
    if ((targetDbStatus === "cancelled" || targetDbStatus === "returned") &&
      currentDbStatus !== "cancelled" && currentDbStatus !== "returned") {
      if (currentOrder.order_items && currentOrder.order_items.length > 0) {
        for (const it of currentOrder.order_items) {
          if (it.variant_id && it.quantity > 0) {
            const v = one(must(await db.from("product_variants").select("stock_quantity").eq("variant_id", it.variant_id).limit(1)));
            if (v) {
              const newStock = Number(v.stock_quantity || 0) + Number(it.quantity);
              await db.from("product_variants").update({ stock_quantity: newStock }).eq("variant_id", it.variant_id);
            }
          }
        }
      }
    }

    // 7. Admin / Nhân viên hủy đơn: hoàn lượt voucher và reset lượt dùng voucher phát riêng cho tài khoản thành 0
    if (targetDbStatus === "cancelled" && currentDbStatus !== "cancelled" && currentOrder.discount_id) {
      const vRow = one(must(await db.from("discount_by_voucher")
        .select("times_used").eq("discount_id", currentOrder.discount_id).limit(1)));
      if (vRow && Number(vRow.times_used) > 0) {
        must(await db.from("discount_by_voucher")
          .update({ times_used: Number(vRow.times_used) - 1 })
          .eq("discount_id", currentOrder.discount_id));
      }
      if (currentOrder.customer_id) {
        const wasReset = resetIssuedVoucherUsage(currentOrder.discount_id, currentOrder.customer_id);
        if (wasReset) {
          broadcastRealtime("PROMOTION_CHANGED", { action: "voucher_reset", id: currentOrder.discount_id });
        }
      }
    }

    broadcastRealtime("ORDER_STATUS_CHANGED", {
      orderId: Number(id),
      status: targetDbStatus,
      statusLabel: STATUS_VN[targetDbStatus] || targetDbStatus,
    });

    res.json({
      ok: true,
      status: targetDbStatus,
      statusLabel: STATUS_VN[targetDbStatus] || targetDbStatus,
      message: `Cập nhật đơn hàng sang "${STATUS_VN[targetDbStatus]}" thành công.`
    });
  }));

  // ---------- 8. QUẢN LÝ NHẬP HÀNG ----------
  router.get("/receipts", guardFor("stock"), wrap(async (_req, res) => {
    const receipts = must(await db.from("goods_receipt")
      .select("gr_id,sup_id,receipt_date,total_amount,note,status,suppliers(name),gr_details(gr_detail_id,quantity,unit_cost,subtotal,variant_id,product_variants(pro_id,material,gemstone,size,products(name)))")
      .order("receipt_date", { ascending: false }));

    const receiptStatusLabels = {
      pending: "Chờ nhập kho",
      received: "Đã nhập kho",
    };

    res.json(receipts.map((r) => {
      const details = r.gr_details || [];
      const productNames = [...new Set(details
        .map((d) => d.product_variants?.products?.name)
        .filter(Boolean))];
      const totalQty = details.reduce((sum, d) => sum + (Number(d.quantity) || 0), 0);
      const productName = productNames.length > 0 ? productNames.join(", ") : "Sản phẩm";
      const storedStatus = r.status || "received";
      const status = storedStatus === "approved" ? "pending" : storedStatus;

      return {
        id: r.gr_id,
        code: `PO-${String(r.gr_id).padStart(5, "0")}`,
        supplier: r.suppliers?.name || "Nhà cung cấp",
        supplierId: r.sup_id,
        productName,
        productId: details[0]?.product_variants?.pro_id || null,
        totalAmount: Number(r.total_amount || 0),
        quantity: totalQty || 1,
        date: r.receipt_date,
        note: r.note || "",
        rawStatus: status,
        status: receiptStatusLabels[status] || status,
        items: details.map((detail) => ({
          id: detail.gr_detail_id,
          productId: detail.product_variants?.pro_id || null,
          productName: detail.product_variants?.products?.name || "Sản phẩm",
          productType: [
            detail.product_variants?.material,
            detail.product_variants?.gemstone,
            detail.product_variants?.size != null
              ? `Size ${detail.product_variants.size}`
              : null,
          ].filter(Boolean).join(" · "),
          quantity: Number(detail.quantity || 0),
          unitCost: Number(detail.unit_cost || 0),
          subtotal: Number(detail.subtotal || 0),
          variantId: detail.variant_id,
        })),
      };
    }));
  }));

  router.post("/receipts", guardFor("stock"), wrap(async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const fallbackItem = req.body && (req.body.productId || req.body.quantity || req.body.amount)
      ? [{ productId: req.body.productId, quantity: req.body.quantity, unitCost: Number(req.body.amount || 0) / Math.max(Number(req.body.quantity || 1), 1) }]
      : [];
    const itemList = rawItems.length ? rawItems : fallbackItem;
    const { supplierId, supplierName, note, date } = req.body || {};
    let supId = supplierId ? Number(supplierId) : null;

    if (!itemList.length) {
      throw new HttpError(400, "Vui lòng chọn ít nhất một mặt hàng và nhập số lượng hợp lệ.");
    }

    if (!supId && supplierName) {
      const sup = one(must(await db.from("suppliers")
        .select("sup_id")
        .ilike("name", `%${String(supplierName).trim()}%`)
        .eq("is_active", true)
        .limit(1)));
      supId = sup?.sup_id || null;
    }
    if (!Number.isInteger(supId) || supId <= 0) {
      throw new HttpError(400, "Vui lòng chọn nhà cung cấp đang hợp tác.");
    }

    const activeSupplier = one(must(await db.from("suppliers")
      .select("sup_id")
      .eq("sup_id", supId)
      .eq("is_active", true)
      .limit(1)));
    if (!activeSupplier) {
      throw new HttpError(400, "Nhà cung cấp đã ngừng hợp tác hoặc không tồn tại. Vui lòng chọn nhà cung cấp khác.");
    }

    const normalizedItems = itemList.map((it) => ({
      isNew: it.isNew === true,
      productId: it.isNew === true ? null : Number(it.productId),
      variantId: it.isNew === true ? null : (it.variantId ? Number(it.variantId) : null),
      productName: String(it.productName || "").trim(),
      productType: String(it.productType || "").trim(),
      categoryId: Number(it.categoryId),
      quantity: Number(it.quantity || 0),
      unitCost: Number(it.unitCost ?? it.amount ?? 0),
    }));

    if (!normalizedItems.length || normalizedItems.some((it) =>
      (it.isNew
        ? !it.productName || !Number.isInteger(it.categoryId) || it.categoryId <= 0
        : !Number.isInteger(it.productId) || it.productId <= 0) ||
      !Number.isInteger(it.quantity) || it.quantity <= 0 ||
      !Number.isFinite(it.unitCost) || it.unitCost < 0
    )) {
      throw new HttpError(400, "Dữ liệu mặt hàng nhập không hợp lệ.");
    }

    const newProductGroups = new Map();
    normalizedItems
      .filter((item) => item.isNew)
      .forEach((item) => {
        const key = item.productName.toLocaleLowerCase();
        const group = newProductGroups.get(key) || {
          name: item.productName,
          categoryId: item.categoryId,
          items: [],
        };
        if (group.categoryId !== item.categoryId) {
          throw new HttpError(400, "Các loại của cùng một sản phẩm phải thuộc cùng danh mục.");
        }
        group.items.push(item);
        newProductGroups.set(key, group);
      });

    for (const group of newProductGroups.values()) {
      const types = group.items.map((item) => item.productType.toLocaleLowerCase());
      if (
        (types.length > 1 && types.some((type) => !type)) ||
        new Set(types).size !== types.length
      ) {
        throw new HttpError(400, "Các loại của cùng một sản phẩm phải có tên khác nhau. Nếu có nhiều loại, vui lòng nhập tên cho từng loại.");
      }
    }

    const newProductNames = [...newProductGroups.values()].map((group) => group.name);
    if (newProductNames.length) {
      const existingProducts = must(await db.from("products")
        .select("name")
        .in("name", newProductNames));
      const existingNames = new Set(
        existingProducts.map((product) => String(product.name || "").toLowerCase()),
      );
      if (newProductNames.some((name) => existingNames.has(name.toLowerCase()))) {
        throw new HttpError(409, "Tên sản phẩm đã tồn tại. Vui lòng chọn sản phẩm đó ở mục thêm loại sản phẩm.");
      }
    }

    const itemsWithVariants = [];
    const newProductIds = new Map();
    for (const item of normalizedItems) {
      let productId = item.productId;
      let variant;

      if (item.isNew) {
        const initialPrice = item.unitCost > 0 ? Math.round(item.unitCost) : 1;
        const productKey = item.productName.toLocaleLowerCase();
        productId = newProductIds.get(productKey);
        let isFirstVariant = false;
        if (!productId) {
          const category = one(must(await db.from("categories")
            .select("cat_id")
            .eq("cat_id", item.categoryId)
            .limit(1)));
          if (!category) {
            throw new HttpError(400, "Danh mục sản phẩm không tồn tại.");
          }

          const product = one(must(await db.from("products").insert({
            name: item.productName,
            cat_id: category.cat_id,
            base_price: initialPrice,
            description: DRAFT_RECEIPT_MARKER,
            is_active: false,
          }).select("pro_id")));
          productId = product.pro_id;
          isFirstVariant = true;
        }
        try {
          variant = one(must(await db.from("product_variants").insert({
            pro_id: productId,
            price: initialPrice,
            stock_quantity: 0,
            material: item.productType || null,
            gemstone: null,
            is_active: true,
          }).select("variant_id,pro_id")));
          if (isFirstVariant) newProductIds.set(productKey, productId);
        } catch (variantErr) {
          if (isFirstVariant) {
            await db.from("products").delete().eq("pro_id", productId);
          }
          throw variantErr;
        }
      } else {
        if (Number.isInteger(item.variantId) && item.variantId > 0) {
          const matchedVariants = must(await db.from("product_variants")
            .select("variant_id,pro_id")
            .eq("pro_id", item.productId)
            .eq("variant_id", item.variantId)
            .limit(1));
          variant = one(matchedVariants);
        }
        if (!variant) {
          const variants = must(await db.from("product_variants")
            .select("variant_id,pro_id")
            .eq("pro_id", item.productId)
            .order("variant_id")
            .limit(1));
          variant = one(variants);
        }
      }

      if (!variant) {
        throw new HttpError(400, `Sản phẩm #${productId} chưa có biến thể để nhập kho.`);
      }

      itemsWithVariants.push({
        ...item,
        productId,
        unitCost: item.unitCost,
        variantId: variant.variant_id,
      });
    }

    const totalAmt = Math.round(itemsWithVariants.reduce((sum, it) => sum + (it.quantity * it.unitCost), 0));

    const gr = one(must(await db.from("goods_receipt").insert({
      sup_id: supId,
      total_amount: totalAmt,
      note: note || `Nhập kho ngày ${date || new Date().toISOString().split("T")[0]}`,
      receipt_date: date ? new Date(date).toISOString() : new Date().toISOString(),
      status: "pending",
    }).select("gr_id")));

    must(await db.from("gr_details").insert(itemsWithVariants.map((item) => ({
      gr_id: gr.gr_id,
      variant_id: item.variantId,
      quantity: item.quantity,
      unit_cost: item.unitCost,
      subtotal: Math.round(item.quantity * item.unitCost),
    }))));

    res.status(201).json({
      id: gr.gr_id,
      ok: true,
      totalAmount: totalAmt,
      itemCount: itemsWithVariants.length,
      status: "pending",
    });
  }));

  router.patch("/receipts/:id/status", guardFor("stock"), wrap(async (req, res) => {
    const receiptId = Number(req.params.id);
    const targetStatus = String(req.body?.status || "");
    if (!Number.isInteger(receiptId) || receiptId <= 0) {
      throw new HttpError(400, "Mã phiếu nhập không hợp lệ.");
    }
    if (targetStatus !== "received") {
      throw new HttpError(400, "Trạng thái phiếu nhập không hợp lệ.");
    }

    const userRoles = req.adminUser?.roles || [];
    if (!req.adminUser) {
      throw new HttpError(401, "Vui lòng đăng nhập quản trị để cập nhật phiếu nhập.");
    }
    if (!userRoles.includes("ADMIN") && !userRoles.includes("WAREHOUSE_STAFF")) {
      throw new HttpError(403, "Bạn không có quyền xác nhận nhập kho.");
    }

    const receipt = one(must(await db.from("goods_receipt")
      .select("gr_id,status")
      .eq("gr_id", receiptId)
      .limit(1)));
    if (!receipt) throw new HttpError(404, "Không tìm thấy phiếu nhập.");

    const transitions = {
      pending: ["received"],
      received: [],
      cancelled: [],
    };
    if (!(transitions[receipt.status] || []).includes(targetStatus)) {
      throw new HttpError(409, "Trạng thái phiếu đã thay đổi hoặc không thể chuyển tiếp.");
    }

    if (targetStatus === "received") {
      const details = must(await db.from("gr_details")
        .select("quantity,variant_id,product_variants(pro_id)")
        .eq("gr_id", receiptId));
      must(await db.rpc("transition_goods_receipt", {
        p_gr_id: receiptId,
        p_target_status: targetStatus,
      }));
      details.forEach((detail) => {
        const variant = detail.product_variants;
        if (variant) {
          broadcastRealtime("STOCK_CHANGED", {
            receiptId,
            productId: variant.pro_id,
            quantity: Number(detail.quantity || 0),
          });
        }
      });
    } else {
      must(await db.rpc("transition_goods_receipt", {
        p_gr_id: receiptId,
        p_target_status: targetStatus,
      }));
    }

    broadcastRealtime("RECEIPT_STATUS_CHANGED", { receiptId, status: targetStatus });
    res.json({ ok: true, id: receiptId, status: targetStatus });
  }));

  // ---------- 9. QUẢN LÝ NHÀ CUNG CẤP ----------
  router.get("/suppliers", guardFor("suppliers"), adminSupplierController.list);

  router.post("/suppliers", guardFor("suppliers"), adminSupplierController.create);

  router.put("/suppliers/:id", guardFor("suppliers"), adminSupplierController.update);

  router.delete("/suppliers/:id", guardFor("suppliers"), adminSupplierController.remove);

  // Deny by default: any admin route that forgot guardFor is still blocked.
  router.use((_req, _res, next) =>
    next(new HttpError(403, "Bạn không có quyền truy cập chức năng này.", "FORBIDDEN_MODULE"))
  );

  return router;
}

module.exports = { createAdminRouter };
