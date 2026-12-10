import { createClient } from "@supabase/supabase-js";
import bcrypt from "bcryptjs";

// Kết nối trực tiếp tới cơ sở dữ liệu Supabase của hệ thống Jewels
const SUPABASE_URL = "https://bftsaoenydkbdsiwgczq.supabase.co";
const SUPABASE_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJmdHNhb2VueWRrYmRzaXdnY3pxIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5MTI5ODM0NywiZXhwIjoyMTA2ODc0MzQ3fQ.FOxqiAIXGSiXArcN3bxF5FiIeDntzzwtVqU-tKy76dU";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: false },
});

export interface CustomerProfile {
  id: string;
  email: string;
  name: string;
  phone: string;
  dob: string;
  address: string;
  gender: string;
  ordersCount: number;
  points: number;
  joinDate: string;
}

export interface DbCategory {
  id: number;
  name: string;
  icon: string;
  parentCatId?: number | null;
}

export interface DbVariant {
  id: number;
  label: string;
  material: string;
  gemstone: string | null;
  size: number | null;
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  hasDiscount?: boolean;
  stock: number;
}

export interface DbProduct {
  id: number;
  name: string;
  price: string;
  numericPrice: number;
  originalPrice?: string;
  originalNumericPrice?: number;
  hasDiscount?: boolean;
  discountPercent?: number;
  tag?: string;
  category: string;
  catId: number;
  variant: string;
  variants: string[];
  variantObjects: DbVariant[];
  defaultVariantId: number | null;
  stock: number;
  img: string;
  images?: string[];
  desc: string;
  createdAt?: string;
}

export interface DbCartItem {
  id: number; // cart_item_id or variant_id
  variantId: number;
  productId: number;
  name: string;
  price: number;
  originalPrice?: number;
  discountPercent?: number;
  hasDiscount?: boolean;
  img: string;
  qty: number;
  variant: string;
  stock: number;
  variants?: DbVariant[];
}

export interface DbAddress {
  address_id: number;
  recipient_name: string;
  phone: string;
  address_line: string;
  is_default: boolean;
}

export interface DbNotification {
  id: number;
  title: string;
  body: string;
  time: string;
  read: boolean;
}

export interface DbOrderItem {
  id: number;
  variantId?: number | null;
  productName: string;
  material?: string | null;
  gemstone?: string | null;
  size?: number | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  imageUrl: string;
  variantLabel: string;
}

export interface DbOrder {
  id: number;
  orderDate: string;
  formattedDate: string;
  status: string;
  cusName: string;
  cusPhone: string;
  address: string;
  shippingFee: number;
  discountAmount: number;
  discountCode?: string | null;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: string;
  items: DbOrderItem[];
}

export interface DbVoucher {
  discountId: number;
  voucherName: string;
  code: string;
  discountPercentage: number;
  usageLimit: number;
  timesUsed: number;
  remainingCount: number;
  limitPerCus: number;
  endDate?: string | null;
  isActive: boolean;
}

export interface DbPromotion {
  id: number;
  code: string;
  name: string;
  description: string;
  type: "voucher" | "invoice" | "product" | "combo";
  eligible: boolean;
  discountAmount: number;
  potentialDiscount: number;
  reason: string;
  minTotal: number | null;
  missingAmount: number;
  endDate?: string | null;
  percent: number;
  hasVoucherRule: boolean;
  usageLimit?: number;
  timesUsed?: number;
  remainingCount?: number;
}

// Map ảnh sản phẩm để hoạt động mượt trên cả trình duyệt web, VS Code Live Server và Android Studio WebView
const FALLBACK_IMAGES: Record<string, string> = {
  "nhan-vang-18k.jpg":
    "https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=600&h=600&fit=crop&auto=format",
  "nhan-vang-18k-detail.jpg":
    "https://images.unsplash.com/photo-1605100804763-247f67b3557e?w=600&h=600&fit=crop&auto=format",
  "nhan-cuoi-14k.jpg":
    "https://images.unsplash.com/photo-1515562141207-7a88fb7ce338?w=600&h=600&fit=crop&auto=format",
  "day-chuyen-bac.jpg":
    "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?w=600&h=600&fit=crop&auto=format",
  "bong-tai-ngoc-trai.jpg":
    "https://images.unsplash.com/photo-1629224316810-9d8805b95e76?w=600&h=600&fit=crop&auto=format",
  "lac-tay-vang-24k.jpg":
    "https://images.unsplash.com/photo-1611591437281-460bfbe1220a?w=600&h=600&fit=crop&auto=format",
  "product-item1.jpg":
    "https://images.unsplash.com/photo-1573408301185-9519f94b6b38?w=600&h=600&fit=crop&auto=format",
  "product-item2.jpg":
    "https://images.unsplash.com/photo-1630019852942-f89202989a59?w=600&h=600&fit=crop&auto=format",
};

export function resolveImageUrl(rawUrl?: string | null, proId?: number): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    const fallbackList = Object.values(FALLBACK_IMAGES);
    return fallbackList[(proId || 1) % fallbackList.length];
  }
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:")
  ) {
    return trimmed;
  }

  // Chuẩn hóa đường dẫn nội bộ (../shared/images/..., /shared/images/..., shared/images/...)
  // để hiển thị ĐÚNG ảnh thật từ shared/images trên cả Web, Vite dev và Android APK (assets/shared/images)
  const cleanRel = trimmed
    .replace(/^(\.\.\/)+/, "")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "");

  if (cleanRel.startsWith("shared/images/")) {
    if (
      typeof window !== "undefined" &&
      window.location.protocol.startsWith("http") &&
      window.location.port === "3000"
    ) {
      return "/" + cleanRel;
    }
    return "./" + cleanRel;
  }

  const fileName = cleanRel.split("/").pop() || "";
  if (FALLBACK_IMAGES[fileName]) {
    return FALLBACK_IMAGES[fileName];
  }
  const fallbackList = Object.values(FALLBACK_IMAGES);
  return fallbackList[(proId || 1) % fallbackList.length];
}

function splitName(full: string) {
  const parts = String(full || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts.pop() || "";
  return { first_name: first, last_name: parts.join(" ") };
}

function fullName(u: { first_name?: string | null; last_name?: string | null }) {
  return `${u.last_name || ""} ${u.first_name || ""}`.trim();
}

function formatVariantLabel(v: {
  material?: string | null;
  gemstone?: string | null;
  size?: number | null;
}): string {
  const parts: string[] = [];
  if (v.material) parts.push(v.material);
  if (v.gemstone) parts.push(v.gemstone);
  if (v.size != null && v.size !== ("" as any)) parts.push(`Size ${v.size}`);
  return parts.length > 0 ? parts.join(" · ") : "Tiêu chuẩn";
}

function getCategoryIcon(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("nhẫn")) return "💍";
  if (lower.includes("dây chuyền")) return "📿";
  if (lower.includes("lắc") || lower.includes("vòng")) return "✨";
  if (lower.includes("bông tai") || lower.includes("hoa tai")) return "💎";
  return "👑";
}

// ==========================================
// 1. LẤY DANH SÁCH DANH MỤC & SẢN PHẨM TỪ SUPABASE (KÈM GIẢM GIÁ THỜI GIAN THỰC NHƯ WEB)
// ==========================================
async function fetchRealtimeVariantDiscounts(): Promise<
  Record<number, { discountPercent: number; promoName: string; code: string }>
> {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const { data: activeDiscounts } = await supabase
      .from("discounts")
      .select(
        "discount_id,name,code,begin_date,end_date,discount_by_product(variant_id,discount_percentage)"
      )
      .eq("is_active", true);

    const validDiscounts = (activeDiscounts || []).filter((d: any) => {
      const startOk = !d.begin_date || d.begin_date <= today;
      const endOk = !d.end_date || d.end_date >= today;
      return startOk && endOk;
    });

    const variantDiscounts: Record<
      number,
      { discountPercent: number; promoName: string; code: string }
    > = {};
    validDiscounts.forEach((d: any) => {
      const pRules = ([] as any[])
        .concat(d.discount_by_product || [])
        .filter(Boolean);
      pRules.forEach((rule: any) => {
        if (rule.variant_id && Number(rule.discount_percentage) > 0) {
          const pct = Number(rule.discount_percentage);
          const cur = variantDiscounts[rule.variant_id];
          if (!cur || cur.discountPercent < pct) {
            variantDiscounts[rule.variant_id] = {
              discountPercent: pct,
              promoName: d.name || "",
              code: d.code || "",
            };
          }
        }
      });
    });
    return variantDiscounts;
  } catch {
    return {};
  }
}

