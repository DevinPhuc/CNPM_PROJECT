"use strict";
// Backend Jewels: REST API (Supabase service_role) + phục vụ file tĩnh client/shared.
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { createClient } = require("@supabase/supabase-js");

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET, PORT = 3000 } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !JWT_SECRET) {
  console.error("Thiếu cấu hình: hãy tạo server/.env (xem .env.example) với SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JWT_SECRET.");
  process.exit(1);
}

// Định danh duy nhất cho mỗi lần server khởi động
const SERVER_BOOT_TIME = Date.now();
const SERVER_INSTANCE_ID = `srv_${SERVER_BOOT_TIME}_${Math.random().toString(36).slice(2, 8)}`;

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { handleSseConnection, broadcastRealtime, setServerInstanceId } = require("./realtime");
const {
  readPromoMeta,
  isPromotionActiveNow,
  calcSafeProductUnitDiscount,
  calculatePromotionWaterfall,
  isIssuedVoucher,
  markIssuedVoucherUsed,
} = require("./utils/promoEngine");
setServerInstanceId(SERVER_INSTANCE_ID);

// Khóa chống race condition khi khách gửi nhiều request đặt hàng song song
const activeCheckoutUsers = new Set();
let promoOrderQueue = Promise.resolve();
function withCheckoutLock(uid, fn) {
  const userKey = String(uid || "guest");
  if (activeCheckoutUsers.has(userKey)) {
    return Promise.reject(new HttpError(429, "Đơn hàng của bạn đang được xử lý, vui lòng không bấm đặt hàng nhiều lần."));
  }
  activeCheckoutUsers.add(userKey);
  const run = promoOrderQueue.then(() => fn());
  promoOrderQueue = run.catch(() => {}).finally(() => {
    activeCheckoutUsers.delete(userKey);
  });
  return run;
}
const app = express();
app.use(express.json({ limit: "100kb" }));

// Gửi header X-Server-Instance trong mọi response
app.use((_req, res, next) => {
  res.setHeader("X-Server-Instance", SERVER_INSTANCE_ID);
  next();
});

// Endpoint kiểm tra định danh phiên của server
app.get("/api/server-instance", (_req, res) => {
  res.json({ instanceId: SERVER_INSTANCE_ID, bootTime: SERVER_BOOT_TIME });
});

const SHIPPING_FEE = 30000;
const FREE_SHIPPING_FROM = 10000000;
const PAYMENT_METHODS = ["cod", "bank_transfer", "e_wallet", "credit_card"];

// ---------- tiện ích ----------
class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const must = ({ data, error }) => { if (error) throw new HttpError(500, error.message); return data; };
const one = (x) => (Array.isArray(x) ? x[0] : x) || null;

function splitName(full) {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  const first = parts.pop() || "";
  return { first_name: first, last_name: parts.join(" ") };
}
const fullName = (u) => `${u.last_name || ""} ${u.first_name || ""}`.trim();
const signToken = (id) => jwt.sign({ sub: id }, JWT_SECRET, { expiresIn: "7d" });

const auth = wrap(async (req, _res, next) => {
  const header = req.headers.authorization || "";
  let payload;
  try {
    payload = jwt.verify(header.replace(/^Bearer /, ""), JWT_SECRET);
    req.uid = payload.sub;
  } catch (err) {
    if (err.status === 401) throw err;
    throw new HttpError(401, "Vui lòng đăng nhập.");
  }
  const user = one(must(await db.from("users").select("id,is_active").eq("id", req.uid).limit(1)));
  if (!user || !user.is_active) {
    const err = new HttpError(403, "Tài khoản không còn hiệu lực");
    err.isLocked = true;
    throw err;
  }
  next();
});

function normalizeAdultDob(dobStr) {
  if (!dobStr) return null;
  const m = String(dobStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const maxYear = new Date().getFullYear() - 18;
  let year = parseInt(m[1], 10);
  if (year > maxYear) year = maxYear;
  if (year < 1900) year = 1900;
  return `${String(year).padStart(4, "0")}-${m[2]}-${m[3]}`;
}

async function publicUser(id) {
  const user = one(must(await db.from("users").select("id,email,first_name,last_name,phone,is_active,roles").eq("id", id).limit(1)));
  if (!user || !user.is_active) throw new HttpError(401, "Tài khoản không tồn tại hoặc đã bị khóa.");
  const customer = one(must(await db.from("customers").select("dob").eq("user_id", id).limit(1)));
  return { id: user.id, email: user.email, name: fullName(user), phone: user.phone, dob: normalizeAdultDob(customer?.dob) };
}

// ---------- xác thực ----------
app.post("/api/auth/register", wrap(async (req, res) => {
  const { name, email, password, phone } = req.body || {};
  const mail = String(email || "").trim().toLowerCase();
  if (!mail || !/^[a-zA-Z0-9._%+-]+@gmail\.com$/.test(mail)) {
    throw new HttpError(400, "Email đăng ký phải có đầy đủ cú pháp @gmail.com sau cùng (ví dụ: example@gmail.com).");
  }
  if (String(password || "").length < 8) throw new HttpError(400, "Mật khẩu tối thiểu 8 ký tự.");
  if (String(name || "").trim().length < 2) throw new HttpError(400, "Vui lòng nhập họ tên.");
  const cleanPhone = String(phone || "").trim().replace(/\D/g, "");
  if (!cleanPhone || !/^\d{10}$/.test(cleanPhone)) throw new HttpError(400, "Số điện thoại đăng ký phải có đúng 10 chữ số.");
  const exists = one(must(await db.from("users").select("id,is_active").ilike("email", mail).limit(1)));
  if (exists) {
    if (!exists.is_active) {
      throw new HttpError(409, "Tài khoản đã bị khóa, liên hệ với nhân viên để được hỗ trợ hoặc sử dụng tên/email khác cho tài khoản");
    }
    throw new HttpError(409, "Tài khoản đã tồn tại");
  }

  const user = one(must(await db.from("users").insert({
    email: mail,
    password_hash: await bcrypt.hash(password, 10),
    roles: ["CUSTOMER"],
    phone: cleanPhone,
    ...splitName(name),
  }).select("id")));
  must(await db.from("customers").insert({ user_id: user.id }));
  res.status(201).json({ token: signToken(user.id), user: await publicUser(user.id) });
}));

app.post("/api/auth/login", wrap(async (req, res) => {
  const mail = String(req.body?.email || "").trim().toLowerCase();
  const user = one(must(await db.from("users").select("id,password_hash,is_active,roles").eq("email", mail).limit(1)));
  if (!user) throw new HttpError(401, "Email hoặc mật khẩu chưa chính xác.");

  // Nếu tài khoản đã bị khóa khi không sử dụng, báo "Tài khoản không tồn tại"
  if (!user.is_active) {
    throw new HttpError(401, "Tài khoản không tồn tại");
  }

  const ok = user.password_hash && (await bcrypt.compare(String(req.body?.password || ""), user.password_hash));
  if (!ok) throw new HttpError(401, "Email hoặc mật khẩu chưa chính xác.");

  if (!user.roles || !user.roles.some((r) => ["CUSTOMER", "SALES_STAFF", "WAREHOUSE_STAFF"].includes(r))) {
    throw new HttpError(
      403,
      "Tài khoản quản trị viên không dùng được trang khách hàng. Hãy đăng nhập tại trang quản trị.",
      "CLIENT_LOGIN_NOT_ALLOWED"
    );
  }
  // đảm bảo có hồ sơ customers (phòng khi user tạo từ nơi khác)
  must(await db.from("customers").upsert({ user_id: user.id }, { onConflict: "user_id", ignoreDuplicates: true }));
  res.json({ token: signToken(user.id), user: await publicUser(user.id) });
}));

app.get("/api/me", auth, wrap(async (req, res) => res.json(await publicUser(req.uid))));

app.put("/api/me", auth, wrap(async (req, res) => {
  const { name, phone, dob } = req.body || {};
  if (String(name || "").trim().length < 2) throw new HttpError(400, "Vui lòng nhập họ tên.");
  const cleanPhone = String(phone || "").trim().replace(/\D/g, "");
  if (phone && !/^\d{10}$/.test(cleanPhone)) {
    throw new HttpError(400, "Số điện thoại phải bao gồm đúng 10 chữ số.");
  }
  if (dob) {
    const maxYear = new Date().getFullYear() - 18;
    const m = String(dob).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    const birthYear = m ? parseInt(m[1], 10) : NaN;
    if (!m || isNaN(birthYear) || birthYear > maxYear || birthYear < 1900) {
      throw new HttpError(400, `Ngày sinh không hợp lệ: Năm sinh phải từ năm ${maxYear} trở về trước (đủ 18 tuổi trở lên).`);
    }
  }
  must(await db.from("users").update({ ...splitName(name), phone: cleanPhone || null }).eq("id", req.uid));
  const cust = one(must(await db.from("customers").select("user_id").eq("user_id", req.uid).limit(1)));
  if (cust) {
    must(await db.from("customers").update({ dob: dob || null }).eq("user_id", req.uid));
  } else {
    must(await db.from("customers").insert({ user_id: req.uid, dob: dob || null }));
  }
  res.json(await publicUser(req.uid));
}));

app.put("/api/me/password", auth, wrap(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (String(newPassword || "").length < 8) throw new HttpError(400, "Mật khẩu mới tối thiểu 8 ký tự.");
  const user = one(must(await db.from("users").select("password_hash").eq("id", req.uid).limit(1)));
  if (!(await bcrypt.compare(String(currentPassword || ""), user.password_hash || ""))) throw new HttpError(400, "Mật khẩu hiện tại chưa đúng.");
  if (String(newPassword || "") === String(currentPassword || "") || (await bcrypt.compare(String(newPassword || ""), user.password_hash || ""))) {
    throw new HttpError(400, "Mật khẩu trùng với mật khẩu hiện tại");
  }
  const hashed = await bcrypt.hash(newPassword, 10);
  must(await db.rpc("app_set_password_hash", { p_user_id: req.uid, p_hash: hashed }));
  res.json({ ok: true });
}));

