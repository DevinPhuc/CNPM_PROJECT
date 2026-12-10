"use strict";

const permissions = require("../../bll/permissions");
const { wrap, fullName } = require("../../utils/helpers");

class AdminAuthController {
  // SERVER_INSTANCE_ID is injected into createAdminRouter, so the caller binds it.
  me = (serverInstance) => wrap(async (req, res) => {
    const roles = req.adminUser.roles || [];
    res.json({
      user: {
        id: req.adminUser.id,
        email: req.adminUser.email,
        name: fullName(req.adminUser) || "Quản trị viên",
        roles,
      },
      roles,
      permissions: permissions.getPermissions(roles),
      scopes: permissions.getScopes(roles),
      serverInstance,
    });
  });
}

module.exports = new AdminAuthController();