export async function fetchStoreCatalog(): Promise<{
  categories: DbCategory[];
  products: DbProduct[];
}> {
  const [catRes, prodRes, imgRes, realtimeDiscounts] = await Promise.all([
    supabase
      .from("categories")
      .select("cat_id,name,parent_cat_id")
      .eq("is_active", true)
      .order("cat_id"),
    supabase
      .from("products")
      .select(
        "pro_id,cat_id,name,description,base_price,created_at,categories(name),product_variants(variant_id,material,gemstone,size,price,stock_quantity,is_active)"
      )
      .eq("is_active", true)
      .order("created_at", { ascending: false }),
    supabase
      .from("product_images")
      .select("pro_id,variant_id,image_url,is_primary")
      .order("img_id"),
    fetchRealtimeVariantDiscounts(),
  ]);

  const categories: DbCategory[] = (catRes.data || []).map((c: any) => ({
    id: c.cat_id,
    name: c.name,
    icon: getCategoryIcon(c.name),
    parentCatId: c.parent_cat_id || null,
  }));

  const imgMap: Record<number, any[]> = {};
  (imgRes.data || []).forEach((row: any) => {
    if (!imgMap[row.pro_id]) imgMap[row.pro_id] = [];
    imgMap[row.pro_id].push(row);
  });

  const tags = ["BÁN CHẠY", "MỚI", "TUYỆT TÁC", "HOT", "CAO CẤP"];

  const products: DbProduct[] = (prodRes.data || []).map(
    (p: any, idx: number) => {
      const activeVariants = (p.product_variants || []).filter(
        (v: any) => v.is_active
      );
      let maxDiscountPercent = 0;

      const variantObjects: DbVariant[] = activeVariants.map((v: any) => {
        const origPrice = Number(v.price ?? p.base_price);
        const disc = realtimeDiscounts[v.variant_id];
        const discPct = disc ? disc.discountPercent : 0;
        if (discPct > maxDiscountPercent) maxDiscountPercent = discPct;
        const salePrice =
          discPct > 0
            ? Math.round((origPrice * (100 - discPct)) / 100)
            : origPrice;
        return {
          id: v.variant_id,
          label: formatVariantLabel(v),
          material: v.material || "Vàng 18K",
          gemstone: v.gemstone || null,
          size: v.size === null ? null : Number(v.size),
          price: salePrice,
          originalPrice: origPrice,
          discountPercent: discPct,
          hasDiscount: discPct > 0,
          stock: Number(v.stock_quantity ?? 0),
        };
      });

      const inStockVariants = variantObjects.filter((v) => v.stock > 0);
      const defVar = inStockVariants[0] || variantObjects[0] || null;
      const totalStock = variantObjects.reduce((s, v) => s + v.stock, 0);
      const origMinPrice = variantObjects.length
        ? Math.min(
            ...variantObjects.map((v) => v.originalPrice ?? v.price)
          )
        : Number(p.base_price);
      const minPrice = variantObjects.length
        ? Math.min(...variantObjects.map((v) => v.price))
        : Number(p.base_price);

      const pImgs = imgMap[p.pro_id] || [];
      const primaryImg =
        pImgs.find((i) => i.is_primary) || pImgs[0] || null;
      const resolvedPrimaryImg = resolveImageUrl(primaryImg?.image_url, p.pro_id);
      const resolvedGallery = Array.from(
        new Set([
          resolvedPrimaryImg,
          ...pImgs.map((row: any, rIdx: number) =>
            resolveImageUrl(row?.image_url, p.pro_id + rIdx)
          ),
        ])
      );

      const variantsLabels =
        variantObjects.length > 0
          ? Array.from(new Set(variantObjects.map((v) => v.label)))
          : ["Vàng 18K · Kim cương"];

      return {
        id: p.pro_id,
        name: p.name,
        price: minPrice.toLocaleString("vi-VN") + "đ",
        numericPrice: minPrice,
        originalPrice: origMinPrice.toLocaleString("vi-VN") + "đ",
        originalNumericPrice: origMinPrice,
        hasDiscount: maxDiscountPercent > 0 && origMinPrice > minPrice,
        discountPercent: maxDiscountPercent,
        tag: tags[idx % tags.length],
        category: p.categories?.name || "Nhẫn",
        catId: p.cat_id,
        variant: defVar ? defVar.label : variantsLabels[0],
        variants: variantsLabels,
        variantObjects,
        defaultVariantId: defVar ? defVar.id : null,
        stock: totalStock > 0 ? totalStock : 5,
        img: resolvedPrimaryImg,
        images: resolvedGallery,
        desc:
          p.description ||
          "Chế tác tinh xảo từ chất liệu quý hiếm kèm chứng thư kiểm định chất lượng tại SaiGon Jewelry.",
        createdAt: p.created_at,
      };
    }
  );

  return { categories, products };
}

