"use strict";

const bcrypt = require("bcryptjs");
const accountDal = require("../dal/accountDal");
const customerDal = require("../dal/customerDal");
const userDal = require("../dal/userDal");
const roleMgmt = require("./role-management.bll");
const { HttpError, splitName, fullName } = require("../utils/helpers");
const { broadcastRealtime } = require("../realtime");

class CustomerBll {
  async list() {
    const [
      { data: customers, error: cErr },
      { data: addresses },
      { data: orders },
    ] = await customerDal.list();
    if (cErr) throw new HttpError(500, cErr.message);

    // Map địa chỉ
    const addrMap = {};
    (addresses || []).forEach((a) => {
      if (!addrMap[a.customer_id] || a.is_default) {
        addrMap[a.customer_id] = a.address_line;
      }
    });

    // Map đơn hàng
    const orderMap = {};
    (orders || []).forEach((o) => {
      if (!o.customer_id) return;
      if (!orderMap[o.customer_id]) orderMap[o.customer_id] = { count: 0, total: 0 };
      orderMap[o.customer_id].count++;
      orderMap[o.customer_id].total += Number(o.total_amount || 0);
    });

    // Cũng lấy các user có vai trò CUSTOMER nếu chưa nằm trong customers
    const allCusUsers = await userDal.listCustomers();

    const map = new Map();

    (customers || []).forEach((c) => {
      if (c.users) {
        const stats = orderMap[c.users.id] || { count: 0, total: 0 };
        const isAct = Boolean(c.users.is_active);
        map.set(c.users.id, {
          id: c.users.id,
          name: fullName(c.users) || c.users.email,
          email: c.users.email,
          phone: c.users.phone || "",
          dob: c.dob || "",
          address: addrMap[c.users.id] || "",
          orderCount: stats.count,
          totalSpent: stats.total,
          status: isAct ? "Hoạt động" : "Khóa",
          isActive: isAct,
          createdAt: c.created_at,
        });
      }
    });

    (allCusUsers || []).forEach((u) => {
      if (!map.has(u.id)) {
        const stats = orderMap[u.id] || { count: 0, total: 0 };
        const isAct = Boolean(u.is_active);
        map.set(u.id, {
          id: u.id,
          name: fullName(u) || u.email,
          email: u.email,
          phone: u.phone || "",
          dob: "",
          address: addrMap[u.id] || "",
          orderCount: stats.count,
          totalSpent: stats.total,
          status: isAct ? "Hoạt động" : "Khóa",
          isActive: isAct,
          createdAt: u.created_at,
        });
      }
    });

    const customerList = Array.from(map.values());
    customerList.sort((a, b) => {
      const isActA = Boolean(a.isActive);
      const isActB = Boolean(b.isActive);
      if (isActA !== isActB) return isActA ? -1 : 1;
      return Number(b.totalSpent || 0) - Number(a.totalSpent || 0);
    });

    return customerList;
  }

  async create(body = {}) {
    const { name, email, phone, dob, address, status = "Hoạt động" } = body || {};
    const mail = String(email || "").trim().toLowerCase();
    if (!mail) throw new HttpError(400, "Vui lòng nhập email khách hàng.");
    if (!/^[a-zA-Z0-9._%+-]+@gmail\.com$/.test(mail)) {
      throw new HttpError(400, "Email khách hàng phải có đầy đủ cú pháp @gmail.com sau cùng (ví dụ: example@gmail.com).");
    }
    const existing = await userDal.findByEmail(mail, "id");
    if (existing) throw new HttpError(400, "Email khách hàng đã tồn tại.");

    const user = await userDal.create({
      email: mail,
      password_hash: await bcrypt.hash("12345678", 10),
      roles: ["CUSTOMER"],
      phone: String(phone || "").trim(),
      is_active: status === "Hoạt động",
      ...splitName(name),
    });

    const cust = await userDal.findCustomerByUserId(user.id, "user_id");
    if (!cust) {
      await customerDal.create({ user_id: user.id, dob: dob || null });
    }
    if (address) {
      await customerDal.createAddress({
        customer_id: user.id,
        recipient_name: name,
        phone: String(phone || ""),
        address_line: address,
        is_default: true,
      });
    }

    return { id: user.id, ok: true };
  }

  async update(id, body = {}, actor = {}) {
    const { name, phone, dob, address, status } = body || {};
    let statusTarget = null;
    if (status !== undefined && status !== null) {
      statusTarget = await userDal.findById(id, "id,roles,is_active,email");
      if (!statusTarget) throw new HttpError(404, "Không tìm thấy khách hàng.");
      roleMgmt.assertCustomerTarget(statusTarget);
      roleMgmt.assertStatusChange({
        actorId: actor.id,
        actorRoles: actor.roles || [],
        target: statusTarget,
        newActive: status === "Hoạt động",
        activeAdminCount: 0,
        allowCustomer: true,
      });
    }

    const baseUpdates = {};
    if (name) Object.assign(baseUpdates, splitName(name));
    if (phone !== undefined) baseUpdates.phone = String(phone).trim();
    if (Object.keys(baseUpdates).length > 0) {
      await userDal.update(id, baseUpdates);
    }

    if (status !== undefined && status !== null) {
      const isActive = status === "Hoạt động";
      await customerDal.toggleActive(id, isActive);
      broadcastRealtime("ACCOUNT_CHANGED", { userId: id, email: statusTarget.email, isActive });
    }

    if (dob !== undefined) {
      const cust = await userDal.findCustomerByUserId(id, "user_id");
      if (cust) {
        await userDal.updateCustomer(id, { dob: dob || null });
      } else {
        await userDal.createCustomer({ user_id: id, dob: dob || null });
      }
    }

    if (address !== undefined) {
      const existingAddr = await customerDal.findAddressByCustomer(id);
      if (existingAddr) {
        await customerDal.updateAddress(existingAddr.address_id, {
          recipient_name: name || "Khách hàng",
          phone: phone || "",
          address_line: address,
          is_default: true,
        });
      } else if (address) {
        await customerDal.createAddressStrict({
          customer_id: id,
          recipient_name: name || "Khách hàng",
          phone: phone || "",
          address_line: address,
          is_default: true,
        });
      }
    }
    return { ok: true };
  }

  async toggleActive(id, actor = {}) {
    const user = await userDal.findById(id, "is_active,email,roles");
    if (!user) throw new HttpError(404, "Không tìm thấy khách hàng.");
    roleMgmt.assertCustomerTarget({ id, roles: user.roles });
    const newActive = !user.is_active;
    roleMgmt.assertStatusChange({
      actorId: actor.id,
      actorRoles: actor.roles || [],
      target: { id, roles: user.roles },
      newActive,
      activeAdminCount: 0,
      allowCustomer: true,
    });
    await customerDal.toggleActive(id, newActive);
    broadcastRealtime("ACCOUNT_CHANGED", { userId: id, email: user.email, isActive: newActive });
    return { ok: true, isActive: newActive };
  }
}

module.exports = new CustomerBll();
