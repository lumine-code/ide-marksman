const path = require("node:path");
const { createServerResolver, resolveAdapterServer } = require(
  path.join(lumine.packages.resolvePackagePath("ide"), "lib", "server-resolver"),
);

exports.resolveAdapterServer = resolveAdapterServer;
exports.serverContext = ({ managedServer = null, ...overrides } = {}) => ({
  rootPath: __dirname,
  resolver: createServerResolver(),
  getManagedServer: () => managedServer,
  ...overrides,
});

exports.registerAdapter = (overrides = {}) => {
  const main = lumine.packages.getActivePackage("ide-marksman").mainModule;
  let adapter;
  const disposable = main.consumeIde({
    registerAdapter(registered) {
      adapter = registered;
      return { dispose() {} };
    },
    ...overrides,
  });
  return { adapter, disposable };
};
exports.findOnPath = async (name, env = process.env, platform = process.platform) => {
  const [executable] = await createServerResolver().findExecutables(name, { env, platform });
  return executable ?? null;
};
