"use strict";

const { db } = require("../config/db");
const { must, one } = require("../utils/helpers");

class AccountDal {
  // GET /accounts - list all users with sorting
  async list() {
  return must(await db.from("users")
    .select("id,email,roles,is_active,first_name,last_name,phone,created_at")
    .order("is_active", { ascending: false })
    .order("created_at", { ascending: false }));
}

  // POST /accounts - create user (matches userDal.create pattern, kept in DAL for layer compliance)
  async create(row) {
    return await db.from("users").insert(row).select("id");
  }

  // PUT /accounts/:id - update user (matches userDal.update pattern, kept in DAL for layer compliance)
  async update(id, updates) {
    return await db.from("users").update(updates).eq("id", id);
  }

  // PUT /accounts/:id/toggle - toggle user active status via RPC
  async toggleActive(userId, isActive) {
    return await db.rpc("app_set_user_active", { p_user_id: userId, p_active: isActive });
  }

  // PUT /accounts/:id - set user roles via RPC
  async setUserRoles(userId, roles) {
    return await db.rpc("app_set_user_roles", { p_user_id: userId, p_roles: roles });
  }

  // Get admin count for role/status change validation
  async getAdminCount() {
    const res = await db.from("users").select("id").contains("roles", ["ADMIN"]).eq("is_active", true);
    return must(res).length;
  }

  // Create employee row (employees table, outside "users" scope but part of account flow)
  async createEmployee(userId, address = "Trụ sở Jewels") {
    const existing = one(must(await db.from("employees").select("user_id").eq("user_id", userId).limit(1)));
    if (existing) return;
    must(await db.from("employees").insert({ user_id: userId, address }));
  }
}

module.exports = new AccountDal();