// ==========================================
// 2. XÁC THỰC & ĐỒNG BỘ TÀI KHOẢN KHÁCH HÀNG SUPABASE
// ==========================================
export async function fetchCustomerProfileById(
  userId: string
): Promise<CustomerProfile> {
  const { data: users, error } = await supabase
    .from("users")
    .select("id,email,first_name,last_name,phone,is_active,roles,created_at")
    .eq("id", userId)
    .limit(1);

  if (error || !users || users.length === 0) {
    throw new Error("Tài khoản không tồn tại.");
  }
  const user = users[0];
  if (!user.is_active) {
    throw new Error("Tài khoản không tồn tại");
  }

  const [custRes, addrRes, ordRes] = await Promise.all([
    supabase
      .from("customers")
      .select("dob,created_at")
      .eq("user_id", userId)
      .limit(1),
    supabase
      .from("customer_addresses")
      .select("*")
      .eq("customer_id", userId)
      .order("is_default", { ascending: false })
      .order("address_id"),
    supabase
      .from("orders")
      .select("order_id,total_amount,status")
      .eq("customer_id", userId),
  ]);

  const customer = custRes.data?.[0] || null;
  const defaultAddr = addrRes.data?.[0] || null;
  const orders = ordRes.data || [];
  const validOrders = orders.filter((o: any) => o.status !== "cancelled");
  const totalSpent = validOrders.reduce(
    (sum: number, o: any) => sum + Number(o.total_amount || 0),
    0
  );
  // Tích điểm: 1 điểm cho mỗi 10.000đ chi tiêu (tối thiểu 1.200 điểm chào mừng thành viên)
  const points = Math.max(1200, Math.round(totalSpent / 10000));

  const createdDate = customer?.created_at || user.created_at;
  let joinDate = "10/2026";
  if (createdDate) {
    const d = new Date(createdDate);
    if (!isNaN(d.getTime())) {
      joinDate = `${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    }
  }

  return {
    id: user.id,
    email: user.email,
    name: fullName(user) || user.email.split("@")[0],
    phone: user.phone || "",
    dob: customer?.dob || "1995-05-20",
    address:
      defaultAddr?.address_line ||
      "123 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP.HCM",
    gender: "Nữ",
    ordersCount: orders.length,
    points,
    joinDate,
  };
}

export async function loginCustomer(
  emailInput: string,
  passwordInput: string
): Promise<CustomerProfile> {
  const mail = String(emailInput || "")
    .trim()
    .toLowerCase();
  if (!mail || !passwordInput) {
    throw new Error("Tài khoản hoặc mật khẩu không chính xác");
  }

  let users: any[] | null = null;
  try {
    const { data, error } = await supabase
      .from("users")
      .select("id,email,password_hash,is_active,roles")
      .ilike("email", mail)
      .limit(1);
    if (error) {
      throw new Error("Lỗi kết nối, vui lòng thử lại");
    }
    users = data;
  } catch {
    throw new Error("Lỗi kết nối, vui lòng thử lại");
  }

  const user = users?.[0];
  if (!user) {
    throw new Error("Tài khoản chưa được đăng ký");
  }

  if (!user.is_active) {
    throw new Error("Tài khoản không tồn tại");
  }

  const ok =
    user.password_hash &&
    (await bcrypt.compare(String(passwordInput), user.password_hash));
  if (!ok) {
    throw new Error("Tài khoản hoặc mật khẩu không chính xác");
  }

  if (Array.isArray(user.roles) && !user.roles.includes("CUSTOMER")) {
    throw new Error("Tài khoản hoặc mật khẩu không chính xác");
  }

  try {
    // Đảm bảo có bản ghi trong bảng customers
    await supabase
      .from("customers")
      .upsert(
        { user_id: user.id },
        { onConflict: "user_id", ignoreDuplicates: true }
      );

    const profile = await fetchCustomerProfileById(user.id);
    appStorage.setItem("jewels_mobile_uid", profile.id);
    localStorage.setItem("jewels_mobile_uid", profile.id);
    localStorage.setItem("jewels_user_email", profile.email);
    localStorage.setItem("jewels_user_id", profile.id);
    return profile;
  } catch {
    throw new Error("Lỗi kết nối, vui lòng thử lại");
  }
}

export async function registerCustomer(payload: {
  name: string;
  email: string;
  phone: string;
  password: string;
}): Promise<CustomerProfile> {
  const mail = String(payload.email || "")
    .trim()
    .toLowerCase();
  if (!mail || !/^[a-zA-Z0-9._%+-]+@gmail\.com$/.test(mail)) {
    throw new Error(
      "Email đăng ký phải có đầy đủ cú pháp @gmail.com (ví dụ: ban@gmail.com)."
    );
  }
  if (String(payload.password || "").length < 8) {
    throw new Error("Mật khẩu tối thiểu 8 ký tự.");
  }
  if (String(payload.name || "").trim().length < 2) {
    throw new Error("Vui lòng nhập họ và tên.");
  }
  const cleanPhone = String(payload.phone || "")
    .trim()
    .replace(/\D/g, "");
  if (!/^\d{10}$/.test(cleanPhone)) {
    throw new Error("Số điện thoại đăng ký phải có đúng 10 chữ số.");
  }

  const { data: existing } = await supabase
    .from("users")
    .select("id,is_active")
    .ilike("email", mail)
    .limit(1);
  if (existing && existing.length > 0) {
    if (!existing[0].is_active) {
      throw new Error(
        "Tài khoản đã bị khóa, liên hệ với nhân viên để được hỗ trợ hoặc sử dụng tên/email khác cho tài khoản"
      );
    }
    throw new Error("Tài khoản đã tồn tại");
  }

  const password_hash = await bcrypt.hash(payload.password, 10);
  const { data: inserted, error } = await supabase
    .from("users")
    .insert({
      email: mail,
      password_hash,
      roles: ["CUSTOMER"],
      phone: cleanPhone,
      ...splitName(payload.name),
    })
    .select("id");

  if (error || !inserted?.[0]) {
    throw new Error(error?.message || "Không thể tạo tài khoản.");
  }

  const newUid = inserted[0].id;
  await supabase.from("customers").insert({ user_id: newUid });

  const profile = await fetchCustomerProfileById(newUid);
  localStorage.setItem("jewels_mobile_uid", profile.id);
  localStorage.setItem("jewels_user_email", profile.email);
  localStorage.setItem("jewels_user_id", profile.id);
  return profile;
}

export async function checkUserActiveStatus(userId: string): Promise<boolean> {
  if (!userId) return true;
  try {
    const { data, error } = await supabase
      .from("users")
      .select("is_active")
      .eq("id", userId)
      .limit(1);
    if (error || !data || data.length === 0) return true;
    return Boolean(data[0].is_active);
  } catch {
    return true;
  }
}

export async function updateCustomerProfile(
  userId: string,
  payload: {
    name: string;
    phone: string;
    dob: string;
    address: string;
  }
): Promise<CustomerProfile> {
  if (String(payload.name || "").trim().length < 2) {
    throw new Error("Vui lòng nhập họ và tên hợp lệ.");
  }
  const cleanPhone = String(payload.phone || "")
    .trim()
    .replace(/\D/g, "");
  if (cleanPhone && !/^\d{10}$/.test(cleanPhone)) {
    throw new Error("Số điện thoại phải bao gồm đúng 10 chữ số.");
  }

  const { error: uErr } = await supabase
    .from("users")
    .update({
      ...splitName(payload.name),
      phone: cleanPhone || null,
    })
    .eq("id", userId);
  if (uErr) throw new Error(uErr.message);

  // Cập nhật ngày sinh trong bảng customers (ràng buộc đủ 18 tuổi giống Web)
  let formattedDob: string | null = null;
  if (payload.dob) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(payload.dob.trim())) {
      formattedDob = payload.dob.trim();
    } else {
      const m = payload.dob.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (m) {
        formattedDob = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
      }
    }
    if (formattedDob) {
      const maxYear = new Date().getFullYear() - 18;
      const birthYear = parseInt(formattedDob.slice(0, 4), 10);
      if (isNaN(birthYear) || birthYear > maxYear || birthYear < 1900) {
        throw new Error(
          `Ngày sinh không hợp lệ: Năm sinh phải từ năm ${maxYear} trở về trước (đủ 18 tuổi trở lên).`
        );
      }
    }
  }
  await supabase
    .from("customers")
    .upsert(
      { user_id: userId, dob: formattedDob },
      { onConflict: "user_id" }
    );

  // Cập nhật địa chỉ mặc định trong bảng customer_addresses
  if (payload.address && payload.address.trim()) {
    const { data: existingAddrs } = await supabase
      .from("customer_addresses")
      .select("address_id")
      .eq("customer_id", userId)
      .order("is_default", { ascending: false })
      .limit(1);

    if (existingAddrs && existingAddrs.length > 0) {
      await supabase
        .from("customer_addresses")
        .update({
          recipient_name: payload.name.trim(),
          phone: cleanPhone || "0900000000",
          address_line: payload.address.trim(),
          is_default: true,
        })
        .eq("address_id", existingAddrs[0].address_id);
    } else {
      await supabase.from("customer_addresses").insert({
        customer_id: userId,
        recipient_name: payload.name.trim(),
        phone: cleanPhone || "0900000000",
        address_line: payload.address.trim(),
        is_default: true,
      });
    }
  }

  return fetchCustomerProfileById(userId);
}

export async function updateCustomerPassword(
  userId: string,
  currentPass: string,
  newPass: string
): Promise<void> {
  if (newPass.length < 8) {
    throw new Error("Mật khẩu mới phải có ít nhất 8 ký tự.");
  }
  const { data: users, error } = await supabase
    .from("users")
    .select("password_hash")
    .eq("id", userId)
    .limit(1);
  if (error || !users?.[0]) {
    throw new Error("Không tìm thấy tài khoản.");
  }
  const ok = await bcrypt.compare(currentPass, users[0].password_hash || "");
  if (!ok) {
    throw new Error("Mật khẩu hiện tại chưa chính xác.");
  }
  if (newPass === currentPass || (await bcrypt.compare(newPass, users[0].password_hash || ""))) {
    throw new Error("Mật khẩu trùng với mật khẩu hiện tại");
  }
  const hashed = await bcrypt.hash(newPass, 10);
  const { error: rpcErr } = await supabase.rpc("app_set_password_hash", {
    p_user_id: userId,
    p_hash: hashed,
  });
  if (rpcErr) {
    // Fallback update directly if RPC not needed
    const { error: upErr } = await supabase
      .from("users")
      .update({ password_hash: hashed })
      .eq("id", userId);
    if (upErr) throw new Error(upErr.message);
  }
}

// ---------- SỔ ĐỊA CHỈ KHÁCH HÀNG (ĐỒNG BỘ WEB) ----------
export async function fetchCustomerAddresses(userId: string): Promise<DbAddress[]> {
  const { data, error } = await supabase
    .from("customer_addresses")
    .select("address_id,recipient_name,phone,address_line,is_default")
    .eq("customer_id", userId)
    .order("is_default", { ascending: false })
    .order("address_id", { ascending: true });
  if (error) throw new Error("Cập nhật dữ liệu thất bại");
  return (data || []).map((a: any) => ({
    address_id: Number(a.address_id),
    recipient_name: String(a.recipient_name || ""),
    phone: String(a.phone || ""),
    address_line: String(a.address_line || ""),
    is_default: Boolean(a.is_default),
  }));
}

export async function saveCustomerAddress(
  userId: string,
  payload: {
    recipient_name: string;
    phone: string;
    address_line: string;
    is_default: boolean;
  },
  editId?: number | null
): Promise<DbAddress[]> {
  const recipient_name = String(payload.recipient_name || "").trim();
  const phone = String(payload.phone || "").trim().replace(/\D/g, "");
  const address_line = String(payload.address_line || "").trim();
  const is_default = Boolean(payload.is_default);

  if (!recipient_name) throw new Error("Vui lòng nhập tên người nhận.");
  if (!/^\d{10}$/.test(phone)) throw new Error("Số điện thoại phải bao gồm đúng 10 chữ số.");
  if (!address_line) throw new Error("Vui lòng nhập địa chỉ nhận hàng.");

  const currentList = await fetchCustomerAddresses(userId);
  const norm = address_line.replace(/\s+/g, " ").toLowerCase();
  const isDup = currentList.some(
    (a) =>
      String(a.address_id) !== String(editId || "") &&
      a.address_line.trim().replace(/\s+/g, " ").toLowerCase() === norm
  );
  if (isDup) {
    throw new Error("Địa chỉ đã tồn tại trong danh địa chỉ của bạn. Vui lòng nhập lại");
  }

  await supabase
    .from("customers")
    .upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });

  if (is_default) {
    let q = supabase
      .from("customer_addresses")
      .update({ is_default: false })
      .eq("customer_id", userId);
    if (editId) q = q.neq("address_id", editId);
    await q;
  }

  if (editId) {
    const { error } = await supabase
      .from("customer_addresses")
      .update({ recipient_name, phone, address_line, is_default })
      .eq("address_id", editId)
      .eq("customer_id", userId);
    if (error) throw new Error("Cập nhật dữ liệu thất bại");
  } else {
    const { error } = await supabase.from("customer_addresses").insert({
      customer_id: userId,
      recipient_name,
      phone,
      address_line,
      is_default,
    });
    if (error) throw new Error("Cập nhật dữ liệu thất bại");
  }

  return fetchCustomerAddresses(userId);
}

export async function deleteCustomerAddress(
  userId: string,
  addressId: number
): Promise<DbAddress[]> {
  const { error } = await supabase
    .from("customer_addresses")
    .delete()
    .eq("address_id", addressId)
    .eq("customer_id", userId);
  if (error) throw new Error("Cập nhật dữ liệu thất bại");
  return fetchCustomerAddresses(userId);
}

// ==========================================
// 3. ĐỒNG BỘ GIỎ HÀNG & ĐƠN HÀNG VỚI SUPABASE
// ==========================================
async function getOrCreateCartId(userId: string): Promise<number> {
  const { data: existing } = await supabase
    .from("carts")
    .select("cart_id")
    .eq("customer_id", userId)
    .limit(1);
  if (existing && existing.length > 0) {
    return existing[0].cart_id;
  }
  const { data: created, error } = await supabase
    .from("carts")
    .insert({ customer_id: userId, status: "empty" })
    .select("cart_id");
  if (error || !created?.[0]) {
    throw new Error(error?.message || "Không thể khởi tạo giỏ hàng.");
  }
  return created[0].cart_id;
}

export async function fetchCustomerCart(userId: string): Promise<DbCartItem[]> {
  const cartId = await getOrCreateCartId(userId);
  const { data: rows } = await supabase
    .from("cart_items")
    .select(
      "cart_item_id,quantity,variant_id,product_variants(variant_id,pro_id,material,gemstone,size,price,stock_quantity,is_active,products(name,is_active))"
    )
    .eq("cart_id", cartId)
    .order("cart_item_id");

  if (!rows || rows.length === 0) return [];

  const proIds = Array.from(
    new Set(
      rows
        .map((r: any) => r.product_variants?.pro_id)
        .filter(Boolean)
    )
  );

  const [{ data: imgs }, { data: allVariants }, realtimeDiscounts] =
    await Promise.all([
      supabase
        .from("product_images")
        .select("pro_id,variant_id,image_url,is_primary")
        .in("pro_id", proIds)
        .order("img_id"),
      supabase
        .from("product_variants")
        .select("variant_id,pro_id,material,gemstone,size,price,stock_quantity,is_active")
        .in("pro_id", proIds)
        .eq("is_active", true)
        .order("variant_id"),
      fetchRealtimeVariantDiscounts(),
    ]);

  const imgMap: Record<number, any[]> = {};
  (imgs || []).forEach((i: any) => {
    if (!imgMap[i.pro_id]) imgMap[i.pro_id] = [];
    imgMap[i.pro_id].push(i);
  });

  const variantsByPro: Record<number, DbVariant[]> = {};
  (allVariants || []).forEach((sv: any) => {
    const svOrig = Number(sv.price || 0);
    const svDisc = realtimeDiscounts[sv.variant_id];
    const svDiscPct = svDisc ? svDisc.discountPercent : 0;
    const svFinal =
      svDiscPct > 0
        ? Math.round((svOrig * (100 - svDiscPct)) / 100)
        : svOrig;
    if (!variantsByPro[sv.pro_id]) variantsByPro[sv.pro_id] = [];
    variantsByPro[sv.pro_id].push({
      id: sv.variant_id,
      material: sv.material || null,
      gemstone: sv.gemstone || null,
      size: sv.size === null || sv.size === undefined ? null : Number(sv.size),
      price: svFinal,
      originalPrice: svOrig,
      discountPercent: svDiscPct,
      hasDiscount: svDiscPct > 0,
      stock: Number(sv.stock_quantity || 0),
      label: formatVariantLabel(sv),
    });
  });

  return rows
    .filter((r: any) => r.product_variants)
    .map((r: any) => {
      const v = r.product_variants;
      const pImgs = imgMap[v.pro_id] || [];
      const chosenImg =
        pImgs.find((i) => i.variant_id === v.variant_id) ||
        pImgs.find((i) => i.is_primary) ||
        pImgs[0];
      const origPrice = Number(v.price || 0);
      const disc = realtimeDiscounts[v.variant_id];
      const discPct = disc ? disc.discountPercent : 0;
      const finalPrice =
        discPct > 0
          ? Math.round((origPrice * (100 - discPct)) / 100)
          : origPrice;
      return {
        id: r.cart_item_id,
        variantId: v.variant_id,
        productId: v.pro_id,
        name: v.products?.name || "Trang sức SaiGon Jewelry",
        price: finalPrice,
        originalPrice: origPrice,
        discountPercent: discPct,
        hasDiscount: discPct > 0,
        img: resolveImageUrl(chosenImg?.image_url, v.pro_id),
        qty: Number(r.quantity || 1),
        variant: formatVariantLabel(v),
        stock: Number(v.stock_quantity || 0),
        variants: variantsByPro[v.pro_id] || [],
      };
    });
}

export async function changeCartItemVariantInDb(
  userId: string,
  cartItemId: number,
  newVariantId: number,
  currentQty: number
): Promise<DbCartItem[]> {
  const cartId = await getOrCreateCartId(userId);
  const { data: targetVarRows } = await supabase
    .from("product_variants")
    .select("variant_id,stock_quantity,is_active")
    .eq("variant_id", newVariantId)
    .limit(1);
  const targetVar = targetVarRows?.[0];
  if (!targetVar || !targetVar.is_active) {
    throw new Error("Loại sản phẩm không còn kinh doanh.");
  }
  const maxStock = Number(targetVar.stock_quantity || 0);
  if (maxStock <= 0) {
    throw new Error("Loại sản phẩm này hiện đã hết hàng.");
  }

  const { data: existingRows } = await supabase
    .from("cart_items")
    .select("cart_item_id,quantity")
    .eq("cart_id", cartId)
    .eq("variant_id", newVariantId)
    .neq("cart_item_id", cartItemId)
    .limit(1);

  if (existingRows && existingRows.length > 0) {
    const existing = existingRows[0];
    const mergedQty = Math.min(maxStock, Number(existing.quantity || 0) + Math.max(1, currentQty));
    await supabase
      .from("cart_items")
      .update({ quantity: mergedQty })
      .eq("cart_item_id", existing.cart_item_id);
    await supabase
      .from("cart_items")
      .delete()
      .eq("cart_item_id", cartItemId);
  } else {
    const safeQty = Math.min(maxStock, Math.max(1, currentQty));
    await supabase
      .from("cart_items")
      .update({ variant_id: newVariantId, quantity: safeQty })
      .eq("cart_item_id", cartItemId);
  }
  return fetchCustomerCart(userId);
}

export async function addCartItemToDb(
  userId: string,
  variantId: number,
  qty: number
): Promise<DbCartItem[]> {
  const cartId = await getOrCreateCartId(userId);
  const { data: existing } = await supabase
    .from("cart_items")
    .select("cart_item_id,quantity")
    .eq("cart_id", cartId)
    .eq("variant_id", variantId)
    .limit(1);

  if (existing && existing.length > 0) {
    const newQty = Number(existing[0].quantity || 0) + qty;
    await supabase
      .from("cart_items")
      .update({ quantity: newQty })
      .eq("cart_item_id", existing[0].cart_item_id);
  } else {
    await supabase.from("cart_items").insert({
      cart_id: cartId,
      variant_id: variantId,
      quantity: qty,
    });
  }
  await supabase
    .from("carts")
    .update({ status: "active", updated_at: new Date().toISOString() })
    .eq("cart_id", cartId);

  return fetchCustomerCart(userId);
}

export async function updateCartItemQtyInDb(
  userId: string,
  cartItemId: number,
  newQty: number
): Promise<DbCartItem[]> {
  if (newQty <= 0) {
    return removeCartItemFromDb(userId, cartItemId);
  }
  await supabase
    .from("cart_items")
    .update({ quantity: newQty })
    .eq("cart_item_id", cartItemId);
  return fetchCustomerCart(userId);
}

export async function removeCartItemFromDb(
  userId: string,
  cartItemId: number
): Promise<DbCartItem[]> {
  const cartId = await getOrCreateCartId(userId);
  await supabase
    .from("cart_items")
    .delete()
    .eq("cart_item_id", cartItemId)
    .eq("cart_id", cartId);
  return fetchCustomerCart(userId);
}

export async function createOrderInDb(
  userId: string,
  profile: CustomerProfile,
  items: DbCartItem[],
  paymentMethod: "cod" | "card" | "ewallet",
  discountId?: number | null,
  discountAmountInput: number = 0
): Promise<{
  orderCode: string;
  orderId: number;
  invoiceId?: number | null;
  invoiceCode?: string | null;
}> {
  if (!items || items.length === 0) {
    throw new Error("Giỏ hàng đang trống.");
  }

  // Hàm hoàn lại tồn kho nếu đơn hàng bị lỗi hoặc có sản phẩm khác không đủ hàng
  const rollbackStock = async (
    deducted: { variantId: number; qty: number }[]
  ) => {
    for (const d of deducted) {
      try {
        const { data: rows } = await supabase
          .from("product_variants")
          .select("stock_quantity")
          .eq("variant_id", d.variantId)
          .limit(1);
        if (rows?.[0]) {
          const cur = Math.max(0, Number(rows[0].stock_quantity ?? 0));
          await supabase
            .from("product_variants")
            .update({ stock_quantity: cur + d.qty })
            .eq("variant_id", d.variantId);
        }
      } catch {}
    }
  };

  // 1. KIỂM TRA & TRỪ KHO NGUYÊN TỬ (OPTIMISTIC LOCK / CAS) CHỐNG BÁN VƯỢT TỒN KHO (RACE CONDITION)
  const deductedItems: { variantId: number; qty: number }[] = [];
  for (const item of items) {
    if (!item.variantId) continue;
    let deductedSuccess = false;

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: vRows, error: vErr } = await supabase
        .from("product_variants")
        .select("variant_id,stock_quantity,is_active")
        .eq("variant_id", item.variantId)
        .limit(1);

      if (vErr) {
        await rollbackStock(deductedItems);
        throw new Error("Lỗi kết nối khi kiểm tra tồn kho, vui lòng thử lại.");
      }

      const vRow = vRows?.[0];
      const currentStock = Math.max(0, Number(vRow?.stock_quantity ?? 0));
      if (!vRow || vRow.is_active === false || currentStock < item.qty) {
        await rollbackStock(deductedItems);
        throw new Error(
          `"${item.name}" không đủ hàng (còn ${currentStock}). Vui lòng cập nhật lại giỏ hàng.`
        );
      }

      // Cập nhật có điều kiện: chỉ thành công nếu stock_quantity tại DB vẫn bằng đúng currentStock
      const { data: updatedRows, error: upErr } = await supabase
        .from("product_variants")
        .update({ stock_quantity: currentStock - item.qty })
        .eq("variant_id", item.variantId)
        .eq("stock_quantity", currentStock)
        .gte("stock_quantity", item.qty)
        .select("variant_id,stock_quantity");

      if (upErr) {
        await rollbackStock(deductedItems);
        throw new Error("Không thể cập nhật tồn kho: " + upErr.message);
      }

      if (updatedRows && updatedRows.length > 0) {
        deductedItems.push({ variantId: item.variantId, qty: item.qty });
        deductedSuccess = true;
        break;
      }
      // Nếu updatedRows rỗng => có khách hàng khác vừa mua cùng mili-giây -> lặp lại để đọc tồn kho mới nhất
    }

    if (!deductedSuccess) {
      await rollbackStock(deductedItems);
      throw new Error(
        `"${item.name}" vừa được khách hàng khác đặt mua hết. Vui lòng kiểm tra lại giỏ hàng.`
      );
    }
  }

  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const discountAmount = Math.max(
    0,
    Math.min(subtotal, Math.round(discountAmountInput || 0))
  );
  const taxable = Math.max(0, subtotal - discountAmount);
  const vatRate = 8;
  const vatAmount = Math.round(taxable * (vatRate / 100));
  const shipping = taxable === 0 || taxable >= 10000000 ? 0 : 83500;
  const total = taxable + vatAmount + shipping;
  const dbMethod =
    paymentMethod === "card"
      ? "credit_card"
      : paymentMethod === "ewallet"
        ? "e_wallet"
        : "cod";
  const isPaidOnline = dbMethod !== "cod";

  let orderId: number | null = null;

  try {
    await supabase
      .from("customers")
      .upsert(
        { user_id: userId },
        { onConflict: "user_id", ignoreDuplicates: true }
      );

    const orderInsertPayload: Record<string, any> = {
      customer_id: userId,
      cus_name: profile.name,
      cus_phone: profile.phone || "0900000000",
      address: profile.address || "123 Nguyễn Huệ, Quận 1, TP.HCM",
      status: isPaidOnline ? "processing" : "pending",
      shipping_fee: shipping,
      discount_amount: discountAmount,
      total_amount: total,
    };
    if (discountId) {
      orderInsertPayload.discount_id = discountId;
    }

    const { data: orderRows, error: ordErr } = await supabase
      .from("orders")
      .insert(orderInsertPayload)
      .select("order_id");

    if (ordErr || !orderRows?.[0]) {
      throw new Error(ordErr?.message || "Không thể tạo đơn hàng.");
    }

    orderId = orderRows[0].order_id;

    // Lưu chi tiết đơn hàng
    const orderItemsPayload = items
      .filter((i) => i.variantId)
      .map((i) => ({
        order_id: orderId,
        variant_id: i.variantId,
        quantity: i.qty,
        unit_price: i.price,
        subtotal: i.price * i.qty,
        product_name: i.name,
        material: i.variant.split("·")[0]?.trim() || "Vàng 18K",
        image_url: i.img,
      }));

    if (orderItemsPayload.length > 0) {
      const { error: oiErr } = await supabase
        .from("order_items")
        .insert(orderItemsPayload);
      if (oiErr) throw new Error(oiErr.message);
    }

    const { error: payErr } = await supabase.from("payments").insert({
      order_id: orderId,
      method: dbMethod,
      amount: total,
      status: isPaidOnline ? "completed" : "pending",
    });
    if (payErr) throw new Error(payErr.message);
  } catch (err) {
    // Rollback hoàn kho & xóa đơn dở dang nếu có lỗi ghi DB
    if (orderId) {
      await supabase.from("orders").delete().eq("order_id", orderId);
    }
    await rollbackStock(deductedItems);
    throw err;
  }

  // 2. TỰ ĐỘNG XUẤT HÓA ĐƠN (INVOICES & INVOICE_DETAIL) KHI THANH TOÁN ONLINE GIỐNG WEB
  let invoiceId: number | null = null;
  let invoiceCode: string | null = null;
  if (isPaidOnline && orderId) {
    try {
      const { data: invRows } = await supabase
        .from("invoices")
        .insert({
          order_id: orderId,
          buyer_name: profile.name,
          buyer_phone: profile.phone || "0900000000",
          buyer_address: profile.address || "123 Nguyễn Huệ, Quận 1, TP.HCM",
          vat_rate: vatRate,
          vat_amount: vatAmount,
          discount_amount: discountAmount,
          total_price: total,
          invoice_date: new Date().toISOString(),
        })
        .select("invoice_id");

      if (invRows?.[0]?.invoice_id) {
        invoiceId = invRows[0].invoice_id;
        invoiceCode = `HD-${String(invoiceId).padStart(5, "0")}`;
        const invDetails = items
          .filter((i) => i.variantId)
          .map((i) => ({
            invoice_id: invoiceId,
            variant_id: i.variantId,
            product_name: i.name,
            quantity: i.qty,
            unit_price: i.price,
            subtotal: i.price * i.qty,
          }));
        if (invDetails.length > 0) {
          await supabase.from("invoice_detail").insert(invDetails);
        }
      }
    } catch {
      // Không làm gián đoạn đơn hàng đã tạo nếu bảng invoices gặp lỗi phụ
    }
  }

  // Chỉ xóa những món hàng đã được chọn mua khỏi giỏ hàng (giữ lại các món chưa chọn)
  const cartId = await getOrCreateCartId(userId);
  const dbCartItemIds = items
    .map((i) => i.id)
    .filter((id) => typeof id === "number" && id > 0 && id < 1000000000);
  if (dbCartItemIds.length > 0) {
    await supabase
      .from("cart_items")
      .delete()
      .eq("cart_id", cartId)
      .in("cart_item_id", dbCartItemIds);
  }

  return {
    orderId: orderId!,
    orderCode: `HD${String(orderId!).padStart(6, "0")}`,
    invoiceId,
    invoiceCode,
  };
}

// ==========================================
// QUẢN LÝ VOUCHER HỆ THỐNG & GIỮ CHỖ VOUCHER TRÊN SUPABASE
// ==========================================
export async function fetchActiveVouchers(): Promise<DbVoucher[]> {
  const [vRes, dRes] = await Promise.all([
    supabase
      .from("discount_by_voucher")
      .select(
        "discount_id,voucher_name,discount_percentage,usage_limit,times_used,limit_per_cus"
      )
      .order("discount_id"),
    supabase
      .from("discounts")
      .select("discount_id,name,code,begin_date,end_date,is_active"),
  ]);

  const discountsMap = new Map<number, any>();
  (dRes.data || []).forEach((d: any) => {
    discountsMap.set(Number(d.discount_id), d);
  });

  const now = new Date();
  const result: DbVoucher[] = [];

  for (const row of vRes.data || []) {
    const dId = Number(row.discount_id);
    const parentDisc = discountsMap.get(dId);

    // Nếu mã voucher trong bảng discounts có is_active === false hoặc đã hết hạn thì không hiển thị
    if (parentDisc && parentDisc.is_active === false) {
      continue;
    }
    if (parentDisc?.end_date) {
      const endD = new Date(parentDisc.end_date);
      if (!isNaN(endD.getTime()) && endD.getTime() + 86400000 < now.getTime()) {
        continue;
      }
    }

    const usageLimit = Number(row.usage_limit ?? 100);
    const timesUsed = Math.max(0, Number(row.times_used ?? 0));
    const remainingCount = Math.max(0, usageLimit - timesUsed);

    result.push({
      discountId: dId,
      voucherName: String(
        row.voucher_name || parentDisc?.name || `Voucher #${dId}`
      ),
      code: String(
        parentDisc?.code || row.voucher_name || `VOUCHER${dId}`
      ).toUpperCase(),
      discountPercentage: Number(row.discount_percentage ?? 10),
      usageLimit,
      timesUsed,
      remainingCount,
      limitPerCus: Number(row.limit_per_cus ?? 1),
      endDate: parentDisc?.end_date || null,
      isActive: true,
    });
  }

  return result;
}

