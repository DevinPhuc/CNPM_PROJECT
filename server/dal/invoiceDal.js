"use strict";

const { db } = require("../config/db");
const { must, one } = require("../utils/helpers");

class InvoiceDal {
  async createInvoice(row) {
    const res = await db.from("invoices").insert(row).select("invoice_id");
    return one(must(res));
  }

  async createInvoiceDetails(rows) {
    if (!rows.length) return;
    must(await db.from("invoice_detail").insert(rows));
  }
}

module.exports = new InvoiceDal();
