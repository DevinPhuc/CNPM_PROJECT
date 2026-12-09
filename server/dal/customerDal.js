"use strict";

const { db } = require("../config/db");
const { must, one } = require("../utils/helpers");

class CustomerDal {
  async list() {
    return Promise.all([
      db.from("customers").select("user_id,dob,created_at,users(id,email,first_name,last_name,phone,is_active)"),
      db.from("customer_addresses").select("customer_id,address_line,phone,is_default"),
      db.from("orders").select("customer_id,total_amount,status"),
    ]);
  }

  async create(row) {
    await db.from("customers").insert(row);
  }

  async insertCustomer(row) {
    must(await db.from("customers").insert(row));
  }

  async update(userId, updates) {
    must(await db.from("customers").update(updates).eq("user_id", userId));
  }

  // Users-table write for the account toggle; users reads stay in userDal.
  async toggleActive(userId, isActive) {
    must(await db.rpc("app_set_user_active", { p_user_id: userId, p_active: isActive }));
  }

  async findAddressByCustomer(customerId) {
    return one(must(await db.from("customer_addresses").select("address_id").eq("customer_id", customerId).limit(1)));
  }

  async updateAddress(addressId, updates) {
    must(await db.from("customer_addresses").update(updates).eq("address_id", addressId));
  }

  async createAddress(row) {
    await db.from("customer_addresses").insert(row);
  }

  async createAddressStrict(row) {
    must(await db.from("customer_addresses").insert(row));
  }
}

module.exports = new CustomerDal();