export async function reserveVoucherInDb(
  discountId: number
): Promise<DbVoucher[]> {
  const { data: rows, error } = await supabase
    .from("discount_by_voucher")
    .select("discount_id,usage_limit,times_used")
    .eq("discount_id", discountId)
    .limit(1);

  if (error || !rows?.[0]) {
    throw new Error("Không thể tải dữ liệu voucher.");
  }

  const row = rows[0];
  const usageLimit = Number(row.usage_limit ?? 100);
  const currentUsed = Math.max(0, Number(row.times_used ?? 0));
  if (currentUsed >= usageLimit) {
    throw new Error("Mã voucher này đã hết lượt sử dụng.");
  }

  await supabase
    .from("discount_by_voucher")
    .update({ times_used: currentUsed + 1 })
    .eq("discount_id", discountId);

  return fetchActiveVouchers();
}

export async function releaseVoucherInDb(
  discountId: number
): Promise<DbVoucher[]> {
  const { data: rows } = await supabase
    .from("discount_by_voucher")
    .select("discount_id,times_used")
    .eq("discount_id", discountId)
    .limit(1);

  if (rows?.[0]) {
    const currentUsed = Math.max(0, Number(rows[0].times_used ?? 0));
    const nextUsed = Math.max(0, currentUsed - 1);
    await supabase
      .from("discount_by_voucher")
      .update({ times_used: nextUsed })
      .eq("discount_id", discountId);
  }

  return fetchActiveVouchers();
}

