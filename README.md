# Palette Script

Palette Script runs scripts listed in the workspace configuration file `.vscode/palette-script.json`. It has two sets:

- **Permanent set** items become individual Command Palette entries such as `Scripts: Run permanent example`. They are generated into the extension manifest at packaging time. After changing this set, regenerate and package the extension, then install the updated VSIX and reload VS Code.
- **Quick-pick set** items are loaded from the workspace JSON each time **Palette Script: Run quick-pick script** is invoked. Changes take effect immediately without rebuilding or reinstalling the extension.

## Configuration

Each set is a list of category objects. A category's `path` is relative to the workspace root (or can be absolute); each item's `path` is relative to that category directory (or can be absolute).

```json
{
  "permanentSet": [
    {
      "category": "Scripts",
      "path": "scripts",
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
      "path": "scripts",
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

## Regenerate and install permanent commands

From `extensions/palette-script/`:

```sh
npm run generate-manifest
npx --yes @vscode/vsce package
code --install-extension palette-script-0.1.0.vsix
```

Reload VS Code after installing the updated VSIX. During development, run the generator after editing the permanent set and then restart the Extension Development Host.

## Try it locally

Press `F5` and select **Run Palette Script Extension** to launch an Extension Development Host. The sample config contributes one permanent entry and one quick-pick entry.
