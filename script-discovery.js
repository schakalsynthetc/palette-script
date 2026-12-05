const fs = require("fs/promises");
const path = require("path");

async function findExecutablePaths(categoryRoot) {
  const root = path.resolve(categoryRoot);
  const executablePaths = [];

  async function visit(directory) {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      throw new Error(`Cannot scan category root ${root}: ${error.message}`);
    }

    entries.sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    );

    for (const entry of entries) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolutePath);
      } else if (entry.isFile()) {
        const stats = await fs.stat(absolutePath);
        if (stats.mode & 0o111) {
          executablePaths.push(
            path.relative(root, absolutePath).split(path.sep).join("/"),
          );
        }
      }
    }
  }

  await visit(root);
  return executablePaths;
}

async function findImplicitItems(group, workspaceRoot) {
  if (!group.path) {
    return [];
  }

  const categoryRoot = path.resolve(workspaceRoot, group.path);
  const associatedPaths = new Set(
    group.items
      .filter((item) => item.path)
      .map((item) => path.resolve(categoryRoot, item.path)),
  );
  const executablePaths = await findExecutablePaths(categoryRoot);

  return executablePaths
    .filter(
      (relativePath) =>
        !associatedPaths.has(path.resolve(categoryRoot, relativePath)),
    )
    .map((relativePath) => ({
      text: relativePath,
      path: relativePath,
      args: [],
    }));
}

async function addImplicitItems(groups, workspaceRoot) {
  const result = [];

  for (const group of groups) {
    const implicitItems = await findImplicitItems(group, workspaceRoot);
    result.push({
      ...group,
      items: [...group.items, ...implicitItems],
    });
  }

  return result;
}

module.exports = { addImplicitItems, findExecutablePaths, findImplicitItems };
