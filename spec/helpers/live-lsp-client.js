const { resolveAdapterServer, serverContext } = require("./server-resolver");
const path = require("path");
const { pathToFileURL } = require("url");

const { LspTestClient } = require(
  path.join(lumine.packages.resolvePackagePath("ide"), "spec", "helpers", "live-lsp-client"),
);

const capabilities = () => ({
  workspace: {
    applyEdit: true,
    configuration: true,
    workspaceFolders: true,
    workspaceEdit: {
      documentChanges: true,
      resourceOperations: ["create", "rename", "delete"],
    },
    didChangeWatchedFiles: {
      dynamicRegistration: true,
      relativePatternSupport: true,
    },
    fileOperations: {
      dynamicRegistration: false,
      didCreate: true,
      didRename: true,
      didDelete: true,
    },
  },
  textDocument: {
    synchronization: { dynamicRegistration: false, didSave: true },
    completion: {
      dynamicRegistration: true,
      contextSupport: true,
      completionItem: {
        snippetSupport: true,
        documentationFormat: ["markdown", "plaintext"],
      },
    },
    hover: {
      dynamicRegistration: true,
      contentFormat: ["markdown", "plaintext"],
    },
    definition: { dynamicRegistration: true, linkSupport: true },
    references: { dynamicRegistration: true },
    documentSymbol: {
      dynamicRegistration: true,
      hierarchicalDocumentSymbolSupport: true,
    },
    rename: { dynamicRegistration: true, prepareSupport: true },
    codeAction: { dynamicRegistration: true, dataSupport: true },
    codeLens: { dynamicRegistration: true },
    semanticTokens: {
      dynamicRegistration: true,
      requests: { range: true, full: { delta: true } },
      tokenTypes: [],
      tokenModifiers: [],
      formats: ["relative"],
    },
    publishDiagnostics: {
      relatedInformation: true,
      tagSupport: { valueSet: [1, 2] },
      versionSupport: true,
      codeDescriptionSupport: true,
      dataSupport: true,
    },
  },
  window: { workDoneProgress: true, showDocument: { support: true } },
  general: { positionEncodings: ["utf-16"] },
});

class LiveLspClient extends LspTestClient {
  constructor(adapter, rootPath) {
    super(adapter, rootPath, { shutdownTimeout: 2000 });
    this.appliedEdits = [];
  }

  async start() {
    const launch = await resolveAdapterServer(
      this.adapter,
      serverContext({ rootPath: this.rootPath }),
    );
    if (!launch) throw new Error("Marksman is not installed on PATH");
    this.connect(launch);

    this.connection.onRequest("workspace/workspaceFolders", () => this.workspaceFolders);
    this.connection.onRequest("workspace/applyEdit", ({ label, edit }) => {
      this.appliedEdits.push({ label, edit });
      return { applied: true };
    });
    this.connection.onRequest("window/workDoneProgress/create", () => null);
    this.connection.onRequest("window/showDocument", () => ({ success: true }));
    this.connection.listen();

    const rootUri = pathToFileURL(this.rootPath).href;
    this.workspaceFolders = [{ uri: rootUri, name: path.basename(this.rootPath) }];
    this.initializeResult = await this.request("initialize", {
      processId: process.pid,
      clientInfo: { name: "Lumine adapter integration specs", version: "1.0.0" },
      rootUri,
      workspaceFolders: this.workspaceFolders,
      capabilities: capabilities(),
    });
    this.connection.sendNotification("initialized", {});
    return this.initializeResult;
  }

  open(uri, text, version = 1) {
    this.notify("textDocument/didOpen", {
      textDocument: { uri, languageId: "markdown", version, text },
    });
  }

  close(uri) {
    this.notify("textDocument/didClose", { textDocument: { uri } });
  }
}

exports.LiveLspClient = LiveLspClient;
exports.fileUri = (filePath) => pathToFileURL(filePath).href;
exports.positionParams = (uri, line, character) => ({
  textDocument: { uri },
  position: { line, character },
});
