const fs = require("fs");
const path = require("path");
const { validateConfig } = require("../config");
const { addImplicitItems } = require("../script-discovery");

const extensionDirectory = path.resolve(__dirname, "..");
const defaultWorkspaceDirectory = path.resolve(extensionDirectory, "../..");
const defaultConfigPath = path.join(
  defaultWorkspaceDirectory,
  ".vscode/palette-script.json",
);
const manifestPath = path.join(extensionDirectory, "package.json");
const generatedCommandsPath = path.join(
  extensionDirectory,
  "permanent-commands.json",
);

function getConfigPath() {
  const args = process.argv.slice(2);
  const configIndex = args.indexOf("--config");
  if (configIndex === -1) {
    return defaultConfigPath;
  }
  if (!args[configIndex + 1] || args[configIndex + 1].startsWith("--")) {
    throw new Error('"--config" requires a path.');
  }
  return path.resolve(args[configIndex + 1]);
}

const configPath = getConfigPath();
const workspaceDirectory = path.resolve(path.dirname(configPath), "..");

function readConfig() {
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    throw new Error(`Cannot read valid JSON from ${configPath}: ${error.message}`);
  }

  try {
    return validateConfig(raw);
  } catch (error) {
    throw new Error(`Invalid configuration in ${configPath}: ${error.message}`);
  }
}

async function generate() {
  const config = readConfig();
  const permanentSet = await addImplicitItems(
    config.permanentSet,
    path.resolve(workspaceDirectory, config.path),
  );
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const commands = [
    {
      command: "paletteScript.runQuickPick",
      title: "Run quick-pick script",
      category: "Palette Script",
    },
    {
      command: "paletteScript.writeDiscoveredToConfig",
      title: "Write discovered to config",
      category: "Palette Script",
    },
    {
      command: "paletteScript.editConfig",
      title: "Edit config",
      category: "Palette Script",
    },
    {
      command: "paletteScript.rebuild",
      title: "Rebuild",
      category: "Palette Script",
    },
  ];
  const handlers = [];

  permanentSet.forEach((group, groupIndex) => {
    group.items.forEach((item, itemIndex) => {
      const command = `paletteScript.permanent.c${groupIndex}.i${itemIndex}`;
      commands.push({
        command,
        title: item.text,
        category: group.category,
      });
      handlers.push({
        ...item,
        command,
        category: group.category,
        categoryPath: group.path,
      });
    });
  });

  manifest.contributes = manifest.contributes || {};
  manifest.contributes.commands = commands;
  manifest.activationEvents = [
    ...commands.map(({ command }) => `onCommand:${command}`),
    "onStartupFinished",
  ];
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(
    generatedCommandsPath,
    `${JSON.stringify(handlers, null, 2)}\n`,
  );
  console.log(
    `Generated ${handlers.length} permanent command(s) from ${configPath}.`,
  );
}

generate().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
