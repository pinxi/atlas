import { workspace } from "./start";
import { applications, type Platform } from "./workspace";
export { applications, type Platform };
export const { platforms, orderStages, catalog, services, preferred } =
  workspace;
export const levels = ["platform", "application", "contract", "blueprint"];
export const titles = [
  "Platform",
  "Application",
  "Contract",
  "Blueprint",
];
export function read(hash: string) {
  const [main, detail] = hash.slice(1).split("!");
  const [platform, p, application, component, l, v, ...rest] = main.split("/");
  const objectId = application === "information" ? component : undefined;
  const svc =
    rest.length > 1 ? rest[1].replace(/^(svc|product|core)-/, "") : rest[0];
  const selection = rest
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return "";
      }
    })
    .join("/");
  const id: Platform = platform === "banking" ? "banking" : "ecommerce";
  const platformData = platforms[id];
  const pin = Object.hasOwn(platformData.states, p) ? p : "p3";
  const apps = applications(pin);
  const appId = platformData.apps.includes(application)
    ? application
    : platformData.apps[0];
  const app = apps[appId];
  const index = Math.max(0, levels.indexOf(l));
  const part =
    app.parts.find((c) => c.key === component) ||
    app.parts.find((c) => c.key === preferred[appId])!;
  const bp =
    catalog[index === 3 && Object.hasOwn(catalog, rest[0]) ? rest[0] : part.bp];
  const serviceId = bp.services.includes(svc) ? svc : bp.services[0];
  const names = [platformData.title, app.name, app.snapshot, bp.name];
  const route = (
    i = index,
    a = appId,
    c = part.key,
    stage = pin,
    view = "",
    service = "",
    platform: Platform = id,
  ) =>
    "#" +
    [platform, stage, a, c, levels[i], view, service]
      .join("/")
      .replace(/\/+$/, "");
  return {
    id,
    pin,
    appId,
    app,
    platformData,
    apps,
    part,
    index,
    bp,
    serviceId,
    selection,
    names,
    route,
    detail,
    main,
    objectId,
    v: objectId ? l : v,
  };
}
