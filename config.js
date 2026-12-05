const vm = require("vm");

function validateSet(groups, setName) {
  if (!Array.isArray(groups)) {
    throw new Error(`"${setName}" must be an array.`);
  }

  return groups.map((group, groupIndex) => {
    if (!group || typeof group !== "object" || Array.isArray(group)) {
      throw new Error(`"${setName}[${groupIndex}]" must be an object.`);
    }
    if (typeof group.category !== "string" || !group.category.trim()) {
      throw new Error(`"${setName}[${groupIndex}].category" must be a non-empty string.`);
    }
    if (
      group.path !== undefined &&
      (typeof group.path !== "string" || !group.path.trim())
    ) {
      throw new Error(
        `"${setName}[${groupIndex}].path" must be a non-empty string when specified.`,
      );
    }
    if (!Array.isArray(group.items)) {
      throw new Error(`"${setName}[${groupIndex}].items" must be an array.`);
    }

    const items = group.items.map((item, itemIndex) => {
      const itemName = `"${setName}[${groupIndex}].items[${itemIndex}]"`;
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`${itemName} must be an object.`);
      }
      if (typeof item.text !== "string" || !item.text.trim()) {
        throw new Error(`${itemName}.text must be a non-empty string.`);
      }

      const hasPath = typeof item.path === "string" && item.path.trim();
      const hasInline = typeof item.inline === "string" && item.inline.trim();
      if (Boolean(hasPath) === Boolean(hasInline)) {
        throw new Error(`${itemName} must specify exactly one of "path" or "inline".`);
      }
      if (item.path !== undefined && !hasPath) {
        throw new Error(`${itemName}.path must be a non-empty string.`);
      }
      if (item.inline !== undefined && !hasInline) {
        throw new Error(`${itemName}.inline must be a non-empty JavaScript function expression.`);
      }
      if (hasInline) {
        try {
          new vm.Script(`(${item.inline})`);
        } catch (error) {
          throw new Error(`${itemName}.inline is not valid JavaScript: ${error.message}`);
        }
      }
      if (
        item.interpreter !== undefined &&
        (typeof item.interpreter !== "string" || !item.interpreter.trim())
      ) {
        throw new Error(`${itemName}.interpreter must be a non-empty string.`);
      }
      if (
        item.args !== undefined &&
        (!Array.isArray(item.args) ||
          !item.args.every((argument) => typeof argument === "string"))
      ) {
        throw new Error(`${itemName}.args must be an array of strings.`);
      }
      if (hasInline && (item.interpreter !== undefined || item.args !== undefined)) {
        throw new Error(`${itemName} cannot use "interpreter" or "args" with "inline".`);
      }

      return {
        text: item.text,
        ...(hasPath ? { path: item.path } : { inline: item.inline }),
        ...(item.interpreter ? { interpreter: item.interpreter } : {}),
        ...(hasPath ? { args: item.args || [] } : {}),
      };
    });

    if (items.some((item) => item.path) && !group.path) {
      throw new Error(
        `"${setName}[${groupIndex}].path" is required when the category contains script paths.`,
      );
    }

    return {
      category: group.category,
      ...(group.path ? { path: group.path } : {}),
      items,
    };
  });
}

function validateConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("The palette-script configuration must be a JSON object.");
  }
  if (
    config.path !== undefined &&
    (typeof config.path !== "string" || !config.path.trim())
  ) {
    throw new Error('"path" must be a non-empty path when specified.');
  }
  if (
    config.srcPath !== undefined &&
    (typeof config.srcPath !== "string" || !config.srcPath.trim())
  ) {
    throw new Error('"srcPath" must be a non-empty path when specified.');
  }

  return {
    path: config.path || ".vscode/palette-script",
    ...(config.srcPath ? { srcPath: config.srcPath } : {}),
    permanentSet: validateSet(config.permanentSet, "permanentSet"),
    quickPickSet: validateSet(config.quickPickSet, "quickPickSet"),
  };
}

module.exports = { validateConfig };
