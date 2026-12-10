"use strict";

const accountBll = require("../../bll/accountBll");
const { wrap } = require("../../utils/helpers");

class AdminAccountController {
  list = wrap(async (_req, res) => {
    res.json(await accountBll.list());
  });

  create = wrap(async (req, res) => {
    res.json(await accountBll.create(req.body || {}));
  });

  update = wrap(async (req, res) => {
    res.json(await accountBll.update(req.params.id, req.body || {}, req.adminUser.id));
  });

  toggleActive = wrap(async (req, res) => {
    res.json(await accountBll.toggleActive(req.params.id, req.adminUser));
  });
}

module.exports = new AdminAccountController();
