"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const serverDir = path.join(__dirname, "../..");
const read = (rel) => fs.readFileSync(path.join(serverDir, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(serverDir, rel));

// Extended one domain per task. Shape: { dal, bll, controller, methods[] }
const MODULES = {
  invoice: {
    dal: "dal/invoiceDal.js",
    bll: "bll/orderBll.js",
    controller: "presentation/controllers/orderController.js",
    methods: ["createInvoice", "createInvoiceDetails"],
  },
  adminAuth: {
    dal: "dal/userDal.js",
    bll: "bll/adminAuthBll.js",
    controller: "presentation/controllers/adminAuthController.js",
    methods: ["findByEmail"],
  },
  supplier: {
    dal: "dal/supplierDal.js",
    bll: "bll/supplierBll.js",
    controller: "presentation/controllers/adminSupplierController.js",
    methods: ["list", "create", "update", "softDelete"],
  },
  customer: {
    dal: "dal/customerDal.js",
    bll: "bll/customerBll.js",
    controller: "presentation/controllers/adminCustomerController.js",
    methods: ["list", "create", "toggleActive", "findAddressByCustomer", "updateAddress", "createAddress", "createAddressStrict"],
  },
};

// The 40 admin routes that must survive every extraction unchanged.
const EXPECTED_ROUTES = [
  ["post", "/auth/login", null],
  ["get", "/auth/me", null],
  ["get", "/overview", "overview"],
  ["get", "/analytics", "analytics"],
  ["get", "/reports", "analytics"],
  ["get", "/accounts", "accounts"],
  ["post", "/accounts", "accounts"],
  ["put", "/accounts/:id", "accounts"],
  ["put", "/accounts/:id/toggle", "accounts"],
  ["get", "/staff", "staff"],
  ["post", "/staff", "staff"],
  ["put", "/staff/:id", "staff"],
  ["delete", "/staff/:id", "staff"],
  ["get", "/customers", "customers"],
  ["post", "/customers", "customers"],
  ["put", "/customers/:id", "customers"],
  ["put", "/customers/:id/toggle", "customers"],
  ["get", "/categories", "products"],
  ["get", "/products", "products"],
  ["post", "/products", "products"],
  ["put", "/products/:id", "products"],
  ["delete", "/products/:id", "products"],
  ["get", "/invoices", "invoices"],
  ["get", "/invoices/:id", "invoices"],
  ["post", "/invoices", "invoices"],
  ["get", "/promotions", "promotions"],
  ["post", "/promotions", "promotions"],
  ["put", "/promotions/:id", "promotions"],
  ["post", "/promotions/:id/issue-voucher", "promotions"],
  ["delete", "/promotions/:id", "promotions"],
  ["get", "/orders", "orders"],
  ["get", "/orders/:id", "orders"],
  ["put", "/orders/:id/status", "orders"],
  ["get", "/receipts", "stock"],
  ["post", "/receipts", "stock"],
  ["patch", "/receipts/:id/status", "stock"],
  ["get", "/suppliers", "suppliers"],
  ["post", "/suppliers", "suppliers"],
  ["put", "/suppliers/:id", "suppliers"],
  ["delete", "/suppliers/:id", "suppliers"],
];

test("the route table is unchanged", () => {
  const source = read("admin-routes.js");
  const declared = source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^router\.(get|post|put|patch|delete)\(/.test(line))
    .map((line) => {
      const m = line.match(/^router\.(get|post|put|patch|delete)\("([^"]+)"/);
      return `${m[1]} ${m[2]}`;
    });

  const expected = EXPECTED_ROUTES.map(([verb, p]) => `${verb} ${p}`);
  assert.deepEqual(declared, expected);
});

test("every module respects its layer", () => {
  for (const [name, mod] of Object.entries(MODULES)) {
    for (const key of ["dal", "bll", "controller"]) {
      assert.ok(exists(mod[key]), `${name}: missing ${mod[key]}`);
    }

    for (const key of ["bll", "controller"]) {
      const src = read(mod[key]);
      assert.ok(
        !/require\(["']\.\.\/config\/db["']\)/.test(src),
        `${name}: ${key} must not import config/db`
      );
      assert.ok(
        !/db\.from\(/.test(src),
        `${name}: ${key} must not query directly`
      );
    }

    const dal = read(mod.dal);
    assert.match(dal, /module\.exports\s*=/, `${name}: DAL must export`);
    for (const method of mod.methods) {
      assert.ok(dal.includes(method), `${name}: DAL missing ${method}`);
    }
  }
});
