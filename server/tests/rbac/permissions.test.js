"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  ALL,
  can,
  getPermissions,
  getScopes,
  isClientRole,
  isInternalRole,
} = require("../../bll/permissions");

const EXPECTED = {
  ADMIN: {
    overview: true,
    accounts: true,
    staff: true,
    customers: true,
    products: true,
    invoices: true,
    promotions: true,
    orders: true,
    stock: true,
    suppliers: true,
    analytics: true,
  },
  SALES_STAFF: {
    overview: false,
    accounts: false,
    staff: true,
    customers: true,
    products: true,
    invoices: true,
    promotions: true,
    orders: true,
    stock: false,
    suppliers: false,
    analytics: false,
  },
  WAREHOUSE_STAFF: {
    overview: false,
    accounts: false,
    staff: true,
    customers: false,
    products: true,
    invoices: false,
    promotions: false,
    orders: false,
    stock: true,
    suppliers: true,
    analytics: false,
  },
  CUSTOMER: {
    overview: false,
    accounts: false,
    staff: false,
    customers: false,
    products: false,
    invoices: false,
    promotions: false,
    orders: false,
    stock: false,
    suppliers: false,
    analytics: false,
  },
};

test("permission matrix matches the specification for every role and module", () => {
  for (const [role, modules] of Object.entries(EXPECTED)) {
    for (const key of ALL) {
      assert.equal(
        can([role], key),
        modules[key],
        `${role} access to ${key} should be ${modules[key]}`
      );
    }
  }
});

test("getPermissions returns allowed modules in matrix order", () => {
  assert.deepEqual(getPermissions(["ADMIN"]), ALL);
  assert.deepEqual(getPermissions(["SALES_STAFF"]), [
    "staff",
    "customers",
    "products",
    "invoices",
    "promotions",
    "orders",
  ]);
  assert.deepEqual(getPermissions(["WAREHOUSE_STAFF"]), [
    "staff",
    "products",
    "stock",
    "suppliers",
  ]);
  assert.deepEqual(getPermissions(["CUSTOMER"]), []);
});

test("getScopes returns only the scopes attached to the role", () => {
  assert.deepEqual(getScopes(["ADMIN"]), {});
  assert.deepEqual(getScopes(["SALES_STAFF"]), {
    staffSelfOnly: true,
    canToggleCustomerActive: true,
  });
  assert.deepEqual(getScopes(["WAREHOUSE_STAFF"]), {
    productStockOnly: true,
    staffSelfOnly: true,
  });
  assert.deepEqual(getScopes(["CUSTOMER"]), {});
});

test("admin and client role sets are separated", () => {
  assert.equal(isInternalRole(["ADMIN"]), true);
  assert.equal(isInternalRole(["SALES_STAFF"]), true);
  assert.equal(isInternalRole(["WAREHOUSE_STAFF"]), true);
  assert.equal(isInternalRole(["CUSTOMER"]), false);

  assert.equal(isClientRole(["CUSTOMER"]), true);
  assert.equal(isClientRole(["SALES_STAFF"]), true);
  assert.equal(isClientRole(["WAREHOUSE_STAFF"]), true);
  assert.equal(isClientRole(["ADMIN"]), false);
});