// ---------- sổ địa chỉ ----------
const addressBody = (b) => {
  const recipient_name = String(b?.recipient_name || "").trim();
  const phone = String(b?.phone || "").trim();
  const address_line = String(b?.address_line || "").trim();
  if (!recipient_name) throw new HttpError(400, "Vui lòng nhập họ và tên người nhận.");
  if (!phone) throw new HttpError(400, "Vui lòng nhập số điện thoại nhận hàng.");
  if (!/^[0-9+\s.-]{3,20}$/.test(phone)) throw new HttpError(400, "Số điện thoại không hợp lệ (ví dụ: 090 123 4567).");
  if (!address_line) throw new HttpError(400, "Vui lòng nhập địa chỉ nhận hàng (số nhà, đường, phường/xã...).");
  return { recipient_name, phone, address_line, is_default: !!b?.is_default };
};
async function clearDefault(uid, exceptId) {
  let q = db.from("customer_addresses").update({ is_default: false }).eq("customer_id", uid);
  if (exceptId) q = q.neq("address_id", exceptId);
  must(await q);
}

app.get("/api/addresses", auth, wrap(async (req, res) => {
  res.json(must(await db.from("customer_addresses").select("*").eq("customer_id", req.uid).order("is_default", { ascending: false }).order("address_id")));
}));

app.post("/api/addresses", auth, wrap(async (req, res) => {
  const body = addressBody(req.body);
  // Đảm bảo tồn tại bản ghi trong customers để tránh lỗi khóa ngoại
  must(await db.from("customers").upsert({ user_id: req.uid }, { onConflict: "user_id", ignoreDuplicates: true }));
  const count = must(await db.from("customer_addresses").select("address_id").eq("customer_id", req.uid)).length;
  if (count === 0) body.is_default = true;
  const row = one(must(await db.from("customer_addresses").insert({ ...body, customer_id: req.uid }).select()));
  if (body.is_default) await clearDefault(req.uid, row.address_id);
  res.status(201).json(row);
}));

app.put("/api/addresses/:id", auth, wrap(async (req, res) => {
  const body = addressBody(req.body);
  const row = one(must(await db.from("customer_addresses").update(body).eq("address_id", req.params.id).eq("customer_id", req.uid).select()));
  if (!row) throw new HttpError(404, "Không tìm thấy địa chỉ.");
  if (body.is_default) await clearDefault(req.uid, row.address_id);
  res.json(row);
}));

app.delete("/api/addresses/:id", auth, wrap(async (req, res) => {
  must(await db.from("customer_addresses").delete().eq("address_id", req.params.id).eq("customer_id", req.uid));
  res.json({ ok: true });
}));

// ---------- danh mục & sản phẩm ----------
let cachedCategories = null;
let cachedCategoriesTime = 0;
const CATEGORIES_CACHE_TTL = 60000; // 60s cache in-memory

app.get("/api/categories", wrap(async (_req, res) => {
  if (cachedCategories && Date.now() - cachedCategoriesTime < CATEGORIES_CACHE_TTL) {
    return res.json(cachedCategories);
  }
  const data = must(await db.from("categories").select("cat_id,name,parent_cat_id").eq("is_active", true).order("cat_id"));
  cachedCategories = data;
  cachedCategoriesTime = Date.now();
  res.json(data);
}));

async function imagesFor(proIds) {
  if (!proIds.length) return {};
  const rows = must(await db.from("product_images").select("pro_id,variant_id,image_url,is_primary").in("pro_id", proIds).order("img_id"));
  const map = {};
  rows.forEach((r) => { (map[r.pro_id] ||= []).push(r); });
  return map;
}
const placeholder = "https://placehold.co/600x600/png?text=Jewels";
const mainImage = (imgs = [], variantId) =>
  (imgs.find((i) => variantId && i.variant_id === variantId) || imgs.find((i) => i.is_primary) || imgs[0])?.image_url || placeholder;

