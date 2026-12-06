"use strict";

const ALL = [
  "overview",
  "accounts",
  "staff",
  "customers",
  "products",
  "invoices",
  "promotions",
  "orders",
  "stock",
  "suppliers",
  "analytics",
];

const ROLE_MODULES = {
  ADMIN: ALL,
  SALES_STAFF: [
    "staff",
    "customers",
    "products",
    "invoices",
    "promotions",
    "orders",
  ],
  WAREHOUSE_STAFF: ["products", "stock", "suppliers", "staff"],
  CUSTOMER: [],
};

const SCOPES = {
  SALES_STAFF: {
    staffSelfOnly: true,
    canToggleCustomerActive: true,
  },
  WAREHOUSE_STAFF: {
    productStockOnly: true,
    staffSelfOnly: true,
  },
};

const INTERNAL_ROLES = ["ADMIN", "SALES_STAFF", "WAREHOUSE_STAFF"];
const CLIENT_ROLES = ["CUSTOMER", "SALES_STAFF", "WAREHOUSE_STAFF"];

const can = (roles, key) => (roles || []).some((r) => ROLE_MODULES[r]?.includes(key));
const getScopes = (roles) =>
  (roles || []).reduce((acc, r) => ({ ...acc, ...(SCOPES[r] || {}) }), {});
const getPermissions = (roles) => ALL.filter((key) => can(roles, key));
const isInternalRole = (roles) => (roles || []).some((r) => INTERNAL_ROLES.includes(r));
const isClientRole = (roles) => (roles || []).some((r) => CLIENT_ROLES.includes(r));

module.exports = {
  ALL,
  ROLE_MODULES,
  SCOPES,
  INTERNAL_ROLES,
  CLIENT_ROLES,
  can,
  getScopes,
  getPermissions,
  isInternalRole,
  isClientRole,
};
