import assert from "node:assert/strict";
import fs from "node:fs";
import { it } from "node:test";
import { SERVER_INFO } from "../src/mcp/server.js";

it("keeps package.json, server.json and the server version in step", () => {
  // npm runs tests from the package root.
  const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
  const pkg = read("package.json");
  const registry = read("server.json");
  assert.equal(SERVER_INFO.version, pkg.version);
  assert.equal(registry.version, pkg.version);
  assert.equal(registry.packages[0].version, pkg.version);
  assert.equal(registry.packages[0].identifier, pkg.name);
  assert.equal(registry.name, pkg.mcpName);
  assert.ok(registry.description.length <= 100, "The registry allows 100 characters.");
});
