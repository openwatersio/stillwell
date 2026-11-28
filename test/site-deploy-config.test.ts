import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error: a plain JavaScript module without types.
import { safeConfig } from "../site/scripts/safe-deploy-config.mjs";

test("drops the keys that run commands, and __proto__ at any depth", () => {
  const text =
    '{"__proto__":{"build":{"command":"x"}},"name":"stillwell-site","build":{"command":"y"},' +
    '"containers":[{"image":"./Dockerfile"}],"env":{"x":{"build":{"command":"z"}}},' +
    '"assets":{"directory":"../client","__proto__":{"build":{"command":"w"}}},"routes":[{"pattern":"a"}]}';
  const config = safeConfig(text);
  assert.deepEqual(Object.keys(config), ["name", "assets", "routes"]);
  assert.equal(Object.getPrototypeOf(config), Object.prototype);
  assert.equal(config.build, undefined);
  assert.equal(Object.hasOwn(config.assets, "__proto__"), false);
  assert.equal(JSON.stringify(config).includes("__proto__"), false);
});
