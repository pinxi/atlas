export type D = Record<string, any>;
export const pairs = (v: D = {}): [string, any][] => Object.entries(v);
export const fmt = (x: any): string =>
  x === undefined ? "—" : typeof x === "object" ? JSON.stringify(x) : String(x);
export async function api(path: string, body?: D) {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const json = await response.json();
  if (!response.ok) throw Error(json.error || response.statusText);
  return json;
}
export function changes(a: D, b: D) {
  const rows: { key: string; before: string; after: string; status: string }[] =
    [];
  function walk(x: any, y: any, key: string) {
    if ([x, y].every((o) => !o || typeof o === "object") && (x || y)) {
      const keys = new Set([...Object.keys(x || {}), ...Object.keys(y || {})]);
      if (keys.size) {
        for (const k of keys) walk(x?.[k], y?.[k], key ? key + "." + k : k);
        return;
      }
    }
    rows.push({
      key,
      before: fmt(x),
      after: fmt(y),
      status:
        fmt(x) === fmt(y)
          ? "Unchanged"
          : x === undefined
            ? "Added"
            : y === undefined
              ? "Removed"
              : "Changed",
    });
  }
  walk(a, b, "");
  return rows.sort(
    (a, b) =>
      Number(a.status === "Unchanged") - Number(b.status === "Unchanged"),
  );
}
