const vscode = require("vscode");
const { spawn } = require("child_process");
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

async function loadConfig(workspaceFolder) {
  const { config } = await readConfigDocument(workspaceFolder);
  return config;
}

function resolveItem(item, workspaceFolder) {
  const categoryDirectory = path.resolve(
    workspaceFolder.uri.fsPath,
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

function runItem(item, workspaceFolder) {
  const { command, args, cwd, scriptPath, interpreter } = resolveItem(
    item,
    workspaceFolder,
  );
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

async function executeItem(item, workspaceFolder) {
  if (item.inline) {
    await runInline(item, workspaceFolder);
  } else {
    await runItem(item, workspaceFolder);
  }
}

async function runQuickPick() {
  const workspaceFolder = getWorkspaceFolder();
  const config = await loadConfig(workspaceFolder);
  const quickPickSet = await addImplicitItems(
    config.quickPickSet,
    workspaceFolder.uri.fsPath,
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
    await executeItem(selected.item, workspaceFolder);
  }
}

async function executeCommand(item) {
  await executeItem(item, getWorkspaceFolder());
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
        workspaceFolder.uri.fsPath,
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

  const currentText = document.getText();
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(document.positionAt(0), document.positionAt(currentText.length)),
    `${JSON.stringify(raw, null, 2)}\n`,
  );
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error("VS Code could not update the palette-script configuration.");
  }
  if (!(await document.save())) {
    throw new Error("The palette-script configuration could not be saved.");
  }

  vscode.window.showInformationMessage(
    `Added ${added} discovered script item(s) to ${configFileName}.`,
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
}

function showError(error) {
  vscode.window.showErrorMessage(
    `Palette Script: ${error instanceof Error ? error.message : String(error)}`,
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
