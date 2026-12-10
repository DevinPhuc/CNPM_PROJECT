"use strict";

const { wrap } = require("../../utils/helpers");
const defaultPermissions = require("../../bll/permissions");

function createRbac({ db, HttpError, jwt, JWT_SECRET, permissions = defaultPermissions }) {
  async function readUser(id) {
    const { data, error } = await db
      .from("users")
      .select("id,email,first_name,last_name,phone,roles,is_active")
      .eq("id", id)
      .limit(1);
    if (error) throw new HttpError(500, error.message);
    return (data && data[0]) || null;
  }

  const requireAuth = wrap(async (req, _res, next) => {
    const header = req.headers?.authorization || "";
    if (!header.startsWith("Bearer ")) {
      throw new HttpError(401, "Vui lòng đăng nhập quản trị.");
    }

    let payload;
    try {
      payload = jwt.verify(header.slice(7), JWT_SECRET);
    } catch {
      throw new HttpError(401, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
    }

    const user = await readUser(payload.sub);
    if (!user) {
      throw new HttpError(401, "Tài khoản không tồn tại.");
    }
    if (!user.is_active) {
      const err = new HttpError(403, "Tài khoản không còn hiệu lực", "ACCOUNT_LOCKED");
      err.isLocked = true;
      throw err;
    }
    if (!permissions.isInternalRole(user.roles)) {
      throw new HttpError(
        403,
        "Tài khoản này không có quyền truy cập trang quản trị.",
        "ADMIN_ACCESS_DENIED"
      );
    }

    req.adminUser = user;
    next();
  });

  const requireModule = (key) => (req, _res, next) => {
    const user = req.adminUser;
    if (!user) {
      return next(new HttpError(401, "Vui lòng đăng nhập quản trị."));
    }
    if (!permissions.can(user.roles || [], key)) {
      return next(
        new HttpError(
          403,
          "Bạn không có quyền truy cập chức năng này.",
          "FORBIDDEN_MODULE"
        )
      );
    }
    next();
  };

  return { requireAuth, requireModule, readUser };
}

module.exports = { createRbac };
