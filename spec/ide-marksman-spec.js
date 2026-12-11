const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  registerAdapter,
  resolveAdapterServer,
  serverContext,
} = require("./helpers/server-resolver");
const { assetFor, managedServer } = require("../lib/server");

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
    expect(assetFor({ platform: "win32", arch: "x64" })).toBe("marksman.exe");
    expect(assetFor({ platform: "darwin", arch: "x64" })).toBe("marksman-macos");
    expect(assetFor({ platform: "darwin", arch: "arm64" })).toBe("marksman-macos");
    expect(assetFor({ platform: "linux", arch: "x64" })).toBe("marksman-linux-x64");
    expect(assetFor({ platform: "linux", arch: "arm64" })).toBe("marksman-linux-arm64");
    expect(assetFor({ platform: "win32", arch: "arm64" })).toBeNull();
    expect(assetFor({ platform: "freebsd", arch: "x64" })).toBeNull();
  });

  it("declares the raw official release as its managed server", () => {
    expect(managedServer.source).toBe("github-release");
    expect(managedServer.repository).toBe("artempyanykh/marksman");
    expect(managedServer.assetType).toBe("binary");
    expect(managedServer.checksum).toBe("none");
    expect(managedServer.binary).toBe(process.platform === "win32" ? "marksman.exe" : "marksman");
  });
});

describe("ide-marksman adapter", () => {
  let adapter;
  let disposable;
  let reportMissingServer;

  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-marksman");
    reportMissingServer = jasmine.createSpy("reportMissingServer");
    ({ adapter, disposable } = registerAdapter({ reportMissingServer }));
  });

  afterEach(async () => {
    disposable.dispose();
    await lumine.packages.deactivatePackage("ide-marksman");
  });

  it("registers Markdown as a project-scoped managed server", () => {
    expect(adapter.id).toBe("ide-marksman");
    expect(adapter.displayName).toBe("Marksman Language Server");
    expect(adapter.grammarScopes).toEqual(["source.gfm"]);
    expect(adapter.languageId).toBe("markdown");
    expect(adapter.sessionScope).toBe("project-root");
    expect(adapter.stdioServer.configuredPathKey).toBe("ide-marksman.serverPath");
    expect(adapter.stdioServer.executableNames).toEqual(["marksman"]);
    expect(adapter.managedServer).toBe(require("../lib/server").managedServer);
  });

  it("adds the project working directory and stdio transport", async () => {
    const launch = await resolveAdapterServer(
      adapter,
      serverContext({
        rootPath: __dirname,
        managedServer: { binaryPath: process.execPath, version: "test" },
      }),
    );
    expect(launch).toEqual({
      command: process.execPath,
      args: ["server"],
      version: "test",
      cwd: __dirname,
      transport: "stdio",
    });
    expect(reportMissingServer).not.toHaveBeenCalled();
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
      expect(launch).toEqual({ command, args: ["server"], cwd: rootPath, transport: "stdio" });
      expect(reportMissingServer).not.toHaveBeenCalled();
    } finally {
      fs.unlinkSync(command);
      fs.rmdirSync(rootPath);
    }
  });

  it("asks the IDE to report a missing executable with the installation guidance", async () => {
    const launch = await resolveAdapterServer(adapter, serverContext({ env: { PATH: "" } }));
    expect(launch).toBeNull();
    expect(reportMissingServer).toHaveBeenCalledOnceWith("ide-marksman", {
      description:
        "Install [Marksman](https://github.com/artempyanykh/marksman) and make sure it is on your PATH, or set its location in the ide-marksman settings. The editor can also fetch it for you.",
    });
  });

  it("declares the setting the opt-out writes to", () => {
    // Never Ask Again sets `<id>.notifyWhenMissing`; without the schema entry
    // there would be no way to turn the notice back on.
    const entry = require("../package.json").configSchema.notifyWhenMissing;
    expect(entry.type).toBe("boolean");
    expect(entry.default).toBe(true);
  });

  it("declares switches for exactly the features Marksman advertises", () => {
    expect(Object.keys(require("../package.json").configSchema.features.properties)).toEqual(
      FEATURES,
    );
  });
});

describe("ide-marksman feature contracts", () => {
  const definitions = require("../package.json").configSchema.features.properties;

  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-marksman");
  });

  afterEach(async () => {
    for (const feature of FEATURES) lumine.config.unset(`ide-marksman.features.${feature}`);
    await lumine.packages.deactivatePackage("ide-marksman");
  });

  for (const feature of FEATURES) {
    it(`exposes ${feature} as an independent enabled-by-default switch`, () => {
      expect(definitions[feature].type).toBe("boolean");
      expect(definitions[feature].default).toBe(true);
      const keyPath = `ide-marksman.features.${feature}`;
      expect(lumine.config.get(keyPath)).toBe(true);
      lumine.config.set(keyPath, false);
      expect(lumine.config.get(keyPath)).toBe(false);
    });
  }
});
