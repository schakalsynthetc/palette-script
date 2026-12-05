const fs = require("fs");
const path = require("path");
const { validateConfig } = require("../config");

const extensionDirectory = path.resolve(__dirname, "..");
const workspaceDirectory = path.resolve(extensionDirectory, "../..");
const configPath = path.join(workspaceDirectory, ".vscode/palette-script.json");
const manifestPath = path.join(extensionDirectory, "package.json");
const generatedCommandsPath = path.join(
  extensionDirectory,
  "permanent-commands.json",
);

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

function generate() {
  const config = readConfig();
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const commands = [
    {
      command: "paletteScript.runQuickPick",
      title: "Run quick-pick script",
      category: "Palette Script",
    },
  ];
  const handlers = [];

  config.permanentSet.forEach((group, groupIndex) => {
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
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(
    generatedCommandsPath,
    `${JSON.stringify(handlers, null, 2)}\n`,
  );
  console.log(
    `Generated ${handlers.length} permanent command(s) from ${configPath}.`,
  );
}

try {
  generate();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
