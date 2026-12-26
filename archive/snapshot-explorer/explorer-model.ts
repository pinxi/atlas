import { contractRecords, workspace } from "./start";
import { applications, type Platform } from "./workspace";
export { applications, type Platform };
export const { platforms, orderStages, catalog, services, preferred } =
  workspace;
export function defaultPin(id: Platform) {
  const states = platforms[id].states;
  return Object.keys(states).find(pin => {
    const selected = workspace.contractStates[id + "/" + pin];
    const source = contractRecords.find(r => "Contract/" + r.id + "/" + r.version === selected?.contract);
    const rows = source?.specification.states as {id:string; role:string}[] | undefined;
    return rows?.some(s => s.id === selected.state && s.role === "target");
  }) || Object.keys(states)[0];
}
export const levels = ["platform", "application", "contract", "blueprint"];
export const titles = ["Platform", "Application", "Contract", "Blueprint"];
// Keep state and component focus bookmarkable while leading with the entity.
export function entityRoute(hash: string) {
  const [platform, pin, app, component, level, ...tail] = hash
    .slice(1)
    .split("/");
  if (
    !Object.hasOwn(platforms, platform) ||
    hash.includes("!") ||
    app === "information"
  )
    return hash;
  if (level === "platform") {
    const focus = app === platforms[platform].apps[0] && component === preferred[app]
      ? [] : ["focus", app, component];
    return ["#entities/Platforms", platform, pin, ...focus, ...tail].join("/");
  }
  if (level === "application")
    return ["#entities/Applications", app, pin, component, ...tail].join("/");
  if (level === "blueprint") {
    const bp = catalog[tail[1]];
    if (bp)
      return [
        "#entities/Blueprints",
        bp.id,
        bp.version,
        platform,
        pin,
        app,
        component,
        tail[0],
        ...tail.slice(2),
      ].join("/");
  }
  return hash;
}

function contextRoute(hash: string) {
  const [root, kind, id, pin = "p3", ...tail] = hash.split("/");
  if (root !== "#entities" || !id) return hash;
  if (kind === "Platforms" && Object.hasOwn(platforms, id)) {
    if (tail[0] === "focus")
      return ["#" + id, pin, tail[1], tail[2], "platform", ...tail.slice(3)].join("/");
    const app = platforms[id].apps[0];
    return ["#" + id, pin, app, preferred[app], "platform", ...tail].join("/");
  }
  if (kind === "Applications") {
    const platform = Object.keys(platforms).find((p) =>
      platforms[p as Platform].apps.includes(id),
    );
    if (platform)
      return [
        "#" + platform,
        pin,
        id,
        tail[0] || preferred[id],
        "application",
        ...tail.slice(1),
      ].join("/");
  }
  if (kind === "Blueprints") {
    const key = Object.keys(catalog).find(
      (k) => catalog[k].id === id && catalog[k].version === pin,
    );
    if (key) {
      if (tail[0] === "catalog" || !tail.length)
        return ["#ecommerce", "p3", "orders", "api", "blueprint", tail[1] || "overview", key, ...tail.slice(2)].join("/");
      const [
        platform = "ecommerce",
        state = "p3",
        app = "orders",
        component = "api",
        view = "overview",
        ...selection
      ] = tail;
      return [
        "#" + platform,
        state,
        app,
        component,
        "blueprint",
        view,
        key,
        ...selection,
      ].join("/");
    }
  }
  return hash;
}

export function read(hash: string) {
  const [main, detail] = contextRoute(hash).slice(1).split("!");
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
  const id = Object.hasOwn(platforms, platform) ? platform : "ecommerce";
  const platformData = platforms[id];
  const pin = Object.hasOwn(platformData.states, p) ? p : defaultPin(id);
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
  const catalogOnly = index === 3 && /^#entities\/Blueprints\/[^/]+\/[^/]+(?:\/catalog\/|$)/.test(hash);
  const route = (
    i = index,
    a = appId,
    c = part.key,
    stage = pin,
    view = "",
    service = "",
    platform: Platform = id,
  ) => {
    if (catalogOnly && i === 3) {
      const [key, ...selection] = service.split("/");
      const item = catalog[key] || bp;
      return ["#entities/Blueprints", item.id, item.version, "catalog", view || "overview", ...selection].join("/");
    }
    return entityRoute(
      "#" +
        [platform, stage, a, c, levels[i], view, service]
          .join("/")
          .replace(/\/+$/, ""),
    );
  };
  return {
    catalogOnly,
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