// ==========================================
// ĐÁNH GIÁ ĐIỀU KIỆN MÃ KHUYẾN MÃI & ƯU ĐÃI GIỐNG WEB (HÌNH 4)
// ==========================================
export async function fetchAvailablePromotionsForCheckout(
  items: DbCartItem[],
  userId: string
): Promise<DbPromotion[]> {
  const today = new Date().toISOString().slice(0, 10);
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);

  const { data: rawDiscounts } = await supabase
    .from("discounts")
    .select(
      "discount_id,name,code,begin_date,end_date,is_active,discount_by_voucher(*),discount_by_invoice(*),discount_by_product(*)"
    )
    .eq("is_active", true);

  const activeDiscounts = (rawDiscounts || []).filter((d: any) => {
    if (!d.code || !String(d.code).trim()) return false;
    const startOk = !d.begin_date || d.begin_date <= today;
    const endOk = !d.end_date || d.end_date >= today;
    return startOk && endOk;
  });

  if (!activeDiscounts.length) return [];

  const list = (x: any) => ([] as any[]).concat(x || []).filter(Boolean);

  // Lấy tên sản phẩm mục tiêu cho discount_by_product
  const allVarIds: number[] = [];
  activeDiscounts.forEach((d: any) => {
    list(d.discount_by_product).forEach((p: any) => {
      if (p.variant_id) allVarIds.push(Number(p.variant_id));
    });
  });

  const varNameMap: Record<number, string> = {};
  if (allVarIds.length) {
    try {
      const { data: vRows } = await supabase
        .from("product_variants")
        .select("variant_id,pro_id,products(name)")
        .in("variant_id", Array.from(new Set(allVarIds)));
      (vRows || []).forEach((v: any) => {
        varNameMap[v.variant_id] =
          v.products?.name || `Sản phẩm #${v.pro_id}`;
      });
    } catch {}
  }

  // Đếm số lần khách hàng đã dùng mỗi mã (loại trừ đơn đã hủy)
  const userOrderCounts: Record<number, number> = {};
  if (userId) {
    try {
      const { data: uOrders } = await supabase
        .from("orders")
        .select("discount_id")
        .eq("customer_id", userId)
        .neq("status", "cancelled")
        .not("discount_id", "is", null);
      (uOrders || []).forEach((o: any) => {
        if (o.discount_id) {
          userOrderCounts[o.discount_id] =
            (userOrderCounts[o.discount_id] || 0) + 1;
        }
      });
    } catch {}
  }

  const evaluated: DbPromotion[] = activeDiscounts.map((d: any) => {
    const voucher = list(d.discount_by_voucher)[0];
    const invoice = list(d.discount_by_invoice)[0];
    const products = list(d.discount_by_product);

    let eligible = true;
    let reason = "Đủ điều kiện áp dụng";
    let missingAmount = 0;
    const targetProductNames: string[] = [];

    products.forEach((p: any) => {
      const name = varNameMap[p.variant_id];
      if (name && !targetProductNames.includes(name)) {
        targetProductNames.push(name);
      }
    });

    // 1. Kiểm tra giới hạn lượt dùng voucher
    if (voucher) {
      if (
        voucher.usage_limit != null &&
        Number(voucher.times_used || 0) >= Number(voucher.usage_limit)
      ) {
        eligible = false;
        reason = "Mã giảm giá đã hết lượt sử dụng";
      } else if (
        voucher.limit_per_cus != null &&
        (userOrderCounts[d.discount_id] || 0) >= Number(voucher.limit_per_cus)
      ) {
        eligible = false;
        reason = "Bạn đã dùng hết lượt cho mã này";
      }
    }

    // 2. Tính mức giảm theo sản phẩm
    let productDiscount = 0;
    const matchedLines: DbCartItem[] = [];
    if (products.length) {
      products.forEach((rule: any) => {
        const line = items.find((l) => l.variantId === Number(rule.variant_id));
        if (line) {
          const lineSub = line.price * line.qty;
          productDiscount += Math.round(
            (lineSub * Number(rule.discount_percentage)) / 100
          );
          matchedLines.push(line);
        }
      });
    }

    // 3. Tính mức giảm theo hóa đơn
    let invoiceDiscount = 0;
    let invoiceMet = false;
    let minInvoice = 0;
    if (invoice) {
      minInvoice = Number(invoice.min_total_price || 0);
      invoiceMet =
        invoice.condition_type === "exact"
          ? subtotal === minInvoice
          : subtotal >= minInvoice;
      if (invoiceMet) {
        invoiceDiscount = Math.round(
          (subtotal * Number(invoice.discount_percentage)) / 100
        );
      } else {
        missingAmount = Math.max(0, minInvoice - subtotal);
      }
    }

    // 4. Mức giảm voucher toàn đơn
    let voucherDiscount = 0;
    if (voucher && Number(voucher.discount_percentage) > 0) {
      voucherDiscount = Math.round(
        (subtotal * Number(voucher.discount_percentage)) / 100
      );
    }

    const totalDiscount = voucherDiscount + productDiscount + invoiceDiscount;

    // Phân loại kiểu khuyến mãi giống hệt web
    let type: "voucher" | "invoice" | "product" | "combo" = "voucher";
    let desc = "";
    const prodLabel = targetProductNames.length
      ? targetProductNames.join(", ")
      : "sản phẩm chỉ định";

    if (products.length && invoice) {
      type = "combo";
      const pDisc = products[0]?.discount_percentage || 10;
      const iDisc = invoice.discount_percentage || 5;
      desc = `Giảm ${pDisc}% cho ${prodLabel} & Giảm thêm ${iDisc}% cho đơn từ ${minInvoice.toLocaleString("vi-VN")}đ`;
      if (eligible) {
        const hasMatchedProduct = matchedLines.length > 0;
        if (hasMatchedProduct && invoiceMet) {
          eligible = true;
          reason = "Đủ tất cả điều kiện combo (sản phẩm & hóa đơn)";
        } else {
          eligible = false;
          if (!hasMatchedProduct && !invoiceMet) {
            reason = `Cần có "${prodLabel}" trong giỏ VÀ mua thêm ${missingAmount.toLocaleString("vi-VN")}đ`;
          } else if (!hasMatchedProduct) {
            reason = `Cần có "${prodLabel}" trong giỏ hàng để áp dụng combo`;
          } else {
            reason = `Cần mua thêm ${missingAmount.toLocaleString("vi-VN")}đ để đạt mức ${minInvoice.toLocaleString("vi-VN")}đ`;
          }
        }
      }
    } else if (invoice) {
      type = "invoice";
      desc = `Giảm ${invoice.discount_percentage}% cho đơn hàng từ ${minInvoice.toLocaleString("vi-VN")}đ`;
      if (eligible) {
        if (invoiceMet) {
          eligible = true;
          reason = "Đơn hàng đủ điều kiện áp dụng";
        } else {
          eligible = false;
          reason = `Đơn tối thiểu ${minInvoice.toLocaleString("vi-VN")}đ (còn thiếu ${missingAmount.toLocaleString("vi-VN")}đ)`;
        }
      }
    } else if (products.length) {
      type = "product";
      const pDisc = products[0]?.discount_percentage || 10;
      desc = `Giảm ${pDisc}% cho ${prodLabel}`;
      if (eligible) {
        if (matchedLines.length > 0) {
          eligible = true;
          reason = "Có sản phẩm áp dụng trong giỏ hàng";
        } else {
          eligible = false;
          reason = `Áp dụng khi giỏ hàng có "${prodLabel}"`;
        }
      }
    } else {
      type = "voucher";
      const vDisc = voucher?.discount_percentage || 10;
      desc = `Giảm ${vDisc}% cho toàn bộ đơn hàng`;
      if (eligible) {
        eligible = true;
        reason = "Mã áp dụng cho toàn bộ đơn hàng";
      }
    }

    const calculatedDiscountAmount = eligible
      ? Math.min(totalDiscount, subtotal)
      : 0;
    const usageLimit = voucher ? Number(voucher.usage_limit ?? 100) : undefined;
    const timesUsed = voucher ? Math.max(0, Number(voucher.times_used ?? 0)) : undefined;
    const remainingCount =
      usageLimit !== undefined && timesUsed !== undefined
        ? Math.max(0, usageLimit - timesUsed)
        : undefined;

    return {
      id: Number(d.discount_id),
      code: String(d.code).toUpperCase(),
      name: String(d.name || voucher?.voucher_name || d.code),
      description: desc,
      type,
      eligible,
      discountAmount: calculatedDiscountAmount,
      potentialDiscount: totalDiscount,
      reason,
      minTotal: minInvoice || null,
      missingAmount,
      endDate: d.end_date || null,
      percent: Number(
        invoice?.discount_percentage ||
          voucher?.discount_percentage ||
          products[0]?.discount_percentage ||
          0
      ),
      hasVoucherRule: Boolean(voucher),
      usageLimit,
      timesUsed,
      remainingCount,
    };
  });

  // Sắp xếp ưu tiên giống Web: Đủ điều kiện xếp trên -> Tiết kiệm nhiều nhất -> Thiếu ít nhất
  evaluated.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    if (a.eligible) return b.discountAmount - a.discountAmount;
    return (a.missingAmount || Infinity) - (b.missingAmount || Infinity);
  });

  return evaluated;
}