// Lấy các chiết khấu sản phẩm trực tiếp (Flash Sale) đang có hiệu lực theo đúng khung giờ, loại giảm, giảm tối đa và giới hạn lượt dùng
async function getActiveRealtimeProductDiscounts() {
  const nowMs = Date.now();
  try {
    const promoMeta = readPromoMeta();
    const [{ data: activeDiscounts }, { data: activeOrders }] = await Promise.all([
      db.from("discounts")
        .select("discount_id,name,code,begin_date,end_date,is_active,discount_by_product(variant_id,discount_percentage)")
        .eq("is_active", true),
      db.from("orders")
        .select("discount_id")
        .neq("status", "cancelled")
        .neq("status", "returned"),
    ]);

    const usedCountByDiscount = {};
    (activeOrders || []).forEach((o) => {
      if (o.discount_id) usedCountByDiscount[o.discount_id] = (usedCountByDiscount[o.discount_id] || 0) + 1;
    });

    const validDiscounts = (activeDiscounts || []).filter((d) => {
      const metaEntry = promoMeta[String(d.discount_id)] || {};
      if (!isPromotionActiveNow(d, metaEntry, nowMs)) return false;
      const prodLimit = metaEntry?.productConfig?.usageLimit;
      if (prodLimit != null && prodLimit !== "" && (usedCountByDiscount[d.discount_id] || 0) >= Number(prodLimit)) {
        return false;
      }
      return true;
    });

    const variantDiscounts = {};
    validDiscounts.forEach((d) => {
      const metaEntry = promoMeta[String(d.discount_id)] || {};
      const prodCfg = metaEntry.productConfig || {};
      const pRules = [].concat(d.discount_by_product || []).filter(Boolean);
      pRules.forEach((rule) => {
        const discountType = prodCfg.discountType || "percent";
        const discountValue = prodCfg.discountValue != null ? Number(prodCfg.discountValue) : Number(rule.discount_percentage || 0);
        const maxDiscount = prodCfg.maxDiscount != null && prodCfg.maxDiscount !== "" ? Number(prodCfg.maxDiscount) : null;
        if (rule.variant_id && discountValue > 0) {
          const score = discountType === "percent" ? discountValue : 1000000 + discountValue;
          const cur = variantDiscounts[rule.variant_id];
          if (!cur || cur._score < score) {
            variantDiscounts[rule.variant_id] = {
              discountId: d.discount_id,
              discountType,
              discountValue,
              maxDiscount,
              discountPercent: discountType === "percent" ? Math.min(40, discountValue) : 0,
              promoName: d.name,
              code: d.code,
              _score: score,
            };
          }
        }
      });
    });
    return variantDiscounts;
  } catch (err) {
    console.warn("Lỗi lấy khuyến mãi thời gian thực:", err.message);
    return {};
  }
}

app.get("/api/products", wrap(async (req, res) => {
  const { cat, cats: multiCats, q, sort = "new", min, max, prices } = req.query;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const size = Math.min(48, parseInt(req.query.size) || 12);

  let catIds = null;
  const rawCat = multiCats || cat;
  if (rawCat) {
    const rawList = (Array.isArray(rawCat) ? rawCat : String(rawCat).split(",")).map((s) => String(s).trim()).filter(Boolean);
    if (rawList.length) {
      const allCats = must(await db.from("categories").select("cat_id,parent_cat_id").eq("is_active", true));
      const set = new Set();
      rawList.forEach((rc) => {
        allCats.forEach((c) => {
          if (String(c.cat_id) === rc || String(c.parent_cat_id) === rc) {
            set.add(c.cat_id);
          }
        });
      });
      catIds = Array.from(set);
    }
  }
  let query = db.from("products")
    .select("pro_id,cat_id,name,description,base_price,created_at,categories(name),product_variants(variant_id,price,stock_quantity,is_active)", { count: "exact" })
    .eq("is_active", true);
  if (catIds) {
    query = catIds.length ? query.in("cat_id", catIds) : query.in("cat_id", [-1]);
  }
  if (q) query = query.ilike("name", `%${String(q).replace(/[%,]/g, " ")}%`);

  // Hỗ trợ lọc nhiều khoảng giá cùng lúc (prices=0-2000000,10000000-) hoặc đơn lẻ (min/max)
  if (prices) {
    const rangeList = String(prices).split(",").map((s) => s.trim()).filter(Boolean);
    const orConds = [];
    rangeList.forEach((r) => {
      const parts = r.split("-");
      const rMin = parts[0]?.trim();
      const rMax = parts[1]?.trim();
      if (rMin && rMax) {
        orConds.push(`and(base_price.gte.${Number(rMin)},base_price.lte.${Number(rMax)})`);
      } else if (rMin) {
        orConds.push(`base_price.gte.${Number(rMin)}`);
      } else if (rMax) {
        orConds.push(`base_price.lte.${Number(rMax)}`);
      }
    });
    if (orConds.length) {
      query = query.or(orConds.join(","));
    }
  } else {
    if (min) query = query.gte("base_price", Number(min));
    if (max) query = query.lte("base_price", Number(max));
  }
  const order = { new: ["created_at", false], "price-asc": ["base_price", true], "price-desc": ["base_price", false], name: ["name", true] }[sort] || ["created_at", false];
  query = query.order(order[0], { ascending: order[1] });

  const { data: allRows, error, count } = await query;
  if (error) throw new HttpError(500, error.message);
  // Đưa sản phẩm hết hàng xuống cuối danh sách (giữ nguyên thứ tự sắp xếp trong từng nhóm), rồi mới phân trang
  const rowInStock = (p) => (p.product_variants || []).some((v) => v.is_active && Number(v.stock_quantity) > 0);
  const rows = allRows || [];
  const data = [...rows.filter(rowInStock), ...rows.filter((p) => !rowInStock(p))]
    .slice((page - 1) * size, page * size);
  const [images, realtimeDiscounts] = await Promise.all([
    imagesFor(data.map((p) => p.pro_id)),
    getActiveRealtimeProductDiscounts(),
  ]);

  const items = data.map((p) => {
    const variants = (p.product_variants || [])
      .filter((v) => v.is_active)
      .sort((a, b) => Number(a.variant_id) - Number(b.variant_id));

    // Tính giá gốc và giá khuyến mãi thời gian thực cho từng biến thể (đồng bộ 100% giữa thẻ cửa hàng và giỏ hàng)
    const evaluatedVariants = variants.map((v) => {
      const orig = Number(v.price ?? p.base_price);
      const disc = realtimeDiscounts[v.variant_id];
      const unitDisc = disc ? calcSafeProductUnitDiscount(orig, disc) : 0;
      const effPct = orig > 0 && unitDisc > 0 ? Math.round((unitDisc / orig) * 100) : 0;
      return {
        variant: v,
        orig,
        unitDisc,
        effPct,
        finalPrice: Math.max(0, orig - unitDisc),
        stock: Number(v.stock_quantity) || 0,
      };
    });

    const inStockEvaluated = evaluatedVariants.filter((ev) => ev.stock > 0);
    const totalStock = inStockEvaluated.reduce((sum, ev) => sum + ev.stock, 0);

    // Biến thể mặc định khi bấm "Thêm giỏ" phải trùng đúng biến thể có giá thấp nhất đang hiển thị trên thẻ sản phẩm
    const poolForDefault = inStockEvaluated.length > 0 ? inStockEvaluated : evaluatedVariants;
    const defEval = poolForDefault.length > 0
      ? poolForDefault.reduce((best, cur) => {
          if (cur.finalPrice !== best.finalPrice) return cur.finalPrice < best.finalPrice ? cur : best;
          if (cur.effPct !== best.effPct) return cur.effPct > best.effPct ? cur : best;
          return Number(cur.variant.variant_id) < Number(best.variant.variant_id) ? cur : best;
        })
      : null;

    const origPrices = evaluatedVariants.map((ev) => ev.orig);
    const salePrices = evaluatedVariants.map((ev) => ev.finalPrice);
    const fallbackPrice = Number(p.base_price);

    const finalPrice = defEval ? defEval.finalPrice : fallbackPrice;
    const originalPrice = defEval ? defEval.orig : fallbackPrice;
    const discountPercent = defEval ? defEval.effPct : 0;
    const finalMaxPrice = salePrices.length ? Math.max(...salePrices) : originalPrice;
    const origMax = origPrices.length ? Math.max(...origPrices) : originalPrice;

    return {
      id: p.pro_id,
      name: p.name,
      category: p.categories?.name || "",
      image: mainImage(images[p.pro_id]),
      price: finalPrice,
      maxPrice: finalMaxPrice,
      originalPrice,
      originalMaxPrice: origMax,
      hasDiscount: discountPercent > 0,
      discountPercent,
      inStock: inStockEvaluated.length > 0 && totalStock > 0,
      stock: totalStock,
      stockQuantity: totalStock,
      defaultVariantId: defEval?.variant?.variant_id || null,
    };
  });
  res.json({ items, total: count || 0, page, pages: Math.max(1, Math.ceil((count || 0) / size)) });
}));

