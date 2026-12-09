"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { mapRows, normalizeDob } = require("../../admin/js/import-utils");

test("maps staff columns to the staff API payload", () => {
  const result = mapRows(
    [
      ["Họ và tên", "Email", "Số điện thoại", "Chức vụ", "Địa chỉ làm việc", "Trạng thái"],
      [" Trần Thị B ", "B@Jewels.Vn", "0912345678", "Quản lý chi nhánh", "Q.1", "Đang làm việc"],
    ],
    "staff"
  );

  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0].data, {
    name: "Trần Thị B",
    email: "b@jewels.vn",
    phone: "0912345678",
    address: "Q.1",
    position: "Quản lý chi nhánh",
    status: "Làm việc",
  });
});

test("reports missing required headers instead of importing", () => {
  const result = mapRows([["Họ và tên"], ["Nguyễn Văn A"]], "staff");
  assert.deepEqual(result.missingHeaders, ["email"]);
  assert.equal(result.items.length, 0);
});

test("finds the header row below a title row", () => {
  const result = mapRows(
    [
      ["DANH SÁCH NHÂN VIÊN"],
      ["Họ và tên", "Email"],
      ["Nguyễn Văn A", "a@jewels.vn"],
    ],
    "staff"
  );
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].data.email, "a@jewels.vn");
  assert.equal(result.items[0].row, 3);
});

test("maps customer date formats to ISO dates", () => {
  const result = mapRows(
    [
      ["Khách hàng", "Email", "Số điện thoại", "Ngày sinh"],
      ["A", "a@gmail.com", "0900000001", "15/01/1995"],
      ["B", "b@gmail.com", "0900000002", "34714"],
      ["C", "c@gmail.com", "0900000003", "01/15/1995"],
      ["D", "d@gmail.com", "0900000004", new Date(1995, 0, 15)],
    ],
    "customers"
  );

  assert.deepEqual(result.items.map((i) => i.data.dob), [
    "1995-01-15",
    "1995-01-15",
    "1995-01-15",
    "1995-01-15",
  ]);
  assert.equal(normalizeDob("1995-01-15"), "1995-01-15");
  assert.equal(normalizeDob(new Date(1995, 0, 15).toISOString()), "1995-01-15");
});

test("rejects invalid customer email, date, and duplicate email rows", () => {
  const result = mapRows(
    [
      ["Họ và tên", "Email", "Số điện thoại", "Ngày sinh"],
      ["A", "a@gmail.com", "0900000001", "15/01/1995"],
      ["B", "b@gmail.com", "0900000002", "31/02/1995"],
      ["C", "a@gmail.com", "0900000003", "15/01/1995"],
      ["D", "c@example.com", "0900000004", "15/01/1995"],
    ],
    "customers"
  );

  assert.equal(result.items.length, 1);
  assert.equal(result.errors.length, 3);
  assert.match(result.errors[0].reason, /Ngày sinh/);
  assert.match(result.errors[1].reason, /trùng/);
  assert.match(result.errors[2].reason, /@gmail\.com/);
});