export async function fetchCustomerNotifications(
  userId: string
): Promise<DbNotification[]> {
  const { data: orders } = await supabase
    .from("orders")
    .select("order_id,order_date,status,total_amount,order_items(product_name)")
    .eq("customer_id", userId)
    .order("order_date", { ascending: false })
    .limit(5);

  const dynamicNotifs: DbNotification[] = (orders || []).map(
    (o: any, idx: number) => {
      const firstProd =
        o.order_items?.[0]?.product_name || "Trang sức SaiGon Jewelry";
      const code = `HD${String(o.order_id).padStart(6, "0")}`;
      const statusTitle =
        o.status === "delivered"
          ? "GIAO HÀNG THÀNH CÔNG"
          : o.status === "cancelled"
            ? "ĐƠN HÀNG ĐÃ HỦY"
            : "ĐƠN HÀNG CỦA BẠN ĐÃ ĐƯỢC XÁC NHẬN";
      const statusBody =
        o.status === "delivered"
          ? `${firstProd} – Mã đơn ${code} đã được giao thành công.`
          : o.status === "cancelled"
            ? `Đơn hàng ${code} (${firstProd}) đã được hủy.`
            : `${firstProd} – Mã đơn ${code} đang được xử lý (${Number(o.total_amount || 0).toLocaleString("vi-VN")}đ).`;
      const d = o.order_date ? new Date(o.order_date) : new Date();
      const timeStr = !isNaN(d.getTime())
        ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
        : "Hôm nay";

      return {
        id: 100 + o.order_id,
        title: statusTitle,
        body: statusBody,
        time: timeStr,
        read: idx > 1,
      };
    }
  );

  const defaultNotifs: DbNotification[] = [
    {
      id: 2,
      title: "KHUYẾN MÃI ĐẶC BIỆT CUỐI TUẦN",
      body: "Giảm 10% khi nhập mã WELCOME10 tại SaiGon Jewelry.",
      time: "14/11/2026 14:00",
      read: false,
    },
    {
      id: 5,
      title: "SAIGON JEWELRY – THÔNG BÁO HỆ THỐNG",
      body: "Tài khoản của bạn đã được đồng bộ dữ liệu trực tiếp với hệ thống Supabase.",
      time: "14/11/2026 10:00",
      read: true,
    },
  ];

  return [...dynamicNotifs, ...defaultNotifs];
}

