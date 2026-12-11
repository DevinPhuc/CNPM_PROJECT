"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  primaryRole,
  normalizeInternalRole,
  assertRoleChange,
  assertStatusChange,
  assertStaffSelf,
  assertCustomerTarget,
  assertStockOnly,
  assertNoProductCreateDelete,
} = require("../../bll/role-management.bll");

const actor = "actor-1";
const other = "target-1";

test("normalizeInternalRole accepts only internal roles", () => {
  assert.equal(normalizeInternalRole("admin"), "ADMIN");
  assert.equal(normalizeInternalRole("sales_staff"), "SALES_STAFF");
  assert.equal(normalizeInternalRole("warehouse_staff"), "WAREHOUSE_STAFF");

  assert.throws(() => normalizeInternalRole("CUSTOMER"), {
    status: 400,
    code: "INVALID_ROLE",
  });
  assert.throws(() => normalizeInternalRole(""), {
    status: 400,
    code: "INVALID_ROLE",
  });
});

test("primaryRole resolves a single effective role", () => {
  assert.equal(primaryRole(["ADMIN"]), "ADMIN");
  assert.equal(primaryRole(["SALES_STAFF"]), "SALES_STAFF");
  assert.equal(primaryRole(["WAREHOUSE_STAFF"]), "WAREHOUSE_STAFF");
  assert.equal(primaryRole(["CUSTOMER"]), "CUSTOMER");
  assert.equal(primaryRole([]), null);
});

test("role change allows a normal internal transition", () => {
  const result = assertRoleChange({
    actorId: actor,
    target: { id: other, roles: ["SALES_STAFF"] },
    newRole: "WAREHOUSE_STAFF",
    activeAdminCount: 1,
  });
  assert.deepEqual(result, {
    oldRole: "SALES_STAFF",
    newRole: "WAREHOUSE_STAFF",
  });
});

test("role change blocks self modification", () => {
  assert.throws(
    () =>
      assertRoleChange({
        actorId: actor,
        target: { id: actor, roles: ["ADMIN"] },
        newRole: "SALES_STAFF",
        activeAdminCount: 2,
      }),
    { status: 400, code: "SELF_ROLE_CHANGE" }
  );
});

test("role change blocks CUSTOMER to internal transition", () => {
  assert.throws(
    () =>
      assertRoleChange({
        actorId: actor,
        target: { id: other, roles: ["CUSTOMER"] },
        newRole: "SALES_STAFF",
        activeAdminCount: 2,
      }),
    { status: 400, code: "INVALID_ROLE_TRANSITION" }
  );
});

test("role change blocks internal to CUSTOMER transition", () => {
  assert.throws(
    () =>
      assertRoleChange({
        actorId: actor,
        target: { id: other, roles: ["SALES_STAFF"] },
        newRole: "CUSTOMER",
        activeAdminCount: 2,
      }),
    { status: 400, code: "INVALID_ROLE_TRANSITION" }
  );
});

test("role change blocks demoting the last active admin", () => {
  assert.throws(
    () =>
      assertRoleChange({
        actorId: actor,
        target: { id: other, roles: ["ADMIN"] },
        newRole: "SALES_STAFF",
        activeAdminCount: 1,
      }),
    { status: 400, code: "LAST_ADMIN" }
  );

  assert.doesNotThrow(() =>
    assertRoleChange({
      actorId: actor,
      target: { id: other, roles: ["ADMIN"] },
      newRole: "SALES_STAFF",
      activeAdminCount: 2,
    })
  );
});

test("status change allows a normal internal lock", () => {
  const result = assertStatusChange({
    actorId: actor,
    target: { id: other, roles: ["SALES_STAFF"] },
    newActive: false,
    activeAdminCount: 1,
  });
  assert.deepEqual(result, { role: "SALES_STAFF" });
});

test("status change blocks non-admins from locking or unlocking accounts", () => {
  assert.throws(
    () =>
      assertStatusChange({
        actorId: actor,
        actorRoles: ["SALES_STAFF"],
        target: { id: other, roles: ["CUSTOMER"] },
        newActive: false,
        activeAdminCount: 1,
      }),
    { status: 403, code: "FORBIDDEN_LOCK" }
  );
});

