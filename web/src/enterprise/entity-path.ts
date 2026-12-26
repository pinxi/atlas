import { items, decisionData, type Item } from "./start";

export const kinds: Record<string, string> = {
  Platforms: "Platform",
  Applications: "Application",
  Policies: "Policy",
  Information: "Information",
  Contracts: "Contract",
  Blueprints: "Blueprint",
  Capabilities: "Capability",
  Products: "Product",
  Components: "Component",
  Bindings: "Binding",
};
export const section = (kind: string) =>
  Object.keys(kinds).find((t) => kinds[t] === kind) || kind;
export const directory = (title: string) =>
  "#entities/" + encodeURIComponent(title);
export const nameOf = (key: string) => items[key]?.name || key;
export const children = (key: string) =>
  Object.keys(items[key]?.specification.components || {}).map(
    (id) => key + "#" + id,
  );
export function entityPath(key: string, view = ""): string {
  const item = items[key];
  if (!item) return "#data/records?key=" + encodeURIComponent(key);
  const { kind, id, version } = item;
  if (kind === "Component")
    return (
      entityPath(key.split("#")[0], "architecture") +
      "?select=" +
      encodeURIComponent(key)
    );
  if (kind === "Binding")
    return (
      "#data/graph?select=" +
      encodeURIComponent(key) +
      "&key=" +
      encodeURIComponent(key)
    );
  const root = directory(section(kind)) + "/" + id + "/";
  if (kind === "Contract")
    return root + version + "/" + (view || "Architecture");
  if (kind === "Policy") return root + version + "/" + (view || "overview");
  if (kind === "Blueprint")
    return root + version + "/" + (view || "architecture");
  if (kind === "Platform") return root + "current/" + (view || "architecture");
  if (kind === "Application")
    return (
      root +
      "current/" +
      (Object.keys(item.specification.components || {})[0] || "all") +
      "/" +
      (view || "architecture")
    );
  return root + (view || "overview");
}

const aliases: Record<string, string> = {
  "Technical capabilities": "Capabilities",
  "Business capabilities": "Capabilities",
  Functions: "Capabilities",
  Workflows: "Capabilities",
  "Information objects": "Information",
  "Shared resources": "Products",
  Services: "Capabilities",
  Cores: "Products",
};
export function canonical(hash: string) {
  const [path, query] = hash.split("?");
  const p = new URLSearchParams(query);
  const parts = path.replace(/\/$/, "").split("/");
  const [root, dir, id, version, part, tab] = parts;
  const suffix = query ? "?" + query : "";
  if (!hash || hash === "#") return directory("Platforms");
  if (path === "#roadmap") {
    const key = p.get("subject") || "";
    p.delete("subject");
    return items[key]
      ? entityPath(key, "roadmap") + "?" + p
      : directory("Platforms");
  }
  if (root === "#data" && dir === "current") {
    const key = p.get("key");
    if (key && items[key] && id === "records") return entityPath(key);
    if (key) p.set("select", key);
    if (p.has("bucket")) {
      p.set("capability", p.get("bucket")!);
      p.delete("bucket");
    }
    if (p.has("kind")) {
      p.set("kinds", p.get("kind")!);
      p.delete("kind");
    }
    return "#data/" + (id || "records") + "?" + p;
  }
  if (root === "#records") {
    if (!dir) return "#data/records";
    const kind =
      dir === "ArchitectureContract"
        ? "Contract"
        : dir === "InformationObject"
          ? "Information"
          : dir;
    if (!id) return directory(section(kind));
    if (["Contract", "Blueprint", "Policy"].includes(kind))
      return [directory(section(kind)), ...parts.slice(2)].join("/") + suffix;
    return entityPath(kind + "/" + id);
  }
  if (root === "#entities") {
    const title = decodeURIComponent(dir || "");
    if (aliases[title]) return directory(aliases[title]);
    if (dir === "Contracts" && id === "decisions")
      return ["#entities/Contracts", ...parts.slice(3)].join("/") + suffix;
    if (
      dir === "Blueprints" &&
      id &&
      parts.length > 5 &&
      parts[4] !== "overview" &&
      ["catalog", "banking", "ecommerce", "risk", "erp"].includes(part)
    )
      return (
        directory(dir) +
        "/" +
        id +
        "/" +
        version +
        "/" +
        (part === "catalog" ? tab : parts[8] || "architecture")
      );
    if (id && (dir === "Applications" || dir === "Platforms")) {
      const key = kinds[dir] + "/" + id;
      const view =
        dir === "Applications" ? tab : part === "focus" ? parts[7] : part;
      if (
        items[key] &&
        (version !== "current" ||
          !view ||
          view === "contracts" ||
          view === "workflows")
      )
        return (
          entityPath(
            key,
            view === "contracts"
              ? "roadmap"
              : view === "workflows"
                ? "capabilities"
                : view,
          ) + suffix
        );
    }
    return parts.join("/") + suffix;
  }
  if (items["Platform/" + root.slice(1)]) {
    if (part === "blueprint") {
      const bp = decisionData.records.find(
        (r) =>
          r.kind === "Blueprint" &&
          (r.metadata?.key === parts[6] || r.id === parts[6]),
      );
      return bp ? entityPath(bp.key, tab) : directory("Blueprints");
    }
    return (
      entityPath(
        part === "platform" ? "Platform/" + root.slice(1) : "Application/" + id,
        part === "contract" ? "roadmap" : tab,
      ) + suffix
    );
  }
  return hash;
}
export function classifications(item: Item) {
  const refs =
    item.kind === "Capability"
      ? [item.key]
      : decisionData.edges
          .filter(
            (e) =>
              e.from === item.key &&
              e.type === "PROVIDES" &&
              e.to.startsWith("Capability/"),
          )
          .map((e) => e.to);
  return [...new Set(refs)].map((ref) => ({
    ref,
    name: nameOf(ref),
    stream:
      items[ref]?.metadata?.domain === "business"
        ? "Business"
        : items[ref]?.metadata?.stream || "",
    bucket: items[ref]?.metadata?.bucket || "",
  }));
}
