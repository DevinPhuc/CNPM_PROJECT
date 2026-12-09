"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "../../admin-routes.js"), "utf8");
const routeLines = source
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => /^router\.(get|post|put|patch|delete)\(/.test(line));

test("every admin route is either public login or declares a module guard", () => {
  assert.ok(routeLines.length > 0, "no admin routes found");
  for (const line of routeLines) {
    if (line.includes('"/auth/login"')) {
      assert.ok(!line.includes("guardFor("), "login must stay public");
      continue;
    }
    if (line.includes('"/auth/me"')) {
      // Session endpoint is authentication-only: it must sit behind router.use(requireAuth).
      assert.ok(
        source.indexOf("router.use(rbac.requireAuth)") < source.indexOf('router.get("/auth/me"'),
        "auth/me must be registered after requireAuth"
      );
      continue;
    }
    assert.ok(
      line.includes("guardFor("),
      `route has no module guard (deny by default): ${line}`
    );
  }
});

test("the admin router still has the expected route count", () => {
  // 38 module-guarded routes + auth/me + public login.
  assert.equal(routeLines.length, 40);
});
