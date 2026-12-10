"use strict";

const bcrypt = require("bcryptjs");
const accountDal = require("../dal/accountDal");
const userDal = require("../dal/userDal");
const { HttpError, must, splitName } = require("../utils/helpers");
const { broadcastRealtime } = require("../realtime");
const roleMgmt = require("./role-management.bll");

class AccountBll {
  async list() {
    const users = await accountDal.list();
    // Map users with role names (same mapping as the original handler)
    const result = (users || []).filter((u) => u && u.id && u.email && String(u.email).trim() !== "").map((u) => ({
      id: u.id,
      name: u ? (u.first_name ? `${u.first_name} ${u.last_name}` : "") || u.email : "",
      email: u.email,
      phone: u.phone || "",
      role: roleMgmt.primaryRole(u.roles || []),
      roles: (u.roles || ["CUSTOMER"]).map((r) => r === "ADMIN" ? "Quản trị viên" : r === "WAREHOUSE_STAFF" ? "Nhân viên kho" : r === "SALES_STAFF" ? "Nhân viên" : "Khách hàng"),
      status: u.is_active ? "Hoạt động" : "Khóa",
      isActive: Boolean(u.is_active),
      createdAt: u.created_at,
    }));
    return result;
  }

  async create({ name, email, password, role, phone, status } = {}) {
    const mail = String(email || "").trim().toLowerCase();
    if (!mail) throw new HttpError(400, "Vui lòng nhập email.");
    const roleName = roleMgmt.normalizeInternalRole(role);

    if (await userDal.findByEmail(mail, "id")) {
      throw new HttpError(400, "Email này đã tồn tại trong hệ thống.");
    }
    if (password && String(password).length < 6) {
      throw new HttpError(400, "Mật khẩu tối thiểu 6 ký tự.");
    }

    const user = await userDal.create({
      email: mail,
      password_hash: await bcrypt.hash(String(password || "12345678"), 10),
      roles: [roleName],
      phone: String(phone || "").trim(),
      is_active: status !== "Khóa",
      ...(name ? splitName(name) : {}),
    });

    await accountDal.createEmployee(user.id);
    return { id: user.id, ok: true };
  }

  async update(id, { name, email, role, phone, status, password } = {}, actorId = "") {
    const target = await userDal.findById(id, "id,email,roles,is_active");
    if (!target) throw new HttpError(404, "Không tìm thấy tài khoản.");

    // Chỉ coi là đổi khi giá trị khác hiện tại (sửa hồ sơ chính mình hoặc giữ nguyên CUSTOMER không bị chặn)
    let newRole = null;
    if (role) {
      const normalizedInput = String(role).trim().toUpperCase();
      const currentRole = roleMgmt.primaryRole(target.roles || []);
      if (normalizedInput !== currentRole) {
        newRole = roleMgmt.normalizeInternalRole(normalizedInput);
      }
    }
    let newActive = null;
    if (status !== undefined && status !== null) {
      const a = status === "Hoạt động";
      if (a !== Boolean(target.is_active)) newActive = a;
    }

    if (newRole || newActive !== null) {
      const admins = await accountDal.getAdminCount();
      if (newRole) {
        roleMgmt.assertRoleChange({ actorId, target, newRole, activeAdminCount: admins });
      }
      if (newActive !== null) {
        roleMgmt.assertStatusChange({ actorId, target, newActive, activeAdminCount: admins });
      }
    }

    let mail = null;
    if (email) {
      const m = String(email).trim().toLowerCase();
      if (m !== String(target.email || "").toLowerCase()) {
        const dup = await userDal.findByEmail(m, "id");
        if (dup && String(dup.id) !== String(id)) {
          throw new HttpError(400, "Email này đã tồn tại trong hệ thống.");
        }
        mail = m;
      }
    }

    const pwd = String(password || "").trim();
    if (pwd && pwd.length < 6) throw new HttpError(400, "Mật khẩu tối thiểu 6 ký tự.");

    const baseUpdates = {};
    if (name) Object.assign(baseUpdates, splitName(name));
    if (mail) baseUpdates.email = mail;
    if (phone !== undefined) baseUpdates.phone = String(phone).trim();
    if (Object.keys(baseUpdates).length > 0) await userDal.update(id, baseUpdates);

    if (newActive !== null) {
      must(await accountDal.toggleActive(id, newActive));
      broadcastRealtime("ACCOUNT_CHANGED", {
        userId: id, email: mail || target.email, isActive: newActive,
      });
    }

    if (newRole) {
      must(await accountDal.setUserRoles(id, [newRole]));
      await accountDal.createEmployee(id);
    }

    if (pwd) await userDal.setPasswordHash(id, await bcrypt.hash(pwd, 10));

    return { ok: true };
  }

  async toggleActive(id, adminUser) {
    const user = await userDal.findById(id, "id,email,is_active,roles");
    if (!user) throw new HttpError(404, "Không tìm thấy tài khoản.");
    
    const newActive = !user.is_active;
    const admins = await accountDal.getAdminCount();
    roleMgmt.assertStatusChange({
      actorId: adminUser.id,
      actorRoles: adminUser.roles || [],
      target: { id, roles: user.roles },
      newActive,
      activeAdminCount: admins,
    });
  
    must(await accountDal.toggleActive(id, newActive));
    broadcastRealtime("ACCOUNT_CHANGED", { userId: id, email: user.email, isActive: newActive });
    return { ok: true, isActive: newActive };
  }
}

module.exports = new AccountBll();