app.get("/api/products/:id", wrap(async (req, res) => {
  const p = one(must(await db.from("products")
    .select("pro_id,cat_id,name,description,base_price,categories(name),product_variants(variant_id,material,gemstone,certificate_code,size,price,stock_quantity,is_active)")
    .eq("pro_id", req.params.id).eq("is_active", true).limit(1)));
  if (!p) throw new HttpError(404, "Không tìm thấy sản phẩm.");
  const [imagesMap, related, realtimeDiscounts] = await Promise.all([
    imagesFor([p.pro_id]),
    db.from("products").select("pro_id,name,base_price").eq("is_active", true).eq("cat_id", p.cat_id).neq("pro_id", p.pro_id).limit(4).then(must),
    getActiveRealtimeProductDiscounts(),
  ]);
  const images = imagesMap[p.pro_id] || [];
  const relImgs = await imagesFor(related.map((r) => r.pro_id));

  let prodMaxDiscount = 0;
  const processedVariants = (p.product_variants || []).filter((v) => v.is_active).map((v) => {
    const disc = realtimeDiscounts[v.variant_id];
    const origPrice = Number(v.price ?? p.base_price);
    const unitDisc = disc ? calcSafeProductUnitDiscount(origPrice, disc) : 0;
    const discPercent = origPrice > 0 && unitDisc > 0 ? Math.round((unitDisc / origPrice) * 100) : 0;
    if (discPercent > prodMaxDiscount) prodMaxDiscount = discPercent;
    const finalPrice = Math.max(0, origPrice - unitDisc);
    return {
      id: v.variant_id,
      material: v.material,
      gemstone: v.gemstone,
      certificate: v.certificate_code,
      size: v.size === null ? null : Number(v.size),
      price: finalPrice,
      originalPrice: origPrice,
      hasDiscount: unitDisc > 0,
      discountPercent: discPercent,
      stock: v.stock_quantity || 0,
    };
  });

  processedVariants.sort((a, b) => {
    if (a.price !== b.price) return a.price - b.price;
    if (a.discountPercent !== b.discountPercent) return b.discountPercent - a.discountPercent;
    const sizeA = a.size != null ? a.size : Number.MAX_SAFE_INTEGER;
    const sizeB = b.size != null ? b.size : Number.MAX_SAFE_INTEGER;
    if (sizeA !== sizeB) return sizeA - sizeB;
    return Number(a.id) - Number(b.id);
  });

  const basePriceNum = Number(p.base_price);
  const finalBasePrice = processedVariants.length
    ? Math.min(...processedVariants.map((v) => v.price))
    : basePriceNum;

  res.json({
    id: p.pro_id, name: p.name, description: p.description, category: p.categories?.name || "", catId: p.cat_id,
    basePrice: finalBasePrice,
    originalBasePrice: basePriceNum,
    hasDiscount: prodMaxDiscount > 0,
    discountPercent: prodMaxDiscount,
    images: images.length ? images.map((i) => ({ url: i.image_url, variantId: i.variant_id })) : [{ url: placeholder, variantId: null }],
    variants: processedVariants,
    related: related.map((r) => ({ id: r.pro_id, name: r.name, price: Number(r.base_price), image: mainImage(relImgs[r.pro_id]) })),
  });
}));

// ---------- giỏ hàng ----------
async function getCartId(uid) {
  let cart = one(must(await db.from("carts").select("cart_id").eq("customer_id", uid).limit(1)));
  if (!cart) cart = one(must(await db.from("carts").insert({ customer_id: uid, status: "empty" }).select("cart_id")));
  return cart.cart_id;
}

