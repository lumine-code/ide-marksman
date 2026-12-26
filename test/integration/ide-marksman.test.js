const { describe, it, beforeEach, mock, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const specDirectory = require("node:path").resolve(__dirname, "../../spec");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  registerAdapter,
  resolveAdapterServer,
  serverContext,
} = require("../../spec/helpers/server-resolver");
const { assetFor, managedServer } = require("../../lib/server");

const FEATURES = [
  "diagnostics",
  "autocomplete",
  "hover",
  "definition",
  "references",
  "symbols",
  "rename",
  "codeActions",
  "codeLens",
  "semanticTokens",
];

describe("ide-marksman server resolution", () => {
  it("maps every official release target exactly", () => {
    assert.equal(assetFor({ platform: "win32", arch: "x64" }), "marksman.exe");
    assert.equal(assetFor({ platform: "darwin", arch: "x64" }), "marksman-macos");
    assert.equal(assetFor({ platform: "darwin", arch: "arm64" }), "marksman-macos");
    assert.equal(assetFor({ platform: "linux", arch: "x64" }), "marksman-linux-x64");
    assert.equal(assetFor({ platform: "linux", arch: "arm64" }), "marksman-linux-arm64");
    assert.equal(assetFor({ platform: "win32", arch: "arm64" }), null);
    assert.equal(assetFor({ platform: "freebsd", arch: "x64" }), null);
  });

  it("declares the raw official release as its managed server", () => {
    assert.equal(managedServer.source, "github-release");
    assert.equal(managedServer.repository, "artempyanykh/marksman");
    assert.equal(managedServer.assetType, "binary");
    assert.equal(managedServer.checksum, "none");
    assert.equal(managedServer.binary, process.platform === "win32" ? "marksman.exe" : "marksman");
  });
});

describe("ide-marksman adapter", () => {
  let adapter;
  let disposable;
  let reportMissingServer;

  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-marksman");
    reportMissingServer = mock.fn();
    ({ adapter, disposable } = registerAdapter({ reportMissingServer }));
  });

  afterEach(async () => {
    disposable.dispose();
    await lumine.packages.deactivatePackage("ide-marksman");
  });

  it("registers Markdown as a project-scoped managed server", () => {
    assert.equal(adapter.id, "ide-marksman");
    assert.equal(adapter.displayName, "Marksman Language Server");
    assert.deepEqual(adapter.grammarScopes, ["source.gfm"]);
    assert.equal(adapter.languageId, "markdown");
    assert.equal(adapter.sessionScope, "project-root");
    assert.equal(adapter.stdioServer.configuredPathKey, "ide-marksman.serverPath");
    assert.deepEqual(adapter.stdioServer.executableNames, ["marksman"]);
    assert.equal(adapter.managedServer, require("../../lib/server").managedServer);
  });

  it("adds the project working directory and stdio transport", async () => {
    const launch = await resolveAdapterServer(
      adapter,
      serverContext({
        rootPath: specDirectory,
        managedServer: { binaryPath: process.execPath, version: "test" },
      }),
    );
    assert.deepEqual(launch, {
      command: process.execPath,
      args: ["server"],
      version: "test",
      cwd: specDirectory,
      transport: "stdio",
    });
    assert.equal(reportMissingServer.mock.callCount(), 0);
  });

  it("finds the native executable on the project's relative PATH", async () => {
    const rootPath = fs.mkdtempSync(path.join(os.tmpdir(), "marksman-path-"));
    const command = path.join(rootPath, process.platform === "win32" ? "marksman.exe" : "marksman");
    fs.writeFileSync(command, "", { mode: 0o755 });
    try {
      const launch = await resolveAdapterServer(
        adapter,
        serverContext({ rootPath, env: { PATH: "." } }),
      );
      assert.deepEqual(launch, { command, args: ["server"], cwd: rootPath, transport: "stdio" });
      assert.equal(reportMissingServer.mock.callCount(), 0);
    } finally {
      fs.unlinkSync(command);
      fs.rmdirSync(rootPath);
    }
  });

  it("asks the IDE to report a missing executable with the installation guidance", async () => {
    const launch = await resolveAdapterServer(adapter, serverContext({ env: { PATH: "" } }));
    assert.equal(launch, null);
    assert.deepEqual(
      reportMissingServer.mock.calls.map((call) => call.arguments),
      [
        [
          "ide-marksman",
          {
            description:
              "Install [Marksman](https://github.com/artempyanykh/marksman) and make sure it is on your PATH, or set its location in the ide-marksman settings. The editor can also fetch it for you.",
          },
        ],
      ],
    );
  });

  it("declares the setting the opt-out writes to", () => {
    // Never Ask Again sets `<id>.notifyWhenMissing`; without the schema entry
    // there would be no way to turn the notice back on.
    const entry = require("../../package.json").configSchema.notifyWhenMissing;
    assert.equal(entry.type, "boolean");
    assert.equal(entry.default, true);
  });

  it("declares switches for exactly the features Marksman advertises", () => {
    assert.deepEqual(
      Object.keys(require("../../package.json").configSchema.features.properties),
      FEATURES,
    );
  });
});

describe("ide-marksman feature contracts", () => {
  const definitions = require("../../package.json").configSchema.features.properties;

  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-marksman");
  });

  afterEach(async () => {
    for (const feature of FEATURES) lumine.config.unset(`ide-marksman.features.${feature}`);
    await lumine.packages.deactivatePackage("ide-marksman");
  });

  for (const feature of FEATURES) {
    it(`exposes ${feature} as an independent enabled-by-default switch`, () => {
      assert.equal(definitions[feature].type, "boolean");
      assert.equal(definitions[feature].default, true);
      const keyPath = `ide-marksman.features.${feature}`;
      assert.equal(lumine.config.get(keyPath), true);
      lumine.config.set(keyPath, false);
      assert.equal(lumine.config.get(keyPath), false);
    });
  }
});
