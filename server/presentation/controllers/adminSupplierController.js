"use strict";

const supplierBll = require("../../bll/supplierBll");
const { wrap } = require("../../utils/helpers");

class AdminSupplierController {
  list = wrap(async (_req, res) => {
    res.json(await supplierBll.list());
  });

  create = wrap(async (req, res) => {
    const result = await supplierBll.create(req.body || {});
    res.status(201).json(result);
  });

  update = wrap(async (req, res) => {
    res.json(await supplierBll.update(req.params.id, req.body || {}));
  });

  remove = wrap(async (req, res) => {
    res.json(await supplierBll.softDelete(req.params.id));
  });
}

module.exports = new AdminSupplierController();