async function loadCart(uid) {
  const [cartId, realtimeDiscounts] = await Promise.all([
    getCartId(uid),
    getActiveRealtimeProductDiscounts(),
  ]);
  const rows = must(await db.from("cart_items")
    .select("cart_item_id,quantity,variant_id,product_variants(variant_id,pro_id,material,gemstone,size,price,stock_quantity,is_active,products(name,is_active))")
    .eq("cart_id", cartId).order("cart_item_id"));
  const proIds = [...new Set(rows.map((r) => r.product_variants?.pro_id).filter(Boolean))];
  const [images, allProductVariants] = await Promise.all([
    imagesFor(proIds),
    proIds.length
      ? (async () => must(await db.from("product_variants")
          .select("variant_id,pro_id,material,gemstone,size,price,stock_quantity,is_active")
          .in("pro_id", proIds)
          .eq("is_active", true)
          .order("variant_id")))()
      : Promise.resolve([]),
  ]);
  const variantsByPro = {};
  (allProductVariants || []).forEach((pv) => {
    (variantsByPro[pv.pro_id] ||= []).push(pv);
  });
  const lines = rows.filter((r) => r.product_variants).map((r) => {
    const v = r.product_variants;
    const available = v.is_active && v.products?.is_active && v.stock_quantity > 0;
    const origPrice = Number(v.price);
    const disc = realtimeDiscounts[v.variant_id];
    const unitDisc = disc ? calcSafeProductUnitDiscount(origPrice, disc) : 0;
    const discPercent = origPrice > 0 && unitDisc > 0 ? Math.round((unitDisc / origPrice) * 100) : 0;
    const finalPrice = Math.max(0, origPrice - unitDisc);
    const siblingVariants = (variantsByPro[v.pro_id] || []).map((sv) => {
      const svOrig = Number(sv.price);
      const svDisc = realtimeDiscounts[sv.variant_id];
      const svUnitDisc = svDisc ? calcSafeProductUnitDiscount(svOrig, svDisc) : 0;
      const svDiscPct = svOrig > 0 && svUnitDisc > 0 ? Math.round((svUnitDisc / svOrig) * 100) : 0;
      return {
        id: sv.variant_id,
        material: sv.material,
        gemstone: sv.gemstone,
        size: sv.size === null ? null : Number(sv.size),
        price: Math.max(0, svOrig - svUnitDisc),
        originalPrice: svOrig,
        hasDiscount: svUnitDisc > 0,
        discountPercent: svDiscPct,
        stock: Number(sv.stock_quantity || 0),
      };
    });

    return {
      id: r.cart_item_id, variantId: v.variant_id, productId: v.pro_id, name: v.products?.name || "", material: v.material,
      gemstone: v.gemstone, size: v.size === null ? null : Number(v.size), price: finalPrice, originalPrice: origPrice,
      hasDiscount: unitDisc > 0, discountPercent: discPercent, discountId: disc?.discountId || null, quantity: r.quantity,
      stock: v.stock_quantity || 0, available, image: mainImage(images[v.pro_id], v.variant_id),
      subtotal: finalPrice * r.quantity,
      variants: siblingVariants,
    };
  });
  return { cartId, lines, subtotal: lines.reduce((s, l) => s + l.subtotal, 0) };
}

const shippingFor = (subtotal) => (subtotal === 0 || subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING_FEE);

async function syncCartStatus(cartId) {
  const n = must(await db.from("cart_items").select("cart_item_id").eq("cart_id", cartId)).length;
  must(await db.from("carts").update({ status: n ? "active" : "empty", updated_at: new Date().toISOString() }).eq("cart_id", cartId));
}

async function loadBuyNowCart(variantId, quantity) {
  const vid = Number(variantId);
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  if (!Number.isInteger(vid) || vid <= 0) throw new HttpError(400, "Phiên bản sản phẩm không hợp lệ.");

  const [v, realtimeDiscounts] = await Promise.all([
    (async () => one(must(await db.from("product_variants")
      .select("variant_id,pro_id,material,gemstone,size,price,stock_quantity,is_active,products(name,is_active)")
      .eq("variant_id", vid)
      .limit(1))))(),
    getActiveRealtimeProductDiscounts(),
  ]);
  if (!v) throw new HttpError(404, "Không tìm thấy phiên bản sản phẩm.");

  const images = await imagesFor([v.pro_id]);
  const available = v.is_active && v.products?.is_active && v.stock_quantity > 0;
  const origPrice = Number(v.price);
  const disc = realtimeDiscounts[v.variant_id];
  const unitDisc = disc ? calcSafeProductUnitDiscount(origPrice, disc) : 0;
  const discPercent = origPrice > 0 && unitDisc > 0 ? Math.round((unitDisc / origPrice) * 100) : 0;
  const finalPrice = Math.max(0, origPrice - unitDisc);

  const line = {
    id: `buynow-${v.variant_id}`, variantId: v.variant_id, productId: v.pro_id, name: v.products?.name || "",
    material: v.material, gemstone: v.gemstone, size: v.size === null ? null : Number(v.size),
    price: finalPrice, originalPrice: origPrice, hasDiscount: unitDisc > 0, discountPercent: discPercent,
    discountId: disc?.discountId || null, quantity: qty, stock: v.stock_quantity || 0, available,
    image: mainImage(images[v.pro_id], v.variant_id), subtotal: finalPrice * qty,
  };
  return { cartId: null, isBuyNow: true, lines: [line], subtotal: line.subtotal };
}

app.get("/api/cart", auth, wrap(async (req, res) => {
  const cart = req.query?.variantId
    ? await loadBuyNowCart(req.query.variantId, req.query.qty)
    : await loadCart(req.uid);
  res.json({
    items: cart.lines,
    subtotal: cart.subtotal,
    shipping: shippingFor(cart.subtotal),
    count: cart.lines.reduce((s, l) => s + l.quantity, 0),
    freeShippingFrom: FREE_SHIPPING_FROM,
    isBuyNow: Boolean(cart.isBuyNow),
  });
}));

async function checkVariant(variantId, quantity) {
  const v = one(must(await db.from("product_variants").select("variant_id,stock_quantity,is_active,products(is_active)").eq("variant_id", variantId).limit(1)));
  if (!v || !v.is_active || !v.products?.is_active) throw new HttpError(404, "Sản phẩm không còn kinh doanh.");
  if (v.stock_quantity < quantity) throw new HttpError(400, `Chỉ còn ${v.stock_quantity} sản phẩm trong kho.`);
}

app.post("/api/cart/items", auth, wrap(async (req, res) => {
  const variantId = Number(req.body?.variantId);
  const add = Math.max(1, parseInt(req.body?.quantity) || 1);
  if (!variantId) throw new HttpError(400, "Thiếu biến thể sản phẩm.");
  const cartId = await getCartId(req.uid);
  const existing = one(must(await db.from("cart_items").select("cart_item_id,quantity").eq("cart_id", cartId).eq("variant_id", variantId).limit(1)));
  const total = (existing?.quantity || 0) + add;
  await checkVariant(variantId, total);
  if (existing) must(await db.from("cart_items").update({ quantity: total }).eq("cart_item_id", existing.cart_item_id));
  else must(await db.from("cart_items").insert({ cart_id: cartId, variant_id: variantId, quantity: add }));
  await syncCartStatus(cartId);
  res.status(201).json({ ok: true });
}));