// ==========================================
// LƯU TRỮ BỀN VỮNG TRẠNG THÁI ĐÃ ĐỌC THÔNG BÁO (LOCALSTORAGE + ANDROID SHAREDPREFERENCES)
// ==========================================
export const appStorage = {
  getItem(key: string): string | null {
    try {
      const w = typeof window !== "undefined" ? (window as any) : null;
      if (w?.AndroidStorage && typeof w.AndroidStorage.getItem === "function") {
        const nativeVal = w.AndroidStorage.getItem(key);
        if (
          nativeVal !== null &&
          nativeVal !== undefined &&
          String(nativeVal) !== ""
        ) {
          return String(nativeVal);
        }
      }
      if (typeof localStorage !== "undefined") {
        return localStorage.getItem(key);
      }
    } catch {}
    return null;
  },
  setItem(key: string, value: string): void {
    try {
      const w = typeof window !== "undefined" ? (window as any) : null;
      if (w?.AndroidStorage && typeof w.AndroidStorage.setItem === "function") {
        w.AndroidStorage.setItem(key, value);
      }
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(key, value);
      }
    } catch {}
  },
  removeItem(key: string): void {
    try {
      const w = typeof window !== "undefined" ? (window as any) : null;
      if (
        w?.AndroidStorage &&
        typeof w.AndroidStorage.removeItem === "function"
      ) {
        w.AndroidStorage.removeItem(key);
      }
      if (typeof localStorage !== "undefined") {
        localStorage.removeItem(key);
      }
    } catch {}
  },
};

