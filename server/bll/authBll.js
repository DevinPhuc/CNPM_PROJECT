"use strict";

const bcrypt = require("bcryptjs");
const userDal = require("../dal/userDal");
const permissions = require("./permissions");
const { HttpError, splitName, fullName, signToken } = require("../utils/helpers");

class AuthBll {
  async getPublicUser(id) {
    const user = await userDal.findById(id, "id,email,first_name,last_name,phone,is_active,roles");
    if (!user || !user.is_active) {
      throw new HttpError(401, "Tài khoản không tồn tại hoặc đã bị khóa.");
    }
    const customer = await userDal.findCustomerByUserId(id, "dob");
    return {
      id: user.id,
      email: user.email,
      name: fullName(user),
      phone: user.phone,
      dob: customer?.dob || null,
    };
  }

  async register({ name, email, password, phone }) {
    const mail = String(email || "").trim().toLowerCase();
    if (!mail || !/^[a-zA-Z0-9._%+-]+@gmail\.com$/.test(mail)) {
      throw new HttpError(400, "Email đăng ký phải có đầy đủ cú pháp @gmail.com sau cùng (ví dụ: example@gmail.com).");
    }
    if (String(password || "").length < 8) {
      throw new HttpError(400, "Mật khẩu tối thiểu 8 ký tự.");
    }
    if (String(name || "").trim().length < 2) {
      throw new HttpError(400, "Vui lòng nhập họ tên.");
    }
    const cleanPhone = String(phone || "").trim().replace(/\D/g, "");
    if (!cleanPhone || !/^\d{10}$/.test(cleanPhone)) {
      throw new HttpError(400, "Số điện thoại đăng ký phải có đúng 10 chữ số.");
    }

    const exists = await userDal.findByEmail(mail, "id,is_active");
    if (exists) {
      if (!exists.is_active) {
        throw new HttpError(
          409,
          "Tài khoản đã bị khóa, liên hệ với nhân viên để được hỗ trợ hoặc sử dụng tên/email khác cho tài khoản"
        );
      }
      throw new HttpError(409, "Tài khoản đã tồn tại");
    }

    const password_hash = await bcrypt.hash(password, 10);
    const user = await userDal.create({
      email: mail,
      password_hash,
      roles: ["CUSTOMER"],
      phone: cleanPhone,
      ...splitName(name),
    });

    await userDal.createCustomer({ user_id: user.id });

    const publicUserData = await this.getPublicUser(user.id);
    return {
      token: signToken(user.id),
      user: publicUserData,
    };
  }

  async login({ email, password }) {
    const mail = String(email || "").trim().toLowerCase();
    const user = await userDal.findByEmail(mail, "id,password_hash,is_active,roles");
    if (!user) {
      throw new HttpError(401, "Email hoặc mật khẩu chưa chính xác.");
    }

    if (!user.is_active) {
      throw new HttpError(401, "Tài khoản không tồn tại");
    }

    const ok = user.password_hash && (await bcrypt.compare(String(password || ""), user.password_hash));
    if (!ok) {
      throw new HttpError(401, "Email hoặc mật khẩu chưa chính xác.");
    }

    if (!user.roles || !user.roles.some((r) => ["CUSTOMER", "SALES_STAFF", "WAREHOUSE_STAFF"].includes(r))) {
      throw new HttpError(
        403,
        "Tài khoản quản trị viên không dùng được trang khách hàng. Hãy đăng nhập tại trang quản trị.",
        "CLIENT_LOGIN_NOT_ALLOWED"
      );
    }

    // Đảm bảo có hồ sơ khách hàng
    await userDal.upsertCustomer(user.id);

    const publicUserData = await this.getPublicUser(user.id);
    return {
      token: signToken(user.id),
      user: publicUserData,
    };
  }

  async adminLogin({ email, password }) {
    const mail = String(email || "").trim().toLowerCase();
    const user = await userDal.findByEmail(
      mail,
      "id,email,password_hash,roles,is_active,first_name,last_name"
    );
    if (!user) throw new HttpError(401, "Email hoặc mật khẩu chưa chính xác.");

    // Verify password before revealing anything about the account.
    const ok = user.password_hash ? await bcrypt.compare(String(password || ""), user.password_hash) : false;
    if (!ok) throw new HttpError(401, "Email hoặc mật khẩu chưa chính xác.");
    if (!user.is_active) throw new HttpError(401, "Tài khoản không tồn tại");

    const roles = user.roles || [];
    if (!permissions.isInternalRole(roles)) {
      throw new HttpError(
        403,
        "Tài khoản khách hàng không đăng nhập được trang quản trị.",
        "ADMIN_LOGIN_NOT_ALLOWED"
      );
    }

    const token = signToken(user.id, { roles });
    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        name: fullName(user) || "Quản trị viên",
        roles,
      },
      roles,
    };
  }
}

module.exports = new AuthBll();