app.put("/api/cart/items/:id", auth, wrap(async (req, res) => {
  const newVariantId = req.body?.variantId ? Number(req.body.variantId) : null;
  const parsedQty = req.body?.quantity !== undefined ? parseInt(req.body.quantity) : null;
  const cartId = await getCartId(req.uid);
  const item = one(must(await db.from("cart_items").select("cart_item_id,variant_id,quantity").eq("cart_item_id", req.params.id).eq("cart_id", cartId).limit(1)));
  if (!item) throw new HttpError(404, "Không tìm thấy sản phẩm trong giỏ.");

  if (newVariantId && newVariantId !== Number(item.variant_id)) {
    const [curVar, targetVar] = await Promise.all([
      (async () => one(must(await db.from("product_variants").select("variant_id,pro_id").eq("variant_id", item.variant_id).limit(1))))(),
      (async () => one(must(await db.from("product_variants").select("variant_id,pro_id,stock_quantity,is_active,products(is_active)").eq("variant_id", newVariantId).limit(1))))(),
    ]);
    if (!targetVar || !targetVar.is_active || !targetVar.products?.is_active) {
      throw new HttpError(404, "Loại sản phẩm không còn kinh doanh.");
    }
    if (curVar && Number(targetVar.pro_id) !== Number(curVar.pro_id)) {
      throw new HttpError(400, "Loại sản phẩm không thuộc cùng sản phẩm.");
    }
    if (Number(targetVar.stock_quantity || 0) <= 0) {
      throw new HttpError(400, "Loại sản phẩm này hiện đã hết hàng.");
    }
    const desiredQty = parsedQty && parsedQty > 0 ? parsedQty : Number(item.quantity || 1);
    const existingSame = one(must(await db.from("cart_items")
      .select("cart_item_id,quantity")
      .eq("cart_id", cartId)
      .eq("variant_id", newVariantId)
      .neq("cart_item_id", item.cart_item_id)
      .limit(1)));
    if (existingSame) {
      const mergedQty = Math.min(Number(targetVar.stock_quantity), Number(existingSame.quantity || 0) + desiredQty);
      must(await db.from("cart_items").update({ quantity: mergedQty }).eq("cart_item_id", existingSame.cart_item_id));
      must(await db.from("cart_items").delete().eq("cart_item_id", item.cart_item_id));
    } else {
      const safeQty = Math.min(Number(targetVar.stock_quantity), desiredQty);
      must(await db.from("cart_items").update({ variant_id: newVariantId, quantity: safeQty }).eq("cart_item_id", item.cart_item_id));
    }
    await syncCartStatus(cartId);
    res.json({ ok: true });
    return;
  }

  const quantity = parsedQty;
  if (!(quantity > 0)) throw new HttpError(400, "Số lượng không hợp lệ.");
  await checkVariant(item.variant_id, quantity);
  must(await db.from("cart_items").update({ quantity }).eq("cart_item_id", item.cart_item_id));
  res.json({ ok: true });
}));

app.delete("/api/cart/items/:id", auth, wrap(async (req, res) => {
  const cartId = await getCartId(req.uid);
  must(await db.from("cart_items").delete().eq("cart_item_id", req.params.id).eq("cart_id", cartId));
  await syncCartStatus(cartId);
  res.json({ ok: true });
}));

// ---------- mã giảm giá (THÁC NƯỚC 3 TẦNG AN TOÀN KINH TẾ) ----------
// Chống giảm 2 lần (double-dipping), áp dụng đúng Giảm tối đa, Nhiều bậc hóa đơn (Từ–Đến),
// Tiền hàng tối thiểu sau giảm hóa đơn, Quyền nhận voucher riêng, và Trần tổng giảm 40% toàn đơn.
async function evaluateCode(code, lines, _subtotal, uid) {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) throw new HttpError(400, "Vui lòng nhập mã giảm giá.");

  const d = one(must(await db.from("discounts")
    .select("discount_id,name,code,begin_date,end_date,is_active,discount_by_voucher(*),discount_by_invoice(*),discount_by_product(*)")
    .ilike("code", clean).limit(1)));
  if (!d) throw new HttpError(400, "Mã giảm giá không hợp lệ hoặc không tồn tại.");

  const promoMeta = readPromoMeta();
  const metaEntry = promoMeta[String(d.discount_id)] || {};

  // Đếm chính xác lượt dùng toàn hệ thống & theo khách (chỉ tính đơn hợp lệ chưa hủy/hoàn)
  const { data: promoOrders } = await db.from("orders")
    .select("order_id,customer_id")
    .eq("discount_id", d.discount_id)
    .neq("status", "cancelled")
    .neq("status", "returned");

  const globalUsedOrders = (promoOrders || []).length;
  const userUsedOrders = uid
    ? (promoOrders || []).filter((o) => String(o.customer_id) === String(uid)).length
    : 0;

  const result = calculatePromotionWaterfall({
    d,
    metaEntry,
    lines,
    uid,
    globalUsedOrders,
    userUsedOrders,
  });

  if (!result.eligible) {
    throw new HttpError(400, result.error || "Đơn hàng chưa đạt điều kiện áp dụng mã giảm giá này.");
  }

  return result;
}

async function getAvailablePromotionsForCart(cart, uid) {
  const nowMs = Date.now();
  const promoMeta = readPromoMeta();
  const list = (x) => [].concat(x || []).filter(Boolean);

  const [{ data: rawDiscounts }, { data: activeOrders }] = await Promise.all([
    db.from("discounts")
      .select("discount_id,name,code,begin_date,end_date,is_active,discount_by_voucher(*),discount_by_invoice(*),discount_by_product(*)")
      .eq("is_active", true),
    db.from("orders")
      .select("discount_id,customer_id")
      .neq("status", "cancelled")
      .neq("status", "returned"),
  ]);

  const activeDiscounts = (rawDiscounts || []).filter((d) => {
    if (!d.code || !String(d.code).trim()) return false;
    const metaEntry = promoMeta[String(d.discount_id)] || {};
    return isPromotionActiveNow(d, metaEntry, nowMs);
  });

  if (!activeDiscounts.length) return [];

  const globalOrderCounts = {};
  const userOrderCounts = {};
  (activeOrders || []).forEach((o) => {
    if (!o.discount_id) return;
    globalOrderCounts[o.discount_id] = (globalOrderCounts[o.discount_id] || 0) + 1;
    if (uid && String(o.customer_id) === String(uid)) {
      userOrderCounts[o.discount_id] = (userOrderCounts[o.discount_id] || 0) + 1;
    }
  });

  const lines = cart?.lines || [];

  const evaluated = activeDiscounts
    .filter((d) => {
      // Ẩn voucher phát riêng khỏi danh sách gợi ý của khách không được phát
      const metaEntry = promoMeta[String(d.discount_id)] || {};
      const grants = Array.isArray(metaEntry.voucherGrants) ? metaEntry.voucherGrants : [];
      if (grants.length > 0 && uid) {
        return grants.some((g) => String(g.customerId) === String(uid));
      }
      return true;
    })
    .map((d) => {
      const metaEntry = promoMeta[String(d.discount_id)] || {};
      const res = calculatePromotionWaterfall({
        d,
        metaEntry,
        lines,
        uid,
        globalUsedOrders: globalOrderCounts[d.discount_id] || 0,
        userUsedOrders: userOrderCounts[d.discount_id] || 0,
        nowMs,
      });

      const hasProd = list(d.discount_by_product).length > 0;
      const hasInv = list(d.discount_by_invoice).length > 0 || (metaEntry.invoiceTiersConfig?.length > 0);
      const hasVouch = list(d.discount_by_voucher).length > 0;
      const type = (hasProd && hasInv) || (hasProd && hasVouch) || (hasInv && hasVouch)
        ? "combo"
        : hasInv
          ? "invoice"
          : hasProd
            ? "product"
            : "voucher";

      return {
        id: d.discount_id,
        code: d.code,
        name: d.name,
        description: metaEntry.description || res.label || d.name,
        type,
        eligible: Boolean(res.eligible),
        discountAmount: res.eligible ? Number(res.amount || 0) : 0,
        potentialDiscount: Number(res.amount || 0),
        reason: res.eligible ? (res.wasCapped ? "Đủ điều kiện (đã áp trần tối đa 40%)" : "Đủ điều kiện áp dụng") : (res.error || "Chưa đủ điều kiện"),
        minTotal: res.minTotal || null,
        missingAmount: res.missingAmount || 0,
        endDate: d.end_date,
        percent: metaEntry.voucherConfig?.discountValue || metaEntry.productConfig?.discountValue || list(d.discount_by_invoice)[0]?.discount_percentage || list(d.discount_by_voucher)[0]?.discount_percentage || 0,
      };
    });

  evaluated.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.eligible) return b.discountAmount - a.discountAmount;
    return (a.missingAmount || Infinity) - (b.missingAmount || Infinity);
  });

  return evaluated;
}

