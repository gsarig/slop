// Which files explanations skip, and why. A call for these costs
// money and adds nothing (a lockfile, generated or minified code, prose, a
// binary). Pure.

const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'composer.lock',
  'Gemfile.lock',
  'poetry.lock',
  'Cargo.lock',
]);
const GENERATED_DIR_SEGMENTS = new Set(['dist', 'build', 'vendor', 'coverage']);

const base = (p) => p.slice(p.lastIndexOf('/') + 1);

export const isLockfile = (p) => LOCKFILE_NAMES.has(base(p));
export const isGenerated = (p) => p.split('/').some((seg) => GENERATED_DIR_SEGMENTS.has(seg)) || /\.generated\./.test(base(p));
export const isMinified = (p) => /\.min\.(js|css)$/.test(base(p));
export const isDocs = (p) => /\.(md|mdx|markdown|rst)$/i.test(base(p));

// The reason to skip a diff2html file, or null to explain it. Both names
// are checked: a deletion's newName is "/dev/null".
export function classify(file) {
  if (file && file.isBinary) return 'binary';
  const names = [file.oldName, file.newName].filter((n) => n && n !== '/dev/null');
  if (names.some(isLockfile)) return 'lockfile';
  if (names.some(isGenerated)) return 'generated';
  if (names.some(isMinified)) return 'minified';
  if (names.some(isDocs)) return 'docs';
  return null;
}
