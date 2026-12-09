"use strict";

const { db } = require("../config/db");
const { must, one } = require("../utils/helpers");

class SupplierDal {
  async list() {
    return must(await db.from("suppliers").select("*").order("sup_id", { ascending: false }));
  }

  async create(row) {
    return one(must(await db.from("suppliers").insert(row).select("sup_id")));
  }

  async update(id, updates) {
    must(await db.from("suppliers").update(updates).eq("sup_id", id));
  }

  async softDelete(id) {
    must(await db.from("suppliers").update({ is_active: false, updated_at: new Date().toISOString() }).eq("sup_id", id));
  }
}

module.exports = new SupplierDal();
