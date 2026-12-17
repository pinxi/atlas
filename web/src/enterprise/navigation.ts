import {
  read,
  orderStages,
  applications,
  catalog,
  platforms,
  preferred,
  type Platform,
} from "./explorer-model";
import { workspace } from "./start";
import { tabs } from "./orders-model";

export type Context = ReturnType<typeof read>;
export const platformIDs = Object.keys(platforms) as Platform[];
export const activity = (ctx: Context, id = ctx.appId) =>
  workspace.activities[id + "/" + ctx.apps[id].snapshot];
export const stagePin = (s: string) =>
  Object.keys(orderStages).find((k) => orderStages[k] === s) || "p3";
export const upper = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);
export function orderUrl(
  section: string,
  tab: string,
  stage: string,
  bp: string,
  selected = "",
  mode = "",
  component = "api",
) {
  const pin = stagePin(stage);
  const parts = applications(pin).orders.parts;
  const part =
    parts.find((c) => c.key === selected) ||
    parts.find((c) => c.key === component) ||
    parts[1];
  const root = "#ecommerce/" + pin + "/orders/" + part.key + "/";
  if (section === "application") {
    if (tab === "workflow")
      return (
        root +
        "application/workflows/place-order/" +
        ([
          "submit",
          "validate",
          "persist",
          "reject",
          "confirm",
          "display-rejection",
        ].includes(selected)
          ? selected
          : "")
      );
    if (tab === "flows")
      return (
        root + "application/information/" + (selected ? "info:" + selected : "")
      );
    if (tab === "history" || tab === "dependencies")
      return root + "application/" + tab;
    return (
      root +
      "application/architecture/" +
      (parts.some((c) => c.key === selected) ? "component:" + selected : "")
    );
  }
  if (section === "blueprint")
    return root + "blueprint/" + tab + "/" + bp + "/" + selected;
  return root + "contract/" + tab + "/" + selected + "/" + mode;
}
// Keep the walkthrough links from the earlier catalog reachable.
export function resolveRoute(hash: string) {
  const ctx = read(hash);
  if (!ctx.detail) return ctx;
  const [s, t, stage, tech, key, mode] = ctx.detail.split("/");
  if (ctx.id === "banking")
    return read(ctx.route(0, ctx.appId, ctx.part.key, t, s, stage));
  return read(orderUrl(s, t, stage, tech, key, mode, ctx.part.key));
}
export function objectUrl(
  platform: Platform,
  pin: string,
  id: string,
  view = "overview",
) {
  return "#" + [platform, pin, "information", id, view].join("/");
}
export function perspectives(c: Context): Record<string, string> {
  if (c.objectId)
    return { overview: "Overview", flow: "Flow", lineage: "Lineage" };
  if (!c.index)
    return {
      architecture: "Architecture",
      ...(c.id === "banking"
        ? {
            flow: "Information flow",
            network: "Connectivity",
            resources: "Shared resources",

          }
        : { information: "Information" }),
      roadmap: "Roadmap",
      capabilities: "Capabilities",
      inventory: "Inventory",
    };
  if (c.index === 1)
    return {
      architecture: "Architecture",
      ...(activity(c).workflows.length ? { workflows: "Workflows" } : {}),
      information: "Information",
      contracts: "Contracts",
      dependencies: "Dependencies",
      capabilities: "Capabilities",
      inventory: "Inventory",
    };
  const details = c.index === 2 ? tabs.contract : tabs.blueprint;
  return {
    overview: "Overview",
    ...(c.index === 3 ? { approvals: "Approvals" } : {}),
    ...(c.index === 3 || c.appId === "orders"
      ? Object.fromEntries(details.map((t) => [t.toLowerCase(), t]))
      : {}),
  };
}
export const platformPath = (id: Platform, pin: string) =>
  "#" +
  [
    id,
    pin,
    platforms[id].apps[0],
    preferred[platforms[id].apps[0]],
    "platform",
  ].join("/");
export function blueprintId(c: Context) {
  const candidate = c.selection.split("/")[0];
  return c.index === 3 && Object.hasOwn(catalog, candidate)
    ? candidate
    : c.part.bp;
}
export function entityLink(c: Context, token: string, view = "architecture") {
  const [type, k] = token.split(":");
  const { route, apps, appId, part, pin } = c;
  const a = type === "app" && apps[k] ? k : appId;
  const key =
    type === "component" && apps[a].parts.some((p) => p.key === k)
      ? k
      : a === appId
        ? part.key
        : preferred[a];
  return route(
    c.index ? 1 : 0,
    a,
    key,
    pin,
    view,
    encodeURIComponent(token).replaceAll("%3A", ":"),
  );
}
