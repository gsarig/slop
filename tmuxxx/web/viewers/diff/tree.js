// The file list's folders: file paths in, nested folders out. Pure; page.js
// moves diff2html's own rows into the result.
//
// Returns { dirs, files }: dirs [{ name, path, dirs, files }] in the order
// their first file appears, files [{ index, name }] with each path's index
// and base name. A folder holding only one subfolder and no files is merged
// into it ("apps/web/src"), as GitHub does, so a deep path costs one level
// of indentation, not one per folder. path is the folder's full path, the
// key page.js keeps a closed folder by.
export function buildTree(paths) {
  const root = { dirs: new Map(), files: [] };
  paths.forEach((p, index) => {
    const parts = String(p).split('/');
    let node = root;
    for (const name of parts.slice(0, -1)) {
      if (!node.dirs.has(name)) node.dirs.set(name, { dirs: new Map(), files: [] });
      node = node.dirs.get(name);
    }
    node.files.push({ index, name: parts[parts.length - 1] });
  });
  return plain(root, '');
}

function plain(node, prefix) {
  const dirs = [];
  for (const [first, start] of node.dirs) {
    let name = first;
    let dir = start;
    while (dir.files.length === 0 && dir.dirs.size === 1) {
      const [[sub, next]] = dir.dirs;
      name += `/${sub}`;
      dir = next;
    }
    const path = prefix ? `${prefix}/${name}` : name;
    dirs.push({ name, path, ...plain(dir, path) });
  }
  return { dirs, files: node.files };
}
