"use strict";

const authBll = require("./authBll");

class AdminAuthBll {
  login(credentials) {
    return authBll.adminLogin(credentials);
  }
}

module.exports = new AdminAuthBll();
