"use strict";

const supplierDal = require("../dal/supplierDal");
const { HttpError } = require("../utils/helpers");

class SupplierBll {
  async list() {
    const suppliers = await supplierDal.list();
    const supList = suppliers.map((s) => ({
      id: s.sup_id,
      name: s.name,
      phone: s.phone || "",
      email: s.email || "",
      address: s.address || "",
      status: s.is_active ? "Hoạt động" : "Ngừng hợp tác",
      isActive: Boolean(s.is_active),
      createdAt: s.created_at,
    }));

    supList.sort((a, b) => {
      const isActA = Boolean(a.isActive);
      const isActB = Boolean(b.isActive);
      if (isActA !== isActB) return isActA ? -1 : 1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    return supList;
  }

  async create(body = {}) {
    const { name, phone, email, address } = body;
    if (!name) throw new HttpError(400, "Vui lòng nhập tên nhà cung cấp.");

    const sup = await supplierDal.create({
      name: String(name).trim(),
      phone: String(phone || "").trim(),
      email: email ? String(email).trim().toLowerCase() : null,
      address: String(address || "").trim(),
      is_active: true,
    });

    return { id: sup.sup_id, ok: true };
  }

  async update(id, body = {}) {
    const { name, phone, email, address, status } = body;

    const updates = {};
    if (name) updates.name = String(name).trim();
    if (phone !== undefined) updates.phone = String(phone).trim();
    if (email !== undefined) updates.email = email ? String(email).trim().toLowerCase() : null;
    if (address !== undefined) updates.address = String(address).trim();
    if (status !== undefined) updates.is_active = status === "Hoạt động";
    updates.updated_at = new Date().toISOString();

    await supplierDal.update(id, updates);
    return { ok: true };
  }

  async softDelete(id) {
    await supplierDal.softDelete(id);
    return { ok: true };
  }
}

module.exports = new SupplierBll();