export function getSavedReadNotificationIds(
  userId: string,
  notifs: DbNotification[] = []
): number[] {
  const key = `jewels_read_notifs_${userId}`;
  const maxKey = `jewels_read_all_max_${userId}`;
  const raw = appStorage.getItem(key);
  const rawMax = appStorage.getItem(maxKey);
  const maxReadAllId = rawMax !== null ? Number(rawMax) : -1;

  let savedIds: number[] = [];
  let hasSavedRecord = false;
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        savedIds = parsed.map((n) => Number(n)).filter((n) => !isNaN(n));
        hasSavedRecord = true;
      }
    } catch {}
  }

  // Nếu người dùng chưa từng có lịch sử lưu trữ trên thiết bị, khởi tạo với các thông báo mặc định có read = true
  if (!hasSavedRecord) {
    const defaultRead = notifs.filter((n) => n.read).map((n) => n.id);
    return Array.from(new Set([5, ...defaultRead]));
  }

  // Nếu người dùng đã bấm "Đọc tất cả" trước đó, mọi thông báo có id <= maxReadAllId đều được đánh dấu đã đọc
  const autoReadFromWatermark =
    maxReadAllId >= 0
      ? notifs.filter((n) => n.id <= maxReadAllId).map((n) => n.id)
      : [];

  return Array.from(new Set([...savedIds, ...autoReadFromWatermark]));
}

export function saveReadNotificationIds(
  userId: string,
  readIds: number[],
  markedAll: boolean = false
): void {
  if (!userId) return;
  const uniqueIds = Array.from(
    new Set(readIds.map((n) => Number(n)).filter((n) => !isNaN(n)))
  );
  appStorage.setItem(
    `jewels_read_notifs_${userId}`,
    JSON.stringify(uniqueIds)
  );
  if (markedAll && uniqueIds.length > 0) {
    const prevMaxRaw = appStorage.getItem(`jewels_read_all_max_${userId}`);
    const prevMax = prevMaxRaw !== null ? Number(prevMaxRaw) : 0;
    const nextMax = Math.max(prevMax, ...uniqueIds);
    appStorage.setItem(`jewels_read_all_max_${userId}`, String(nextMax));
  }
}

function formatShortDateVN(isoStr?: string | null): string {
  if (!isoStr) return "Hôm nay";
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return "Hôm nay";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const dd = d.getDate();
  const mo = d.getMonth() + 1;
  const yy = String(d.getFullYear()).slice(-2);
  return `${hh}:${mm} ${dd}/${mo}/${yy}`;
}

export async function fetchCustomerOrders(userId: string): Promise<DbOrder[]> {
  const { data: rows } = await supabase
    .from("orders")
    .select("*,order_items(*),payments(*),discounts(name,code)")
    .eq("customer_id", userId)
    .order("order_date", { ascending: false });

  if (!rows || rows.length === 0) return [];

  return rows.map((o: any) => {
    const payRow = Array.isArray(o.payments) ? o.payments[0] : o.payments;
    const discRow = Array.isArray(o.discounts) ? o.discounts[0] : o.discounts;
    const items: DbOrderItem[] = (o.order_items || []).map(
      (it: any, idx: number) => ({
        id: it.order_item_id || idx + 1,
        variantId: it.variant_id || null,
        productName: it.product_name || "Trang sức SaiGon Jewelry",
        material: it.material || null,
        gemstone: it.gemstone || null,
        size: it.size || null,
        quantity: Number(it.quantity || 1),
        unitPrice: Number(it.unit_price || 0),
        subtotal: Number(
          it.subtotal ?? Number(it.unit_price || 0) * Number(it.quantity || 1)
        ),
        imageUrl: resolveImageUrl(it.image_url, o.order_id + idx),
        variantLabel: formatVariantLabel({
          material: it.material,
          gemstone: it.gemstone,
          size: it.size,
        }),
      })
    );

    return {
      id: o.order_id,
      orderDate: o.order_date || "",
      formattedDate: formatShortDateVN(o.order_date),
      status: o.status || "pending",
      cusName: o.cus_name || "Khách hàng",
      cusPhone: o.cus_phone || "",
      address: o.address || "",
      shippingFee: Number(o.shipping_fee || 0),
      discountAmount: Number(o.discount_amount || 0),
      discountCode: discRow?.code || null,
      totalAmount: Number(o.total_amount || 0),
      paymentMethod: payRow?.method || "cod",
      paymentStatus: payRow?.status || "pending",
      items,
    };
  });
}

export async function cancelCustomerOrderInDb(
  orderId: number,
  userId: string
): Promise<DbOrder[]> {
  const { data: ord } = await supabase
    .from("orders")
    .select("order_id,status,discount_id,order_items(variant_id,quantity),payments(method,status)")
    .eq("order_id", orderId)
    .eq("customer_id", userId)
    .limit(1);

  const row: any = ord?.[0];
  if (!row) throw new Error("Không tìm thấy đơn hàng.");
  if (row.status !== "pending") {
    throw new Error("Chỉ có thể hủy đơn hàng đang ở trạng thái Chờ xác nhận.");
  }

  await supabase
    .from("orders")
    .update({ status: "cancelled" })
    .eq("order_id", orderId)
    .eq("customer_id", userId);

  await supabase
    .from("payments")
    .update({ status: "cancelled" })
    .eq("order_id", orderId)
    .eq("status", "pending");

  // Hoàn lại số lượng tồn kho
  for (const it of row.order_items || []) {
    if (it.variant_id) {
      const { data: vRows } = await supabase
        .from("product_variants")
        .select("stock_quantity")
        .eq("variant_id", it.variant_id)
        .limit(1);
      if (vRows?.[0]) {
        await supabase
          .from("product_variants")
          .update({
            stock_quantity:
              Number(vRows[0].stock_quantity || 0) + Number(it.quantity || 0),
          })
          .eq("variant_id", it.variant_id);
      }
    }
  }

  // Hoàn lại lượt sử dụng voucher nếu đơn có áp mã giảm giá (đồng bộ Web)
  if (row.discount_id) {
    const { data: vRows } = await supabase
      .from("discount_by_voucher")
      .select("times_used")
      .eq("discount_id", row.discount_id)
      .limit(1);
    if (vRows?.[0] && Number(vRows[0].times_used || 0) > 0) {
      await supabase
        .from("discount_by_voucher")
        .update({ times_used: Math.max(0, Number(vRows[0].times_used) - 1) })
        .eq("discount_id", row.discount_id);
    }
  }

  return fetchCustomerOrders(userId);
}

// Lấy danh sách tài khoản khách hàng mẫu từ Supabase để người dùng có thể chọn đăng nhập nhanh hoặc kiểm tra
export async function fetchSampleCustomerAccounts(): Promise<
  { email: string; name: string; phone: string }[]
> {
  const { data } = await supabase
    .from("users")
    .select("email,first_name,last_name,phone,roles,is_active")
    .eq("is_active", true)
    .limit(10);

  return (data || [])
    .filter(
      (u: any) => Array.isArray(u.roles) && u.roles.includes("CUSTOMER")
    )
    .map((u: any) => ({
      email: u.email,
      name: fullName(u) || u.email,
      phone: u.phone || "",
    }));
}
