// Words from strings.json with their {name} places filled. A function
// replacement, so `$&` and the like in a value stay text (a tmux message can
// hold them).

export function fill(text, values) {
  return String(text).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m));
}
