const { describe, beforeEach, mock, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const specDirectory = require("node:path").resolve(__dirname, "../../spec");
const {
  registerAdapter,
  resolveAdapterServer,
  serverContext,
} = require("../../spec/helpers/server-resolver");

describe("ide-marksman managed source precedence", () => {
  let adapter, disposable, reportMissingServer;
  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-marksman");
    reportMissingServer = mock.fn();
    ({ adapter, disposable } = registerAdapter({ reportMissingServer }));
  });
  afterEach(async () => {
    disposable.dispose();
    lumine.config.unset("ide-marksman.serverPath");
    await lumine.packages.deactivatePackage("ide-marksman");
  });

  it("uses an explicit server without reading a damaged managed installation", async () => {
    lumine.config.set("ide-marksman.serverPath", process.execPath);
    const getManagedServer = mock.fn(() => {
      throw new Error("Damaged installation");
    });
    const launch = await resolveAdapterServer(
      adapter,
      serverContext({ rootPath: specDirectory, getManagedServer }),
    );
    assert.deepEqual(launch, {
      command: process.execPath,
      args: ["server"],
      cwd: specDirectory,
      transport: "stdio",
    });
    assert.equal(getManagedServer.mock.callCount(), 0);
    assert.equal(reportMissingServer.mock.callCount(), 0);
  });

  it("reports a damaged managed installation before falling back to discovery", async () => {
    const getManagedServer = mock.fn(() => {
      throw new Error("Damaged installation");
    });
    await assert.rejects(resolveAdapterServer(adapter, serverContext({ getManagedServer })), {
      message: "Damaged installation",
    });
    assert.equal(getManagedServer.mock.callCount(), 1);
    assert.equal(reportMissingServer.mock.callCount(), 0);
  });
});
