const {
  registerAdapter,
  resolveAdapterServer,
  serverContext,
} = require("./helpers/server-resolver");

describe("ide-marksman managed source precedence", () => {
  let adapter, disposable, reportMissingServer;
  beforeEach(async () => {
    await lumine.packages.activatePackage("ide-marksman");
    reportMissingServer = jasmine.createSpy("reportMissingServer");
    ({ adapter, disposable } = registerAdapter({ reportMissingServer }));
  });
  afterEach(async () => {
    disposable.dispose();
    lumine.config.unset("ide-marksman.serverPath");
    await lumine.packages.deactivatePackage("ide-marksman");
  });

  it("uses an explicit server without reading a damaged managed installation", async () => {
    lumine.config.set("ide-marksman.serverPath", process.execPath);
    const getManagedServer = jasmine
      .createSpy("managed installation")
      .and.throwError("Damaged installation");
    const launch = await resolveAdapterServer(
      adapter,
      serverContext({ rootPath: __dirname, getManagedServer }),
    );
    expect(launch).toEqual({
      command: process.execPath,
      args: ["server"],
      cwd: __dirname,
      transport: "stdio",
    });
    expect(getManagedServer).not.toHaveBeenCalled();
    expect(reportMissingServer).not.toHaveBeenCalled();
  });

  it("reports a damaged managed installation before falling back to discovery", async () => {
    const getManagedServer = jasmine
      .createSpy("managed installation")
      .and.throwError("Damaged installation");
    await expectAsync(
      resolveAdapterServer(adapter, serverContext({ getManagedServer })),
    ).toBeRejectedWithError("Damaged installation");
    expect(getManagedServer).toHaveBeenCalledTimes(1);
    expect(reportMissingServer).not.toHaveBeenCalled();
  });
});
