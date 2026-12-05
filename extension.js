const vscode = require("vscode");
const { spawn } = require("child_process");
const fs = require("fs/promises");
const path = require("path");
const vm = require("vm");
const { validateConfig } = require("./config");
const { addImplicitItems, findImplicitItems } = require("./script-discovery");

const configFileName = ".vscode/palette-script.json";
const permanentCommands = require("./permanent-commands.json");
let output;

function getWorkspaceFolder() {
  const editor = vscode.window.activeTextEditor;
  const folder =
    (editor && vscode.workspace.getWorkspaceFolder(editor.document.uri)) ||
    vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new Error("Open a workspace folder before running a palette script.");
  }
  return folder;
}

async function readConfigDocument(workspaceFolder) {
  const configPath = path.join(workspaceFolder.uri.fsPath, configFileName);
  let document;
  try {
    document = await vscode.workspace.openTextDocument(vscode.Uri.file(configPath));
  } catch (error) {
    throw new Error(`Cannot open ${configPath}: ${error.message}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(document.getText());
  } catch (error) {
    throw new Error(`Invalid JSON in ${configPath}: ${error.message}`);
  }

  try {
    return { document, raw: parsed, config: validateConfig(parsed) };
  } catch (error) {
    throw new Error(`Invalid configuration in ${configPath}: ${error.message}`);
  }
}

async function saveConfigDocument(document, config) {
  const currentText = document.getText();
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(document.positionAt(0), document.positionAt(currentText.length)),
    `${JSON.stringify(config, null, 2)}\n`,
  );
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error("VS Code could not update the palette-script configuration.");
  }
  if (!(await document.save())) {
    throw new Error("The palette-script configuration could not be saved.");
  }
}

async function loadConfig(workspaceFolder) {
  const { config } = await readConfigDocument(workspaceFolder);
  return config;
}

function getConfigRoot(workspaceFolder, config) {
  return path.resolve(workspaceFolder.uri.fsPath, config.path);
}

function resolveItem(item, configRoot) {
  const categoryDirectory = path.resolve(
    configRoot,
    item.categoryPath,
  );
  const scriptPath = path.resolve(categoryDirectory, item.path);
  const defaultInterpreters = {
    ".sh": "sh",
    ".py": "python3",
    ".js": "node",
  };
  const interpreter =
    item.interpreter || defaultInterpreters[path.extname(scriptPath).toLowerCase()];
  const command = interpreter || scriptPath;
  const args = interpreter
    ? [scriptPath, ...item.args]
    : item.args;
  return { command, args, cwd: categoryDirectory, scriptPath, interpreter };
}

function runItem(item, configRoot) {
  const { command, args, cwd, scriptPath, interpreter } = resolveItem(item, configRoot);
  output.show(true);
  output.appendLine(`\n$ ${interpreter ? `${interpreter} ${scriptPath}` : scriptPath}`);

  return new Promise((resolve, reject) => {
    const process = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true,
    });

    process.stdout.on("data", (chunk) => output.append(chunk.toString()));
    process.stderr.on("data", (chunk) => output.append(chunk.toString()));
    process.once("error", reject);
    process.once("close", (code, signal) => {
      if (code === 0) {
        output.appendLine("\nProcess completed successfully.");
        resolve();
      } else {
        const reason = signal ? `signal ${signal}` : `exit code ${code}`;
        reject(new Error(`${item.text} failed with ${reason}. See the Palette Script output.`));
      }
    });
  });
}

function runProcess(command, args, cwd, step) {
  output.appendLine(`\n[${step}] ${command} ${args.join(" ")}`);
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true,
    });

    child.stdout.on("data", (chunk) => output.append(chunk.toString()));
    child.stderr.on("data", (chunk) => output.append(chunk.toString()));
    child.once("error", (error) => {
      reject(new Error(`Could not start ${command} during ${step}: ${error.message}`));
    });
    child.once("close", (code, signal) => {
      if (code === 0) {
        output.appendLine(`\n${step} completed.`);
        resolve();
      } else {
        const reason = signal ? `signal ${signal}` : `exit code ${code}`;
        reject(new Error(`${step} failed with ${reason}. See the Palette Script output.`));
      }
    });
  });
}

async function runInline(item, workspaceFolder) {
  const context = vm.createContext({
    vscode,
    workspaceFolder,
    output,
    item: { text: item.text, category: item.category },
  });
  const source = `(${item.inline})({ vscode, workspaceFolder, output, item })`;
  const script = new vm.Script(source, {
    filename: `palette-script:${item.category}/${item.text}`,
  });

  output.show(true);
  output.appendLine(`\nInline: ${item.category}: ${item.text}`);
  const result = script.runInContext(context, { timeout: 1000 });
  await result;
  output.appendLine("Inline function completed.");
}

async function executeItem(item, workspaceFolder, configRoot) {
  if (item.inline) {
    await runInline(item, workspaceFolder);
  } else {
    await runItem(item, configRoot);
  }
}

async function runQuickPick() {
  const workspaceFolder = getWorkspaceFolder();
  const config = await loadConfig(workspaceFolder);
  const quickPickSet = await addImplicitItems(
    config.quickPickSet,
    getConfigRoot(workspaceFolder, config),
  );
  const items = quickPickSet.flatMap((group) =>
    group.items.map((item) => ({
      label: item.text,
      description: group.category,
      detail: item.path ? path.join(group.path, item.path) : "Inline JavaScript",
      item: { ...item, category: group.category, categoryPath: group.path },
    })),
  );

  if (items.length === 0) {
    vscode.window.showInformationMessage("The quick-pick set has no scripts.");
    return;
  }

  const selected = await vscode.window.showQuickPick(items, {
    placeHolder: "Choose a configured script",
    matchOnDescription: true,
    matchOnDetail: true,
  });
  if (selected) {
    await executeItem(
      selected.item,
      workspaceFolder,
      getConfigRoot(workspaceFolder, config),
    );
  }
}

async function executeCommand(item) {
  const workspaceFolder = getWorkspaceFolder();
  const config = await loadConfig(workspaceFolder);
  await executeItem(item, workspaceFolder, getConfigRoot(workspaceFolder, config));
}

async function editConfig() {
  const workspaceFolder = getWorkspaceFolder();
  const configPath = path.join(workspaceFolder.uri.fsPath, configFileName);
  let document;
  try {
    document = await vscode.workspace.openTextDocument(vscode.Uri.file(configPath));
  } catch (error) {
    throw new Error(`Cannot open ${configPath}: ${error.message}`);
  }
  await vscode.window.showTextDocument(document);
}

async function writeDiscoveredToConfig() {
  const workspaceFolder = getWorkspaceFolder();
  const { document, raw, config } = await readConfigDocument(workspaceFolder);
  let added = 0;

  for (const setName of ["permanentSet", "quickPickSet"]) {
    const groups = config[setName];
    for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
      const implicitItems = await findImplicitItems(
        groups[groupIndex],
        getConfigRoot(workspaceFolder, config),
      );
      raw[setName][groupIndex].items.push(
        ...implicitItems.map(({ text, path: itemPath }) => ({
          text,
          path: itemPath,
        })),
      );
      added += implicitItems.length;
    }
  }

  if (added === 0) {
    vscode.window.showInformationMessage(
      "No unconfigured executable scripts were found.",
    );
    return;
  }

  await saveConfigDocument(document, raw);

  vscode.window.showInformationMessage(
    `Added ${added} discovered script item(s) to ${configFileName}.`,
  );
}

async function rebuild(context) {
  const workspaceFolder = getWorkspaceFolder();
  const { document, raw } = await readConfigDocument(workspaceFolder);
  if (!raw.srcPath) {
    throw new Error(
      `Set "srcPath" in ${configFileName} to a local Palette Script source checkout.`,
    );
  }
  if (!(await document.save())) {
    throw new Error(`Could not save ${configFileName} before rebuilding.`);
  }

  const sourcePath = path.resolve(workspaceFolder.uri.fsPath, raw.srcPath);
  let sourceManifest;
  try {
    sourceManifest = JSON.parse(
      await fs.readFile(path.join(sourcePath, "package.json"), "utf8"),
    );
  } catch (error) {
    throw new Error(`Cannot read Palette Script source at ${sourcePath}: ${error.message}`);
  }
  if (
    sourceManifest.name !== "palette-script" ||
    !sourceManifest.scripts?.["generate-manifest"] ||
    typeof sourceManifest.version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(sourceManifest.version)
  ) {
    throw new Error(`${sourcePath} is not a Palette Script source checkout.`);
  }

  const configPath = path.join(workspaceFolder.uri.fsPath, configFileName);
  const rebuildDirectory = path.join(context.globalStorageUri.fsPath, "rebuild");
  const vsixPath = path.join(
    rebuildDirectory,
    `palette-script-${sourceManifest.version}.vsix`,
  );
  await fs.mkdir(rebuildDirectory, { recursive: true });
  await fs.rm(vsixPath, { force: true });

  await runProcess(
    "npm",
    ["run", "generate-manifest", "--", "--config", configPath],
    sourcePath,
    "Generate manifest",
  );
  await runProcess(
    "npx",
    ["--yes", "@vscode/vsce", "package", "--out", vsixPath],
    sourcePath,
    "Package VSIX",
  );
  await runProcess(
    "code",
    ["--install-extension", vsixPath, "--force"],
    sourcePath,
    "Install extension",
  );
  await fs.rm(vsixPath, { force: true });

  output.appendLine("\nReloading VS Code to activate the rebuilt extension.");
  await vscode.commands.executeCommand("workbench.action.reloadWindow");
}

async function isPaletteScriptSource(directory) {
  try {
    const manifest = JSON.parse(
      await fs.readFile(path.join(directory, "package.json"), "utf8"),
    );
    return (
      manifest.name === "palette-script" &&
      Boolean(manifest.scripts?.["generate-manifest"])
    );
  } catch (error) {
    if (error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function offerSourceSetup(context) {
  const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
  if (!workspaceFolder) {
    return;
  }

  const configPath = path.join(workspaceFolder.uri.fsPath, configFileName);
  try {
    await fs.access(configPath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return;
    }
    throw error;
  }

  const { document, raw } = await readConfigDocument(workspaceFolder);
  if (raw.srcPath) {
    return;
  }

  const localSourcePath = path.join(
    workspaceFolder.uri.fsPath,
    "extensions",
    "palette-script",
  );
  if (await isPaletteScriptSource(localSourcePath)) {
    raw.srcPath = path.relative(workspaceFolder.uri.fsPath, localSourcePath);
    await saveConfigDocument(document, raw);
    await vscode.window.showInformationMessage(
      `Palette Script source found; set srcPath to ${raw.srcPath}.`,
    );
    return;
  }

  if (context.globalState.get("sourceSetupPrompted")) {
    return;
  }
  await context.globalState.update("sourceSetupPrompted", true);
  const choice = await vscode.window.showInformationMessage(
    "Clone the Palette Script source repo to enable the Rebuild command?",
    "Clone source repo",
    "Not now",
  );
  if (choice !== "Clone source repo") {
    return;
  }

  const sourcePath = path.join(
    context.globalStorageUri.fsPath,
    "palette-script-source",
  );
  await fs.mkdir(path.dirname(sourcePath), { recursive: true });
  if (!(await isPaletteScriptSource(sourcePath))) {
    await runProcess(
      "git",
      ["clone", "https://github.com/schakalsynthetc/palette-script.git", sourcePath],
      path.dirname(sourcePath),
      "Clone source repo",
    );
  }
  raw.srcPath = sourcePath;
  await saveConfigDocument(document, raw);
  await vscode.window.showInformationMessage(
    "Palette Script source is ready; the Rebuild command is configured.",
  );
}

function activate(context) {
  output = vscode.window.createOutputChannel("Palette Script");
  context.subscriptions.push(output);

  context.subscriptions.push(
    vscode.commands.registerCommand("paletteScript.runQuickPick", () =>
      runQuickPick().catch(showError),
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("paletteScript.editConfig", () =>
      editConfig().catch(showError),
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("paletteScript.rebuild", () =>
      rebuild(context).catch(showError),
    ),
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("paletteScript.writeDiscoveredToConfig", () =>
      writeDiscoveredToConfig().catch(showError),
    ),
  );

  for (const item of permanentCommands) {
    context.subscriptions.push(
      vscode.commands.registerCommand(item.command, () =>
        executeCommand(item).catch(showError),
      ),
    );
  }

  offerSourceSetup(context).catch(showError);
}

function showError(error) {
  vscode.window.showErrorMessage(
    `Palette Script: ${error instanceof Error ? error.message : String(error)}`,
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
