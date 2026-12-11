"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { filterRecords } = require("../../admin/js/advanced-search");

const products = [
  { id: 12, name: "Khuyên tai vàng" },
  { id: 21, name: "Nhẫn bạc" },
];

test("product keyword search matches the PRO product code", () => {
  assert.deepEqual(filterRecords(products, { keyword: "PRO-12" }, "AND"), [
    products[0],
  ]);
});

test("product keyword search accepts code case and displayed hash prefix", () => {
  assert.deepEqual(filterRecords(products, { keyword: "#pro-12" }, "AND"), [
    products[0],
  ]);
});
