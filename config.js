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
    if (typeof group.path !== "string" || !group.path.trim()) {
      throw new Error(`"${setName}[${groupIndex}].path" must be a non-empty string.`);
    }
    if (!Array.isArray(group.items)) {
      throw new Error(`"${setName}[${groupIndex}].items" must be an array.`);
    }

    return {
      category: group.category,
      path: group.path,
      items: group.items.map((item, itemIndex) => {
        const itemName = `"${setName}[${groupIndex}].items[${itemIndex}]"`;
        if (!item || typeof item !== "object" || Array.isArray(item)) {
          throw new Error(`${itemName} must be an object.`);
        }
        if (typeof item.text !== "string" || !item.text.trim()) {
          throw new Error(`${itemName}.text must be a non-empty string.`);
        }
        if (typeof item.path !== "string" || !item.path.trim()) {
          throw new Error(`${itemName}.path must be a non-empty string.`);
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

        return {
          text: item.text,
          path: item.path,
          ...(item.interpreter ? { interpreter: item.interpreter } : {}),
          args: item.args || [],
        };
      }),
    };
  });
}

function validateConfig(config) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("The palette-script configuration must be a JSON object.");
  }

  return {
    permanentSet: validateSet(config.permanentSet, "permanentSet"),
    quickPickSet: validateSet(config.quickPickSet, "quickPickSet"),
  };
}

module.exports = { validateConfig };
