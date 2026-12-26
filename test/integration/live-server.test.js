const { describe, before, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const specDirectory = require("node:path").resolve(__dirname, "../../spec");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { findOnPath, registerAdapter } = require("../../spec/helpers/server-resolver");
const { LiveLspClient, fileUri, positionParams } = require("../../spec/helpers/live-lsp-client");

describe("ide-marksman official server", () => {
  let serverPath;
  let adapter, client, disposable, rootPath, indexSource, indexUri, targetUri;

  before(
    async () => {
      serverPath = process.env.MARKSMAN_PATH || (await findOnPath("marksman"));
    },
    { timeout: 30000 },
  );

  beforeEach(
    async () => {
      if (!serverPath) return;

      await lumine.packages.activatePackage("ide-marksman");
      lumine.config.set("ide-marksman.serverPath", serverPath);
      ({ adapter, disposable } = registerAdapter());
      rootPath = fs.mkdtempSync(path.join(os.tmpdir(), "ide-marksman-live-"));
      fs.cpSync(path.join(specDirectory, "fixtures", "drive"), rootPath, { recursive: true });
      indexSource = fs.readFileSync(path.join(rootPath, "index.md"), "utf8");
      indexUri = fileUri(path.join(rootPath, "index.md"));
      targetUri = fileUri(path.join(rootPath, "target.md"));
      client = new LiveLspClient(adapter, rootPath);
      await client.start();
      client.open(indexUri, indexSource);
      client.open(targetUri, fs.readFileSync(path.join(rootPath, "target.md"), "utf8"));
    },
    { timeout: 30000 },
  );

  afterEach(
    async () => {
      if (!serverPath) return;
      await client.stop();
      disposable.dispose();
      lumine.config.unset("ide-marksman.serverPath");
      await fs.promises.rm(rootPath, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
      await lumine.packages.deactivatePackage("ide-marksman");
    },
    { timeout: 30000 },
  );

  const indexDiagnostics = async () =>
    client.waitFor(
      () =>
        client
          .messages("textDocument/publishDiagnostics")
          .find(({ params }) => params.uri.toLowerCase().includes("/index.md"))?.params,
      "index diagnostics",
    );

  it("advertises every Marksman protocol feature and workspace route", { timeout: 30000 }, (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const capabilities = client.initializeResult.capabilities;
    assert.deepEqual(capabilities.textDocumentSync, { openClose: true, change: 1 });
    assert.deepEqual(capabilities.completionProvider.triggerCharacters, ["[", "#", "("]);
    assert.equal(capabilities.hoverProvider, true);
    assert.equal(capabilities.definitionProvider, true);
    assert.equal(capabilities.referencesProvider, true);
    assert.equal(capabilities.documentSymbolProvider, true);
    assert.equal(capabilities.workspaceSymbolProvider, true);
    assert.equal(capabilities.codeActionProvider.resolveProvider, false);
    assert.deepEqual(capabilities.codeLensProvider, {});
    assert.equal(capabilities.renameProvider.prepareProvider, true);
    assert.deepEqual(capabilities.executeCommandProvider.commands, []);
    assert.equal(capabilities.semanticTokensProvider.range, true);
    assert.equal(capabilities.semanticTokensProvider.full.delta, false);
    assert.deepEqual(capabilities.semanticTokensProvider.legend.tokenTypes, [
      "class",
      "class",
      "enumMember",
    ]);
    assert.deepEqual(capabilities.workspace.workspaceFolders, {
      supported: true,
      changeNotifications: true,
    });
    assert.equal(
      capabilities.workspace.fileOperations.didCreate.filters[0].pattern.glob,
      "**/*.{md,markdown}",
    );
    assert.deepEqual(capabilities.workspace.fileOperations.didDelete.filters[0].pattern.options, {
      ignoreCase: true,
    });
  });

  it(
    "publishes a precise diagnostic for a missing wiki-link target",
    { timeout: 30000 },
    async (t) => {
      if (!serverPath) return t.skip("marksman is unavailable");
      const diagnostics = await indexDiagnostics();
      assert.equal(diagnostics.diagnostics.length, 1);
      assert.partialDeepStrictEqual(diagnostics.diagnostics[0], {
        severity: 1,
        code: "2",
        source: "Marksman",
        message: "Link to non-existent document 'Missing Note'",
      });
      assert.deepEqual(diagnostics.diagnostics[0].range, {
        start: { line: 6, character: 24 },
        end: { line: 6, character: 40 },
      });
    },
  );

  it("updates diagnostics after a full-document change", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    await indexDiagnostics();
    const count = client.messages("textDocument/publishDiagnostics").length;
    client.change(indexUri, indexSource.replace("[[Missing Note]]", "[[Target Note]]"));
    const diagnostics = await client.waitFor(() => {
      const messages = client.messages("textDocument/publishDiagnostics");
      return messages.length > count ? messages.at(-1).params : null;
    }, "updated diagnostics");
    assert.deepEqual(diagnostics.diagnostics, []);
  });

  it("completes a partial wiki link with a server edit", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const result = await client.request("textDocument/completion", {
      ...positionParams(indexUri, 14, 28),
      context: { triggerKind: 1 },
    });
    assert.equal(result.isIncomplete, false);
    assert.equal(result.items.length, 1);
    assert.ok(
      ((actual) =>
        actual != null &&
        isDeepStrictEqual(actual.label, "Target Note") &&
        isDeepStrictEqual(actual.kind, 18) &&
        isDeepStrictEqual(actual.detail, "target.md") &&
        isDeepStrictEqual(actual.filterText, "[[Target Note]]"))(result.items[0]),
    );
    assert.equal(result.items[0].textEdit.newText, "[[target-note]]");
  });

  it("previews the complete target document on hover", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const hover = await client.request("textDocument/hover", positionParams(indexUri, 6, 8));
    assert.equal(hover.contents.kind, "markdown");
    assert.ok(hover.contents.value.includes("# Target Note"));
    assert.ok(hover.contents.value.includes("This heading has incoming links."));
  });

  it(
    "navigates a wiki link despite Marksman's non-canonical Windows URI",
    { timeout: 30000 },
    async (t) => {
      if (!serverPath) return t.skip("marksman is unavailable");
      const definition = await client.request(
        "textDocument/definition",
        positionParams(indexUri, 6, 8),
      );
      assert.match(definition.uri.toLowerCase(), /target\.md$/);
      if (process.platform === "win32") assert.ok(definition.uri.toLowerCase().includes("%3a"));
      assert.deepEqual(definition.range, {
        start: { line: 0, character: 0 },
        end: { line: 0, character: 13 },
      });
    },
  );

  it("finds Markdown and wiki references across the project", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const references = await client.request("textDocument/references", {
      ...positionParams(targetUri, 0, 3),
      context: { includeDeclaration: true },
    });
    assert.equal(references.length, 4);
    assert.equal(references.filter(({ uri }) => uri.toLowerCase().endsWith("index.md")).length, 3);
    assert.equal(
      references.some(({ uri }) => uri.toLowerCase().endsWith("target.md")),
      true,
    );
  });

  it("returns a hierarchical document outline", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const symbols = await client.request("textDocument/documentSymbol", {
      textDocument: { uri: indexUri },
    });
    assert.equal(symbols.length, 1);
    assert.equal(symbols[0].name, "Project Notes");
    assert.deepEqual(
      symbols[0].children.map(({ name }) => name),
      ["Contents", "Tasks"],
    );
    assert.deepEqual(symbols[0].selectionRange.start, { line: 0, character: 0 });
  });

  it("searches headings across the workspace", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const symbols = await client.request("workspace/symbol", { query: "Target" });
    assert.equal(symbols.length, 1);
    assert.equal(symbols[0].name, "H1: Target Note");
    assert.match(symbols[0].location.uri.toLowerCase(), /target\.md$/);
  });

  it("prepares and computes a cross-document heading rename", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const prepared = await client.request(
      "textDocument/prepareRename",
      positionParams(targetUri, 0, 3),
    );
    assert.deepEqual(prepared, {
      start: { line: 0, character: 2 },
      end: { line: 0, character: 13 },
    });
    const edit = await client.request("textDocument/rename", {
      ...positionParams(targetUri, 0, 3),
      newName: "Renamed Note",
    });
    assert.equal(edit.documentChanges.length, 2);
    assert.deepEqual(
      edit.documentChanges[0].edits.map(({ newText }) => newText),
      ["renamed-note", "renamed-note"],
    );
    assert.equal(edit.documentChanges[1].edits[0].newText, "Renamed Note");
  });

  it("offers table-of-contents and missing-file edits", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const diagnostics = await indexDiagnostics();
    const actions = await client.request("textDocument/codeAction", {
      textDocument: { uri: indexUri },
      range: { start: { line: 6, character: 24 }, end: { line: 6, character: 40 } },
      context: { diagnostics: diagnostics.diagnostics },
    });
    assert.deepEqual(
      actions.map(({ title }) => title),
      ["Create a Table of Contents", "Create `Missing Note.md`"],
    );
    assert.ok(actions[0].edit.changes[indexUri][0].newText.includes("[Tasks](#tasks)"));
    assert.equal(actions[1].edit.documentChanges[0].kind, "create");
    assert.ok(actions[1].edit.documentChanges[0].uri.includes("Missing%20Note.md"));
  });

  it("returns reference code lenses and accepts their command", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const lenses = await client.request("textDocument/codeLens", {
      textDocument: { uri: targetUri },
    });
    assert.deepEqual(
      lenses.map(({ command }) => command.title),
      ["3 references", "2 references"],
    );
    assert.equal(lenses[0].command.command, "marksman.findReferences");
    assert.equal(await client.request("workspace/executeCommand", lenses[0].command), 0);
  });

  it(
    "classifies links through full and range semantic-token requests",
    { timeout: 30000 },
    async (t) => {
      if (!serverPath) return t.skip("marksman is unavailable");
      const full = await client.request("textDocument/semanticTokens/full", {
        textDocument: { uri: indexUri },
      });
      const range = await client.request("textDocument/semanticTokens/range", {
        textDocument: { uri: indexUri },
        range: { start: { line: 6, character: 0 }, end: { line: 9, character: 0 } },
      });
      assert.equal(full.data.length, 15);
      assert.equal(full.data.length % 5, 0);
      assert.equal(range.data.length, 10);
      assert.equal(range.data.length % 5, 0);
    },
  );

  it("indexes files announced through workspace file operations", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const freshPath = path.join(rootPath, "fresh.md");
    const freshUri = fileUri(freshPath);
    fs.writeFileSync(freshPath, "# Fresh Document\n");
    client.notify("workspace/didCreateFiles", { files: [{ uri: freshUri }] });
    const created = await client.waitFor(async () => {
      const symbols = await client.request("workspace/symbol", { query: "Fresh" });
      return symbols.length ? symbols : null;
    }, "created file symbol");
    assert.equal(created[0].name, "H1: Fresh Document");

    fs.rmSync(freshPath);
    client.notify("workspace/didDeleteFiles", { files: [{ uri: freshUri }] });
    await client.waitFor(async () => {
      const symbols = await client.request("workspace/symbol", { query: "Fresh" });
      return symbols.length === 0;
    }, "deleted file removal");
  });

  it("adopts and removes another workspace folder", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    const secondRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ide-marksman-folder-"));
    const secondUri = fileUri(secondRoot);
    try {
      fs.writeFileSync(path.join(secondRoot, ".marksman.toml"), "");
      fs.writeFileSync(path.join(secondRoot, "secondary.md"), "# Secondary Workspace\n");
      client.notify("workspace/didChangeWorkspaceFolders", {
        event: {
          added: [{ uri: secondUri, name: path.basename(secondRoot) }],
          removed: [],
        },
      });
      const added = await client.waitFor(async () => {
        const symbols = await client.request("workspace/symbol", { query: "Secondary" });
        return symbols.length ? symbols : null;
      }, "added workspace folder");
      assert.equal(added[0].name, "H1: Secondary Workspace");

      client.notify("workspace/didChangeWorkspaceFolders", {
        event: {
          added: [],
          removed: [{ uri: secondUri, name: path.basename(secondRoot) }],
        },
      });
      await client.waitFor(async () => {
        const symbols = await client.request("workspace/symbol", { query: "Secondary" });
        return symbols.length === 0;
      }, "removed workspace folder");
    } finally {
      fs.rmSync(secondRoot, { recursive: true, force: true });
    }
  });

  it("closes a document and shuts down without server errors", { timeout: 30000 }, async (t) => {
    if (!serverPath) return t.skip("marksman is unavailable");
    client.close(indexUri);
    client.close(targetUri);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.ok(!client.stderr.includes("ERR"));
    assert.equal(client.child.exitCode, null);
  });
});
