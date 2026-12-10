"use strict";

const customerBll = require("../../bll/customerBll");
const { wrap } = require("../../utils/helpers");

class AdminCustomerController {
  list = wrap(async (_req, res) => {
    res.json(await customerBll.list());
  });

  create = wrap(async (req, res) => {
    const result = await customerBll.create(req.body || {});
    res.status(201).json(result);
  });

  update = wrap(async (req, res) => {
    res.json(await customerBll.update(req.params.id, req.body || {}, req.adminUser));
  });

  toggleActive = wrap(async (req, res) => {
    res.json(await customerBll.toggleActive(req.params.id, req.adminUser));
  });
}

module.exports = new AdminCustomerController();
