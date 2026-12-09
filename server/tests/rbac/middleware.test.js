"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { HttpError } = require("../../utils/helpers");
const { createRbac } = require("../../presentation/middlewares/rbac.middleware");

function fakeDb(users) {
  return {
    from() {
      let id = null;
      const builder = {
        select() {
          return builder;
        },
        eq(_column, value) {
          id = value;
          return builder;
        },
        limit() {
          return Promise.resolve({
            data: users[id] ? [users[id]] : [],
            error: null,
          });
        },
      };
      return builder;
    },
  };
}

const jwt = {
  verify(token) {
    if (token === "admin-token") return { sub: "admin-1" };
    if (token === "sales-token") return { sub: "sales-1" };
    if (token === "warehouse-token") return { sub: "warehouse-1" };
    if (token === "customer-token") return { sub: "customer-1" };
    if (token === "locked-token") return { sub: "locked-1" };
    throw new Error("invalid token");
  },
};

const users = {
  "admin-1": {
    id: "admin-1",
    email: "admin@example.com",
    roles: ["ADMIN"],
    is_active: true,
  },
  "sales-1": {
    id: "sales-1",
    email: "sales@example.com",
    roles: ["SALES_STAFF"],
    is_active: true,
  },
  "warehouse-1": {
    id: "warehouse-1",
    email: "warehouse@example.com",
    roles: ["WAREHOUSE_STAFF"],
    is_active: true,
  },
  "customer-1": {
    id: "customer-1",
    email: "customer@example.com",
    roles: ["CUSTOMER"],
    is_active: true,
  },
  "locked-1": {
    id: "locked-1",
    email: "locked@example.com",
    roles: ["ADMIN"],
    is_active: false,
  },
};

const rbac = createRbac({
  db: fakeDb(users),
  HttpError,
  jwt,
  JWT_SECRET: "test-secret",
});

function runAuth(header) {
  const req = { headers: header ? { authorization: header } : {} };
  let nextError;
  return rbac
    .requireAuth(req, {}, (err) => {
      nextError = err;
    })
    .then(() => ({ req, nextError }));
}

test("requireAuth rejects a missing token with 401", async () => {
  const { nextError } = await runAuth();
  assert.equal(nextError.status, 401);
});

test("requireAuth rejects an invalid token with 401", async () => {
  const { nextError } = await runAuth("Bearer nope");
  assert.equal(nextError.status, 401);
});

test("requireAuth rejects a locked account with 401", async () => {
  const { nextError } = await runAuth("Bearer locked-token");
  assert.equal(nextError.status, 401);
});

test("requireAuth rejects a customer account with 403", async () => {
  const { nextError } = await runAuth("Bearer customer-token");
  assert.equal(nextError.status, 403);
  assert.equal(nextError.code, "ADMIN_ACCESS_DENIED");
});

test("requireAuth accepts every internal role and loads the user from the DB", async () => {
  for (const token of ["admin-token", "sales-token", "warehouse-token"]) {
    const { req, nextError } = await runAuth(`Bearer ${token}`);
    assert.equal(nextError, undefined);
    assert.ok(req.adminUser);
    assert.equal(req.adminUser.is_active, true);
  }
});

test("requireModule denies a role without the module with 403", () => {
  const guard = rbac.requireModule("overview");
  const req = { adminUser: { roles: ["SALES_STAFF"] } };
  let nextError;
  guard(req, {}, (err) => {
    nextError = err;
  });
  assert.equal(nextError.status, 403);
  assert.equal(nextError.code, "FORBIDDEN_MODULE");
});

test("requireModule allows a role with the module", () => {
  const guard = rbac.requireModule("products");
  const req = { adminUser: { roles: ["WAREHOUSE_STAFF"] } };
  let called = false;
  guard(req, {}, (err) => {
    assert.equal(err, undefined);
    called = true;
  });
  assert.equal(called, true);
});
