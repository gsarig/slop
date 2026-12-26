// Paths for the file viewer, pure: the request's text into a path, a link in
// the shown file into what it names, a Linux path into a file: link, and the
// one percent-decoding a link's or a picture's target gets.
//
// A target is decoded once, here, and nowhere else on the page: Markdown
// writes `Pasted%20image%201.png` and `<name with spaces.png>` for the same
// kind of file, so every target goes through decodeTarget before it is
// resolved, and a sequence that does not decode (`100% done.md`) stays as
// written. The host decodes a file: link's path once more, which is why
// fileUrl encodes each segment.

// A scheme of two or more letters, so a drive letter (`C:/x`) is not one.
const SCHEME = /^[a-z][a-z0-9+.-]+:/i;

// POSIX normalising of an absolute path: `.` dropped, `..` never above `/`.
export function normalise(path) {
  const out = [];
  for (const seg of String(path).split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return '/' + out.join('/');
}

export function folderOf(path) {
  const i = String(path).lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

export function nameOf(path) {
  const s = String(path);
  return s.slice(s.lastIndexOf('/') + 1);
}

// A path joined to a folder: absolute as it is, relative against the folder.
function join(folder, path) {
  return normalise(path.startsWith('/') ? path : `${folder}/${path}`);
}

// The request's text (its first line) into an absolute path, or null when
// it is empty, or relative with no folder to resolve it against.
export function requestPath(text, folder) {
  const line = String(text || '').split('\n')[0].replace(/\r$/, '');
  if (!line) return null;
  if (line.startsWith('/')) return normalise(line);
  if (!folder || !String(folder).startsWith('/')) return null;
  return join(folder, line);
}

// Every run of %XX decoded as UTF-8 where it can be; a run that does not
// decode, and a % with no two hex digits after it, stay as written.
function decodeOnce(s) {
  return s.replace(/(?:%[0-9A-Fa-f]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

// A link's or a picture's target as written into { target, fragment }: the
// fragment is split off at the first # before decoding, so a %23 inside a
// name stays part of the name. An address with a scheme is left untouched,
// fragment and all.
export function decodeTarget(raw) {
  const s = String(raw == null ? '' : raw);
  if (SCHEME.test(s)) return { target: s, fragment: null };
  const i = s.indexOf('#');
  if (i < 0) return { target: decodeOnce(s), fragment: null };
  return { target: decodeOnce(s.slice(0, i)), fragment: decodeOnce(s.slice(i + 1)) };
}

// A Linux path as a file: link, each segment percent-encoded.
export function fileUrl(path) {
  return 'file://' + String(path).split('/').map(encodeURIComponent).join('/');
}

// What a link in the shown file names:
//   { kind: 'file', url }      a path, relative to the shown file or absolute
//   { kind: 'other', url }     an address with a scheme, as written
//   { kind: 'heading', fragment }  a bare #fragment, decoded
//   { kind: 'none' }           nothing to follow, or a path that would name
//                              another machine (`//host`, a backslash)
export function resolveLink(href, filePath) {
  const raw = String(href == null ? '' : href).trim();
  if (!raw) return { kind: 'none' };
  if (SCHEME.test(raw)) return { kind: 'other', url: raw };
  const { target, fragment } = decodeTarget(raw);
  if (!target) return fragment ? { kind: 'heading', fragment } : { kind: 'none' };
  if (target.startsWith('//') || target.includes('\\')) return { kind: 'none' };
  return { kind: 'file', url: fileUrl(join(folderOf(filePath), target)) };
}