app.get("/api/promotions/available", auth, wrap(async (req, res) => {
  const cart = req.query?.variantId
    ? await loadBuyNowCart(req.query.variantId, req.query.qty)
    : await loadCart(req.uid);
  const items = await getAvailablePromotionsForCart(cart, req.uid);
  res.json({ items });
}));

app.post("/api/vouchers/validate", auth, wrap(async (req, res) => {
  const buyNow = req.body?.buyNow;
  const cart = buyNow?.variantId
    ? await loadBuyNowCart(buyNow.variantId, buyNow.quantity)
    : await loadCart(req.uid);
  const r = await evaluateCode(req.body?.code, cart.lines, cart.subtotal, req.uid);
  res.json({ code: r.code, label: r.label, amount: r.amount });
}));

// ---------- đơn hàng ----------
app.post("/api/orders", auth, wrap(async (req, res) => {
  await withCheckoutLock(req.uid, async () => {
  const { recipientName, phone, address, addressId, method, code, buyNow } = req.body || {};
  if (!PAYMENT_METHODS.includes(method)) throw new HttpError(400, "Phương thức thanh toán không hợp lệ.");

  let cus_name = String(recipientName || "").trim();
  let cus_phone = String(phone || "").trim();
  let cus_address = String(address || "").trim();

  // Tương thích ngược nếu có addressId
  if ((!cus_name || !cus_address) && addressId) {
    const a = one(must(await db.from("customer_addresses").select("*").eq("address_id", addressId).eq("customer_id", req.uid).limit(1)));
    if (a) {
      cus_name = cus_name || a.recipient_name;
      cus_phone = cus_phone || a.phone;
      cus_address = cus_address || a.address_line;
    }
  }

  if (!cus_name) throw new HttpError(400, "Vui lòng nhập họ và tên người nhận hàng.");
  if (!cus_phone) throw new HttpError(400, "Vui lòng nhập số điện thoại người nhận.");
  if (!cus_address) throw new HttpError(400, "Vui lòng nhập địa chỉ nhận hàng.");

  // Đảm bảo tồn tại bản ghi trong bảng customers
  must(await db.from("customers").upsert({ user_id: req.uid }, { onConflict: "user_id", ignoreDuplicates: true }));

  const cart = buyNow?.variantId
    ? await loadBuyNowCart(buyNow.variantId, buyNow.quantity)
    : await loadCart(req.uid);
  if (!cart.lines.length) throw new HttpError(400, "Giỏ hàng đang trống.");
  for (const l of cart.lines) {
    if (!l.available || l.quantity > l.stock) throw new HttpError(400, `"${l.name}" không đủ hàng (còn ${l.stock}). Vui lòng cập nhật giỏ hàng.`);
  }

  let discount = null;
  if (code) discount = await evaluateCode(code, cart.lines, cart.subtotal, req.uid);
  const discountAmount = discount?.amount || 0;
  const taxable = Math.max(0, cart.subtotal - discountAmount);
  const vatRate = 8;
  const vatAmount = Math.round(taxable * (vatRate / 100));
  // Miễn phí vận chuyển xét theo giá trị hàng thực thu SAU giảm giá (tránh lỗ phí ship)
  const shipping = shippingFor(taxable);
  const total = taxable + vatAmount + shipping;

  const isPaidOnline = method !== "cod";
  const order = one(must(await db.from("orders").insert({
    customer_id: req.uid,
    discount_id: discount?.discount_id || null,
    cus_name,
    cus_phone,
    address: cus_address,
    status: "pending",
    shipping_fee: shipping,
    discount_amount: discountAmount,
    total_amount: total,
  }).select("order_id")));

  try {
    must(await db.from("order_items").insert(cart.lines.map((l) => ({
      order_id: order.order_id, variant_id: l.variantId, quantity: l.quantity, unit_price: l.price, subtotal: l.subtotal,
      product_name: l.name, material: l.material, gemstone: l.gemstone, size: l.size, image_url: l.image,
    }))));
    must(await db.from("payments").insert({
      order_id: order.order_id,
      method,
      amount: total,
      status: isPaidOnline ? "completed" : "pending"
    }));
    if (isPaidOnline) {
      await db.from("orders").update({ status: "processing" }).eq("order_id", order.order_id);
    }
  } catch (e) {
    await db.from("orders").delete().eq("order_id", order.order_id);
    throw e;
  }

  // trừ kho, tăng lượt dùng voucher, dọn giỏ
  for (const l of cart.lines) {
    await db.from("product_variants").update({ stock_quantity: Math.max(0, l.stock - l.quantity) }).eq("variant_id", l.variantId);
  }
  if (discount?.voucher) {
    const v = one(must(await db.from("discount_by_voucher").select("times_used").eq("discount_id", discount.discount_id).limit(1)));
    await db.from("discount_by_voucher").update({ times_used: (v?.times_used || 0) + 1 }).eq("discount_id", discount.discount_id);
  }
  if (discount?.discount_id && req.uid) {
    markIssuedVoucherUsed(discount.discount_id, req.uid, order.order_id);
  }
  if (!cart.isBuyNow && cart.cartId) {
    must(await db.from("cart_items").delete().eq("cart_id", cart.cartId));
    await syncCartStatus(cart.cartId);
  }

  // Nếu là thanh toán thành công (các phương thức online), tự động tạo hóa đơn ngay
  let invoice = null;
  if (isPaidOnline) {
    invoice = one(must(await db.from("invoices").insert({
      order_id: order.order_id,
      buyer_name: cus_name,
      buyer_phone: cus_phone,
      buyer_address: cus_address,
      vat_rate: 8,
      vat_amount: vatAmount,
      discount_amount: Number(discountAmount || 0),
      total_price: Number(total),
      invoice_date: new Date().toISOString(),
    }).select("invoice_id")));

    if (cart.lines && cart.lines.length > 0) {
      await db.from("invoice_detail").insert(cart.lines.map((l) => ({
        invoice_id: invoice.invoice_id,
        variant_id: l.variantId,
        product_name: l.name,
        quantity: l.quantity,
        unit_price: l.price,
        subtotal: l.subtotal,
      })));
    }

    broadcastRealtime("INVOICE_CREATED", {
      invoiceId: invoice.invoice_id,
      orderId: order.order_id,
      amount: total,
    });
  }

  broadcastRealtime("ORDER_CREATED", {
    orderId: order.order_id,
    total,
    customer: cus_name || "Khách hàng",
    phone: cus_phone,
    linesCount: cart.lines.length,
    status: isPaidOnline ? "processing" : "pending",
  });
  res.status(201).json({
    orderId: order.order_id,
    total,
    method,
    isPaidOnline,
    hasInvoice: Boolean(invoice),
    invoiceId: invoice?.invoice_id || null,
    invoiceCode: invoice ? `HD-${String(invoice.invoice_id).padStart(5, "0")}` : null,
  });
  });
}));