test("status change blocks self lock", () => {
  assert.throws(
    () =>
      assertStatusChange({
        actorId: actor,
        target: { id: actor, roles: ["ADMIN"] },
        newActive: false,
        activeAdminCount: 2,
      }),
    { status: 400, code: "SELF_LOCK" }
  );
});

test("status change blocks locking customer accounts from account management", () => {
  assert.throws(
    () =>
      assertStatusChange({
        actorId: actor,
        target: { id: other, roles: ["CUSTOMER"] },
        newActive: false,
        activeAdminCount: 2,
      }),
    { status: 400, code: "CUSTOMER_ACCOUNT_LOCK" }
  );
});

test("status change blocks locking the last active admin", () => {
  assert.throws(
    () =>
      assertStatusChange({
        actorId: actor,
        target: { id: other, roles: ["ADMIN"] },
        newActive: false,
        activeAdminCount: 1,
      }),
    { status: 400, code: "LAST_ADMIN" }
  );
});

// ---------- FR5 scopes ----------
const staffScope = { staffSelfOnly: true };

test("staff self scope allows own profile with editable fields only", () => {
  assert.doesNotThrow(() =>
    assertStaffSelf({
      scopes: staffScope,
      actorId: "u1",
      targetId: "u1",
      body: { name: "A", phone: "090", address: "HCM" },
    })
  );
});

test("staff self scope blocks editing another employee", () => {
  assert.throws(
    () => assertStaffSelf({ scopes: staffScope, actorId: "u1", targetId: "u2", body: {} }),
    { status: 403, code: "FORBIDDEN_SCOPE" }
  );
});

test("staff self scope blocks email, position, status and role fields", () => {
  for (const field of ["email", "position", "status", "roles"]) {
    assert.throws(
      () =>
        assertStaffSelf({
          scopes: staffScope,
          actorId: "u1",
          targetId: "u1",
          body: { [field]: "x" },
        }),
      { status: 403, code: "FORBIDDEN_FIELD" }
    );
  }
});

test("staff self scope does not restrict admins", () => {
  assert.doesNotThrow(() =>
    assertStaffSelf({ scopes: {}, actorId: "a", targetId: "b", body: { position: "Kho" } })
  );
});

test("customer target guard only accepts CUSTOMER accounts", () => {
  assert.doesNotThrow(() => assertCustomerTarget({ roles: ["CUSTOMER"] }));
  for (const role of ["ADMIN", "SALES_STAFF", "WAREHOUSE_STAFF"]) {
    assert.throws(() => assertCustomerTarget({ roles: [role] }), {
      status: 403,
      code: "FORBIDDEN_SCOPE",
    });
  }
});

test("stock scope accepts stock/quantity only", () => {
  assert.doesNotThrow(() =>
    assertStockOnly({ scopes: { productStockOnly: true }, body: { stock: 5 } })
  );
  assert.doesNotThrow(() =>
    assertStockOnly({ scopes: { productStockOnly: true }, body: { quantity: 5 } })
  );
  assert.doesNotThrow(() =>
    assertStockOnly({
      scopes: { productStockOnly: true },
      body: { stock: 5, variantId: 12 },
    })
  );
  for (const field of ["price", "sale_price", "is_active", "name", "description"]) {
    assert.throws(
      () =>
        assertStockOnly({
          scopes: { productStockOnly: true },
          body: { stock: 5, [field]: "x" },
        }),
      { status: 403, code: "FORBIDDEN_FIELD" }
    );
  }
});

test("stock scope does not restrict admins", () => {
  assert.doesNotThrow(() => assertStockOnly({ scopes: {}, body: { price: 1 } }));
});

test("warehouse cannot create or delete products", () => {
  assert.throws(
    () => assertNoProductCreateDelete({ scopes: { productStockOnly: true } }),
    { status: 403, code: "FORBIDDEN_SCOPE" }
  );
  assert.doesNotThrow(() => assertNoProductCreateDelete({ scopes: {} }));
});
