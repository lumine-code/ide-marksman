const { managedServer } = require("./server");

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "ide-marksman",
      tips: [
        "{{packageName}} provides link completion, navigation, references, and refactoring whenever Markdown is open.",
      ],
    };
  },

  consumeIde(service) {
    const adapter = {
      id: "ide-marksman",
      displayName: "Marksman Language Server",
      grammarScopes: ["source.gfm"],
      languageId: "markdown",
      sessionScope: "project-root",
      managedServer,
      stdioServer: {
        configuredPathKey: "ide-marksman.serverPath",
        executableNames: ["marksman"],
        args: ["server"],
        onMissingServer: () =>
          service.reportMissingServer("ide-marksman", {
            description:
              "Install [Marksman](https://github.com/artempyanykh/marksman) and make sure it is on your PATH, or set its location in the ide-marksman settings. The editor can also fetch it for you.",
          }),
      },
    };

    return service.registerAdapter(adapter);
  },
};