app.get("/api/orders", auth, wrap(async (req, res) => {
  const rows = must(await db.from("orders")
    .select("order_id,order_date,status,total_amount,discount_amount,shipping_fee,order_items(product_name,quantity,image_url,subtotal),payments(method,status)")
    .eq("customer_id", req.uid).order("order_date", { ascending: false }));
  res.json(rows.map((o) => {
    const itemsSub = (o.order_items || []).reduce((s, it) => s + Number(it.subtotal || 0), 0);
    const disc = Number(o.discount_amount || 0);
    const taxable = Math.max(0, itemsSub - disc);
    const vat = Math.round(taxable * 0.08);
    const shipping = Number(o.shipping_fee || 0);
    const total = taxable + vat + shipping;
    return {
      id: o.order_id, date: o.order_date, status: o.status, total: total,
      items: o.order_items || [], payment: one(o.payments) || null,
    };
  }));
}));

app.get("/api/orders/:id", auth, wrap(async (req, res) => {
  const o = one(must(await db.from("orders").select("*,order_items(*),payments(*),discounts(name,code)").eq("order_id", req.params.id).eq("customer_id", req.uid).limit(1)));
  if (!o) throw new HttpError(404, "Không tìm thấy đơn hàng.");
  const inv = one(must(await db.from("invoices").select("*").eq("order_id", o.order_id).limit(1)));

  const itemsSub = (o.order_items || []).reduce((s, it) => s + Number(it.subtotal || 0), 0);
  const disc = Number(o.discount_amount || 0);
  const taxable = Math.max(0, itemsSub - disc);
  const vat = Math.round(taxable * 0.08);
  const shipping = Number(o.shipping_fee || 0);
  const total = taxable + vat + shipping;

  res.json({
    ...o,
    total_amount: total,
    vat_amount: vat,
    payment: one(o.payments) || null,
    discount: o.discounts || null,
    invoice: inv ? { ...inv, vat_amount: vat, total_price: total } : null,
  });
}));

app.post("/api/orders/:id/cancel", auth, wrap(async (req, res) => {
  const o = one(must(await db.from("orders").select("order_id,status,discount_id,order_items(variant_id,quantity)").eq("order_id", req.params.id).eq("customer_id", req.uid).limit(1)));
  if (!o) throw new HttpError(404, "Không tìm thấy đơn hàng.");
  if (o.status !== "pending") throw new HttpError(400, "Chỉ có thể hủy đơn đang chờ xác nhận.");
  // payments chỉ cho phép đổi cột status (updated_at do trigger tự cập nhật)
  must(await db.from("payments").update({ status: "failed" }).eq("order_id", o.order_id).eq("status", "pending"));
  must(await db.from("orders").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("order_id", o.order_id));
  for (const it of o.order_items) {
    const v = one(must(await db.from("product_variants").select("stock_quantity").eq("variant_id", it.variant_id).limit(1)));
    if (v) must(await db.from("product_variants").update({ stock_quantity: v.stock_quantity + it.quantity }).eq("variant_id", it.variant_id));
  }
  if (o.discount_id) {
    // Đối với khuyến mãi dạng phát voucher cho khách hàng: khách hàng tự hủy đơn vẫn tính là đã dùng (1),
    // chỉ khi Admin / Nhân viên hủy đơn mới reset lại lượt dùng thành 0.
    if (isIssuedVoucher(o.discount_id)) {
      markIssuedVoucherUsed(o.discount_id, req.uid, o.order_id);
    } else {
      const v = one(must(await db.from("discount_by_voucher").select("times_used").eq("discount_id", o.discount_id).limit(1)));
      if (v && v.times_used > 0) must(await db.from("discount_by_voucher").update({ times_used: v.times_used - 1 }).eq("discount_id", o.discount_id));
    }
  }
  broadcastRealtime("ORDER_CANCELLED", { orderId: o.order_id });
  res.json({ ok: true });
}));

// ---------- api thời gian thực (SSE) ----------
app.get("/api/realtime/events", handleSseConnection);

// ---------- api quản trị (admin) ----------
const { createAdminRouter } = require("./admin-routes");
app.use("/api/admin", createAdminRouter({ db, HttpError, wrap, must, one, splitName, fullName, bcrypt, jwt, JWT_SECRET, broadcastRealtime, SERVER_INSTANCE_ID }));

// ---------- file tĩnh & lỗi ----------
const root = path.join(__dirname, "..");
const staticOpts = {
  maxAge: 0,
  etag: false,
  setHeaders: (res, pathUrl) => {
    // Không lưu cache tĩnh để đảm bảo mã nguồn JS/CSS/HTML luôn mới nhất ngay khi sửa
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  },
};
app.use("/shared", express.static(path.join(root, "shared"), staticOpts));
app.use("/client", express.static(path.join(root, "client"), staticOpts));
app.get("/admin", (_req, res) => res.redirect("/admin/login.html"));
app.get("/admin/", (_req, res) => res.redirect("/admin/login.html"));
app.use("/admin", express.static(path.join(root, "admin"), staticOpts));
app.get("/", (_req, res) => res.redirect("/client/home.html"));
app.get("/app", (_req, res) => res.redirect("/client/mobile-app.html"));
app.get("/mobile", (_req, res) => res.redirect("/client/mobile-app.html"));
// Chuyển hướng các trang HTML truy cập trực tiếp từ root (ví dụ /shop.html) về /client/
app.get("/:page.html", (req, res, next) => {
  const page = req.params.page;
  const fs = require("fs");
  const target = path.join(root, "client", `${page}.html`);
  if (fs.existsSync(target)) {
    const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
    return res.redirect(302, `/client/${page}.html${qs}`);
  }
  next();
});
app.use("/api", (_req, res) => res.status(404).json({ error: "Không tìm thấy API." }));

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  const msg = status >= 500 ? "Lỗi máy chủ: " + err.message : err.message;
  res.status(status).json({
    error: msg,
    message: msg,
    ...(err.code ? { code: err.code } : {}),
    isLocked: Boolean(err.isLocked),
  });
});

app.listen(PORT, () => console.log(`Jewels chạy tại http://localhost:${PORT}  (API: /api, Giao diện: /client/home.html)`));
