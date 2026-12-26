const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const specDirectory = require("node:path").resolve(__dirname, "../../spec");
const fs = require("fs");
const path = require("path");
const manifest = require("../../package.json");

describe("ide-marksman package assets", () => {
  const root = path.join(specDirectory, "..");

  it("keeps the canonical description synchronized", () => {
    const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
    assert.equal(readme.split(/\r?\n/)[2], manifest.description);
    assert.equal(manifest.description, "Marksman language-server adapter for Markdown.");
  });

  it("ships its implementation and specs", () => {
    assert.deepEqual(manifest.files, ["lib", "spec", "test/integration"]);
    assert.equal(manifest.scripts.test, "npm run test:unit && npm run test:integration");
  });

  it("pins the live CI fixture to an official Marksman release", () => {
    const workflow = fs.readFileSync(path.join(root, ".github", "workflows", "ci.yml"), "utf8");
    assert.ok(workflow.includes("MARKSMAN_VERSION: 2026-02-08"));
    assert.ok(workflow.includes("marksman-linux-x64"));
    assert.ok(workflow.includes("node script/test-renderer.js ../ide-marksman/test/integration"));
  });
});
