"use strict";

const { INTERNAL_ROLES } = require("./permissions");
const { HttpError } = require("../utils/helpers");

function primaryRole(roles = []) {
  if (roles.includes("ADMIN")) return "ADMIN";
  if (roles.includes("SALES_STAFF")) return "SALES_STAFF";
  if (roles.includes("WAREHOUSE_STAFF")) return "WAREHOUSE_STAFF";
  if (roles.includes("CUSTOMER")) return "CUSTOMER";
  return null;
}

function normalizeInternalRole(input) {
  const role = String(input || "").trim().toUpperCase();
  if (!INTERNAL_ROLES.includes(role)) {
    throw new HttpError(400, "Vai trò không hợp lệ.", "INVALID_ROLE");
  }
  return role;
}

function assertRoleChange({ actorId, target, newRole, activeAdminCount }) {
  if (!target) throw new HttpError(404, "Không tìm thấy tài khoản.");
  if (target.id === actorId) {
    throw new HttpError(400, "Bạn không thể tự thay đổi vai trò của mình.", "SELF_ROLE_CHANGE");
  }

  const oldRole = primaryRole(target.roles || []);
  if (oldRole === "CUSTOMER") {
    throw new HttpError(
      400,
      "Không thể chuyển tài khoản khách hàng sang vai trò nội bộ.",
      "INVALID_ROLE_TRANSITION"
    );
  }
  if (newRole === "CUSTOMER") {
    throw new HttpError(
      400,
      "Không thể chuyển tài khoản nội bộ sang vai trò khách hàng.",
      "INVALID_ROLE_TRANSITION"
    );
  }
  if (oldRole === "ADMIN" && newRole !== "ADMIN" && activeAdminCount <= 1) {
    throw new HttpError(
      400,
      "Không thể hạ quyền quản trị viên đang hoạt động cuối cùng.",
      "LAST_ADMIN"
    );
  }

  return { oldRole, newRole };
}

function assertStatusChange({
  actorId,
  actorRoles,
  target,
  newActive,
  activeAdminCount,
  allowCustomer = false,
}) {
  if (!target) throw new HttpError(404, "Không tìm thấy tài khoản.");
  if (Array.isArray(actorRoles) && !actorRoles.includes("ADMIN")) {
    throw new HttpError(
      403,
      "Chỉ quản trị viên mới có quyền khóa/mở khóa tài khoản.",
      "FORBIDDEN_LOCK"
    );
  }
  const role = primaryRole(target.roles || []);
  if (role === "CUSTOMER" && !allowCustomer) {
    throw new HttpError(
      400,
      "Vui lòng khóa/mở tài khoản khách hàng từ trang quản lý khách hàng.",
      "CUSTOMER_ACCOUNT_LOCK"
    );
  }
  if (target.id === actorId && !newActive) {
    throw new HttpError(400, "Bạn không thể tự khóa tài khoản của mình.", "SELF_LOCK");
  }

  if (role === "ADMIN" && !newActive && activeAdminCount <= 1) {
    throw new HttpError(
      400,
      "Không thể khóa quản trị viên đang hoạt động cuối cùng.",
      "LAST_ADMIN"
    );
  }

  return { role };
}

// FR5.1 — SALES_STAFF may only read/edit their own employee profile.
function assertStaffSelf({ scopes, actorId, targetId, body }) {
  if (!scopes?.staffSelfOnly) return;
  if (String(targetId) !== String(actorId)) {
    throw new HttpError(403, "Bạn chỉ được xem và sửa hồ sơ của chính mình.", "FORBIDDEN_SCOPE");
  }
  const forbidden = Object.keys(body || {}).filter(
    (key) => !["name", "phone", "address"].includes(key)
  );
  if (forbidden.length > 0) {
    throw new HttpError(403, "Bạn không được sửa các trường này.", "FORBIDDEN_FIELD");
  }
}

// FR5.2 — customer lock endpoints only ever target CUSTOMER accounts.
function assertCustomerTarget(target) {
  if (!target || !(target.roles || []).includes("CUSTOMER")) {
    throw new HttpError(
      403,
      "Chỉ có thể khóa/mở khóa tài khoản khách hàng.",
      "FORBIDDEN_SCOPE"
    );
  }
}

// FR5.3 — WAREHOUSE_STAFF may only update stock quantities.
function assertStockOnly({ scopes, body }) {
  if (!scopes?.productStockOnly) return;
  const forbidden = Object.keys(body || {}).filter(
    (key) => !["stock", "quantity", "variantId"].includes(key)
  );
  if (forbidden.length > 0) {
    throw new HttpError(
      403,
      "Nhân viên kho chỉ được cập nhật số lượng tồn kho.",
      "FORBIDDEN_FIELD"
    );
  }
}

function assertNoProductCreateDelete({ scopes }) {
  if (scopes?.productStockOnly) {
    throw new HttpError(
      403,
      "Nhân viên kho không được tạo hoặc xóa sản phẩm.",
      "FORBIDDEN_SCOPE"
    );
  }
}

module.exports = {
  primaryRole,
  normalizeInternalRole,
  assertRoleChange,
  assertStatusChange,
  assertStaffSelf,
  assertCustomerTarget,
  assertStockOnly,
  assertNoProductCreateDelete,
};
