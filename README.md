# Palette Script

Palette Script runs scripts listed in the workspace configuration file `.vscode/palette-script.json`. It has two sets:

- **Permanent set** items become individual Command Palette entries such as `Scripts: Run permanent example`. They are generated into the extension manifest at packaging time. After changing this set, regenerate and package the extension, then install the updated VSIX and reload VS Code.
- **Quick-pick set** items are loaded from the workspace JSON each time **Palette Script: Run quick-pick script** is invoked. Changes take effect immediately without rebuilding or reinstalling the extension.

## Configuration commands

- **Palette Script: Write discovered to config** appends an explicit `{ "text": "<relative path>", "path": "<relative path>" }` item for each unassociated executable in categories from both sets. It saves the config and can be run repeatedly without adding duplicates. Permanent command contributions still need to be regenerated and repackaged afterward.
- **Palette Script: Edit config** opens `.vscode/palette-script.json` in the current workspace.
- **Palette Script: Rebuild** regenerates the source manifest from the active workspace config, packages and installs a VSIX, then reloads VS Code. Set the top-level `srcPath` to a local Palette Script source checkout, absolute or relative to the workspace root. The source checkout needs Node.js/npm, `npx`, and the VS Code `code` CLI available on `PATH`.

On first activation in a workspace with a config file, Palette Script looks for `extensions/palette-script` and fills `srcPath` if it finds the source there. Otherwise, it offers to clone `https://github.com/schakalsynthetc/palette-script` into VS Code extension storage and set `srcPath`.

## Configuration

Each set is a list of category objects. The top-level `path` is the base directory for relative category `path` values; it defaults to `.vscode/palette-script` and can be relative to the workspace root or absolute. Absolute category paths are used as-is. Each item's `path` is relative to its category directory (or can be absolute). A category containing only inline items does not need a `path`.

Categories with a `path` also discover executable files recursively. Any executable file not already referenced by an item's `path` is added implicitly with its path relative to the category root as both its palette text and script path. Discovery checks the Unix executable permission bits and does not follow symlinks. The quick-pick set is scanned whenever its picker opens; the permanent set is scanned when generating the extension manifest.

```json
{
  "path": ".vscode/palette-script",
  "srcPath": "extensions/palette-script",
  "permanentSet": [
    {
      "category": "Scripts",
      "path": "examples",
      "items": [
        {
          "text": "Run example",
          "path": "example.sh",
          "interpreter": "sh",
          "args": []
        }
      ]
    }
  ],
  "quickPickSet": [
    {
      "category": "Scripts",
      "path": "examples",
      "items": [
        {
          "text": "Run another example",
          "path": "other.sh",
          "interpreter": "sh"
        }
      ]
    }
  ]
}
```

`interpreter` and `args` are optional. An explicit interpreter runs with the script path followed by each string in `args`; `.sh`, `.py`, and `.js` files default to `sh`, `python3`, and `node`, respectively. Other files are launched directly and must be executable. Processes run without a shell; stdout and stderr appear in the **Palette Script** output channel.

## Inline items (initial implementation)

An item can use `inline` instead of `path`. Its value is a JavaScript function expression, invoked with `{ vscode, workspaceFolder, output, item }`. For example:

```json
{
  "text": "Show a message",
  "inline": "async ({ vscode, output }) => { output.appendLine('Inline ran.'); vscode.window.showInformationMessage('Inline ran.'); }"
}
```

The function runs in a Node VM context with a one-second limit on synchronous execution. `require` and `process` are not provided. This is a convenience scope, not a security sandbox; only use inline functions from trusted workspace configuration. This initial inline API and its scope may be refined later.

## Regenerate and install permanent commands

From `extensions/palette-script/`:

```sh
npm run generate-manifest
npx --yes @vscode/vsce package
code --install-extension palette-script-0.5.0.vsix
```

Reload VS Code after installing the updated VSIX. During development, run the generator after editing the permanent set or adding executable scripts, then restart the Extension Development Host.

## Try it locally

Press `F5` and select **Run Palette Script Extension** to launch an Extension Development Host. The sample config includes subprocess and inline examples in both sets; the executable `examples/etc/bark.sh` demonstrates implicit discovery.
