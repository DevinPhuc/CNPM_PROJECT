"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const express = require("express");
const { createAdminRouter } = require("../../admin-routes");

class FakeQuery {
  constructor(db, table) {
    this.db = db;
    this.table = table;
    this.operation = "select";
    this.payload = null;
  }

  select() {
    return this;
  }

  insert(payload) {
    this.operation = "insert";
    this.payload = payload;
    return this;
  }

  delete() {
    this.operation = "delete";
    return this;
  }

  eq() {
    return this;
  }

  in() {
    return this;
  }

  limit() {
    return this;
  }

  order() {
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve(this.db.execute(this)).then(resolve, reject);
  }
}

function createTestServer() {
  const inserted = {
    products: [],
    variants: [],
    receiptItems: [],
  };
  let nextProductId = 10;
  let nextVariantId = 20;

  const db = {
    from(table) {
      return new FakeQuery(this, table);
    },
    execute(query) {
      if (query.operation === "select") {
        const rows = {
          users: [{
            id: 1,
            roles: ["WAREHOUSE_STAFF"],
            is_active: true,
          }],
          suppliers: [{ sup_id: 1 }],
          categories: [{ cat_id: 2 }],
          products: [],
        }[query.table] || [];
        return { data: rows, error: null };
      }

      if (query.table === "products" && query.operation === "insert") {
        const product = { ...query.payload, pro_id: nextProductId++ };
        inserted.products.push(product);
        return { data: [product], error: null };
      }

      if (query.table === "product_variants" && query.operation === "insert") {
        const variants = (Array.isArray(query.payload)
          ? query.payload
          : [query.payload]
        ).map((variant) => ({
          ...variant,
          variant_id: nextVariantId++,
        }));
        inserted.variants.push(...variants);
        return { data: variants, error: null };
      }

      if (query.table === "goods_receipt" && query.operation === "insert") {
        return { data: [{ gr_id: 30 }], error: null };
      }

      if (query.table === "gr_details" && query.operation === "insert") {
        inserted.receiptItems.push(...query.payload);
        return { data: query.payload, error: null };
      }

      return { data: [], error: null };
    },
  };

  const app = express();
  app.use(express.json());
  app.use(createAdminRouter({
    db,
    HttpError: class HttpError extends Error {
      constructor(status, message) {
        super(message);
        this.status = status;
      }
    },
    wrap: (handler) => (req, res, next) =>
      Promise.resolve(handler(req, res, next)).catch(next),
    must: (result) => {
      if (result.error) throw new Error(result.error.message);
      return result.data;
    },
    one: (rows) => rows?.[0] || null,
    splitName: () => ({}),
    fullName: () => "",
    bcrypt: {},
    jwt: { verify: () => ({ sub: 1 }) },
    JWT_SECRET: "test-secret",
  }));
  app.use((error, _req, res, _next) => {
    res.status(error.status || 500).json({ error: error.message });
  });

  return { app, inserted };
}

async function postReceipt(t, items) {
  const { app, inserted } = createTestServer();
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/receipts`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer test-token",
    },
    body: JSON.stringify({ supplierId: 1, items }),
  });
  return { response, inserted };
}

test("new receipt product creates one product with a variant per named type", async (t) => {
  const { response, inserted } = await postReceipt(t, [
    {
      isNew: true,
      productName: "Nhẫn vàng",
      categoryId: 2,
      productType: "Vàng 18K",
      quantity: 2,
      unitCost: 500000,
    },
    {
      isNew: true,
      productName: "Nhẫn vàng",
      categoryId: 2,
      productType: "Vàng 24K",
      quantity: 3,
      unitCost: 700000,
    },
  ]);

  assert.equal(response.status, 201);
  assert.equal(inserted.products.length, 1);
  assert.deepEqual(
    inserted.variants.map((variant) => variant.material),
    ["Vàng 18K", "Vàng 24K"],
  );
  assert.deepEqual(
    inserted.receiptItems.map((item) => item.quantity),
    [2, 3],
  );
});

test("new receipt product leaves its type unset when omitted", async (t) => {
  const { response, inserted } = await postReceipt(t, [
    {
      isNew: true,
      productName: "Dây chuyền",
      categoryId: 2,
      productType: "",
      quantity: 1,
      unitCost: 500000,
    },
  ]);

  assert.equal(response.status, 201);
  assert.equal(inserted.variants.length, 1);
  assert.equal(inserted.variants[0].material, null);
});
