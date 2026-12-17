import { useState } from "react";
import { ChevronRight, X, ArrowUpRight } from "lucide-react";
import { workspace } from "./start";
import { yaml } from "./Orders";
import {
  objectUrl,
  blueprintId,
  type Context,
  activity,
  entityLink,
  upper,
} from "./navigation";
import { settlementGroup } from "./workspace";

type Link = { text: string; href: string; note?: string };
export function Inspector({
  c,
  selected,
  close,
}: {
  c: Context;
  selected: string;
  close: () => void;
}) {
  const [tab, setTab] = useState("YAML");
  const {
    app,
    part,
    apps,
    appId,
    pin,
    id,
    index,
    platformData,
    route,
    bp,
    serviceId,
  } = c;
  const [type, key] = selected.split(":");
  const data = activity(c);
  const appKeys = index ? [appId] : platformData.apps;
  const objects = appKeys.flatMap((a) => activity(c, a).information);
  const group = (name: string) => app.parts.filter((p) => p.group === name);
  const component = (k: string) => app.parts.find((p) => p.key === k);
  const obj = (k: string) => objects.find((o) => o.id === k);
  const name = (token: string) => {
    const [t, k] = (token || "").split(":");
    return (
      (
        {
          app: apps[k]?.name,
          component: component(k)?.name,
          info: obj(k)?.name,
          resource: workspace.items[k]?.name,
          group: k,
        } as Record<string, string | undefined>
      )[t] || k
    );
  };
  const pairs: Link[] = [],
    actions: Link[] = [];
  function rel(text: string, href: string, note?: string) {
    pairs.push({ text, href, note });
  }
  function action(text: string, href: string) {
    actions.push({ text, href });
  }
  const subLink = (t: string) =>
    entityLink(c, t, c.v === "information" ? "information" : "architecture");
  const componentUrl = (k: string, a = appId) =>
    route(1, a, k, pin, "architecture", "component:" + k);
  const appUrl = (a: string) => route(1, a, workspace.preferred[a]);
  const workflowUrl = (wf: string, s: string, k: string) =>
    route(1, appId, k, pin, "workflows", wf + "/" + s);
  let title = index ? app.name : platformData.title,
    kind = index ? "Application" : "Platform",
    definition: Record<string, unknown> = {},
    resolved: Record<string, unknown> = {};
  const componentKey = type === "component" ? key : "";
  const groupKey = type === "group" ? key : "";
  let track = false;
  if (index === 2 && c.selection === "summary") {
    title = app.name + " architecture";
    kind = "Contract";
    definition = {
      application: app.name,
      snapshot: app.snapshot,
      components: app.parts.map((p) => p.name),
    };
    for (const p of app.parts)
      rel("Specifies · " + p.name, route(2, appId, p.key));
    action("Open " + app.name, appUrl(appId));
  } else if (index === 2) {
    kind = "Component specification";
    title = part.name;
    const bindings = app.links.filter(
      ([a, , b]) => a === part.key || b === part.key,
    );
    definition = {
      specifies: part.name,
      subsystem: part.group,
      revision: part.rev,
      requires: bp.name + "@" + bp.version,
      bindings: bindings.map(
        ([a, i, b, o]) => a + "." + i + " → " + b + "." + o,
      ),
    };
    rel("Specifies · " + part.name, componentUrl(part.key));
    rel("Requires · " + bp.name, route(3));
    action("Open " + bp.name, route(3));
    action("Logical component", componentUrl(part.key));
  } else if (index === 3) {
    const [service, , product, tf] = workspace.services[serviceId];
    const selectedService = c.v === "service";
    title = selectedService ? service : bp.name;
    kind = selectedService ? "Product resource" : "Blueprint";
    definition = selectedService
      ? {
          ...workspace.serviceDefinitions[serviceId].service,
          name: service,
          product,
          resourceType: tf || undefined,
        }
      : {
          name: bp.name,
          version: bp.version,
          ...bp.definition,
          ...(c.v === "approvals" ? { metadata: bp.metadata || {} } : {}),
        };
    resolved = selectedService
      ? workspace.serviceDefinitions[serviceId]
      : bp.effective;
    if (selectedService)
      rel(
        "Included by · " + bp.name,
        route(
          3,
          appId,
          part.key,
          pin,
          "composition",
          blueprintId(c) + "/" + "blueprint",
        ),
      );
    else {
      if (bp.definition.specializes)
        rel(
          "Specializes · Compute",
          route(3, appId, part.key, pin, "overview", "compute"),
        );
      for (const k of bp.services)
        rel(
          ((bp.definition.includes as string[] | undefined)?.includes(
            workspace.serviceDefinitions[k].ref,
          )
            ? "Includes · "
            : "Inherited · ") + workspace.services[k][0],
          route(3, appId, part.key, pin, "service", blueprintId(c) + "/" + k),
        );
    }
    if (blueprintId(c) === part.bp)
      action("Open " + app.name + " contract", route(2));
  } else if (type === "edge") {
    const [verb, from, to] = selected.slice(5).split("|");
    kind = "Relationship";
    title = upper(verb.toLowerCase().replaceAll("_", " "));
    const links = appKeys.flatMap((a) =>
      apps[a].links
        .filter(
          ([x, , target]) =>
            (from === "app:" + a || from === "component:" + x) &&
            (to === "component:" + target ||
              (to?.startsWith("resource:") && name(to) === target)),
        )
        .map(([x, i, t, o, protocol]) => ({
          source: apps[a].parts.find((p) => p.key === x)?.name,
          input: i,
          target: t,
          output: o,
          ...(protocol ? { protocol } : {}),
        })),
    );
    definition = {
      source: name(from),
      relationship: verb,
      target: name(to),
      ...(links.length ? { bindings: links } : {}),
      ...(from === "resource:apigee"
        ? { endpoint: "Transaction API", protocol: "mTLS · 443" }
        : {}),
      ...(to === "resource:msk" && verb === "BINDS_TO"
        ? { topic: "transactions" }
        : {}),
    };
    rel("Source · " + name(from), subLink(from));
    rel("Target · " + name(to), subLink(to));
    if (verb === "PRODUCES" || verb === "CONSUMES") track = true;
  } else if (type === "cap" && apps[key]) {
    kind = "Business capability";
    title = apps[key].cap;
    definition = { name: title, providedBy: apps[key].name };
    rel("Provided by · " + apps[key].name, appUrl(key));
    for (const f of activity(c, key).workflows)
      for (const s of f.steps)
        if (s.requires.includes(title))
          rel(
            "Required by · " + s.name,
            route(1, key, s.performer, pin, "workflows", f.id + "/" + s.id),
            f.name,
          );
  } else if (type === "resource" && workspace.items[key]) {
    const r = workspace.items[key];
    kind = "Shared resource";
    title = r.name;
    definition = {
      name: title,
      service: r.detail,
      ...(key === "msk"
        ? { topic: "transactions", consumerGroup: settlementGroup(pin) }
        : {}),
    };
    for (const a of platformData.apps)
      for (const [from, , dest, out] of apps[a].links)
        if (dest === r.name) rel(apps[a].name + " · " + out, route(2, a, from));
    if (key === "apigee")
      rel("Connects to · Transaction API", componentUrl("api", "transaction"));
    action(
      "Inspect shared resource",
      route(0, appId, part.key, pin, "resources", key),
    );
  } else if (selected === "info:payment-request") {
    title = "Payment request";
    kind = "Proposed exchange";
    definition = { name: title, status: "Proposed", includedInSnapshot: false };
    rel("Proposed producer · Orders", appUrl("orders"));
    rel("Proposed consumer · Billing", appUrl("billing"));
  } else if (type === "info" && obj(key)) {
    const o = obj(key)!;
    title = o.name;
    if (!c.objectId) action("Explore " + title, objectUrl(id, pin, key));
    kind = "Information object";
    definition = {
      name: title,
      classification: o.classification,
      version: o.version,
    };
    track = true;
    for (const a of appKeys) {
      const b = activity(c, a).information.find((i) => i.id === key)?.binding;
      if (!b) continue;
      if (b === "Shared MSK") {
        if (!pairs.length)
          rel(
            "Binds to · Shared MSK",
            route(0, a, workspace.preferred[a], pin, "resources", "msk"),
            "transactions",
          );
      } else {
        const dest = apps[a].parts.find((p) => p.key === b);
        if (dest) {
          rel(
            "Binds to · " + dest.name,
            route(2, a, b),
            workspace.catalog[dest.bp].name,
          );
          action("Open " + dest.name + " specification", route(2, a, b));
        }
      }
    }
  } else if (componentKey && component(componentKey)) {
    const p = component(componentKey)!;
    title = p.name;
    kind = "Component";
    definition = {
      name: title,
      type: "Component",
      subsystem: p.group,
      responsibility: p.role,
    };
    for (const rel of ["PRODUCES", "CONSUMES"]) {
      const ids = data.exchanges
        .filter(
          (x) => x.component === p.key && x.relationship === rel && x.direct,
        )
        .map((x) => obj(x.object)?.name);
      if (ids.length) definition[rel.toLowerCase()] = ids;
    }
    track = true;
    action("Linked contracts", route(1,appId,p.key,pin,"contracts","component:"+p.key));
    action("Open specification", route(2, appId, p.key,pin,"overview"));
    for (const f of data.workflows)
      for (const s of f.steps)
        if (s.performer === p.key)
          rel("Performs · " + s.name, workflowUrl(f.id, s.id, p.key), f.name);
    const first = data.workflows.find((f) =>
      f.steps.some((s) => s.performer === p.key),
    );
    if (first)
      action(
        "View " + first.name,
        workflowUrl(first.id, "component:" + p.key, p.key),
      );
    rel("Part of · " + p.group, entityLink(c, "group:" + p.group));
  } else if (groupKey && group(groupKey).length) {
    title = groupKey;
    kind = "Subsystem";
    definition = { name: title, components: group(title).map((p) => p.name) };
    for (const p of group(title))
      rel("Comprises · " + p.name, componentUrl(p.key));
    track = true;
    action("Open specification", route(2, appId, group(title)[0].key));
  } else if (index === 1 || (type === "app" && apps[key])) {
    const a = index ? appId : key,
      entity = apps[a],
      d = activity(c, a);
    title = entity.name;
    kind = "Application";
    definition = {
      name: title,
      owner: entity.owner,
      provides: [entity.cap],
      subsystems: [...new Set(entity.parts.map((p) => p.group))],
      workflows: d.workflows.map((f) => f.name),
    };
    if (index === 0) action("Open " + title, appUrl(a));
    else action("Contract", route(2));
    rel(
      "Provides · " + entity.cap,
      route(1, a, workspace.preferred[a], pin, "capabilities", "cap:" + a),
    );
    for (const p of entity.parts) rel(p.name, componentUrl(p.key, a), p.group);
    for (const f of d.workflows)
      rel(
        f.name,
        route(1, a, workspace.preferred[a], pin, "workflows", f.id),
        "Workflow",
      );
    track = true;
  } else {
    definition = {
      name: title,
      owner: platformData.owner,
      snapshot: pin,
      applications: Object.fromEntries(
        platformData.apps.map((a) => [a, apps[a].snapshot]),
      ),
      ...(id === "banking" ? { consumerGroup: settlementGroup(pin) } : {}),
    };
    for (const a of platformData.apps) {
      rel("Includes · " + apps[a].name, appUrl(a), apps[a].owner);
      action("Open " + apps[a].name, appUrl(a));
    }
    track = true;
  }
  if (track) {
    const rollup = new Map<string, Set<string>>();
    const scope = [
      id,
      pin,
      ...(index ? [appId] : type === "app" ? [key] : []),
      ...(groupKey ? [groupKey] : []),
    ].join("/");
    for (const aggregation of workspace.exchangeRollups[scope] || []) {
      for (const x of aggregation.origins) {
        const a = x.app,
          act = activity(c, a);
        if (
          (componentKey && componentKey !== x.component) ||
          (type === "info" && x.object !== key)
        )
          continue;
        if (type === "edge") {
          const [verb, from, to] = selected.slice(5).split("|");
          if (
            x.relationship !== verb ||
            to !== "info:" + x.object ||
            !(from === "component:" + x.component || from === "app:" + a)
          )
            continue;
        }
        const person = apps[a].parts.find((p) => p.key === x.component)!;
        const o = obj(x.object)!;
        const text = x.relationship === "PRODUCES" ? "Produces" : "Consumes";
        const display =
          type === "info"
            ? (x.relationship === "PRODUCES" ? "Produced by" : "Consumed by") +
              " · " +
              person.name
            : text + " · " + o.name;
        const evidence = x.evidence.map((e) => {
          const f = act.workflows.find((f) => f.id === e.workflow)!;
          return { f, step: f.steps.find((s) => s.id === e.step)! };
        });
        const sources = [
          ...(x.direct ? ["Direct declaration"] : []),
          ...evidence.map(({ f, step }) => f.name + " / " + step.name),
        ];
        const first = !rollup.has(display);
        if (first) rollup.set(display, new Set());
        for (const source of sources)
          rollup
            .get(display)!
            .add(
              (componentKey || type === "info" ? "" : person.name + " · ") +
                source,
            );
        if (!componentKey && type !== "info" && type !== "edge" && first) {
          rel(
            display,
            route(1, a, person.key, pin, "information", "info:" + o.id),
            aggregation.origins
              .map(
                (i) =>
                  apps[i.app].parts.find((p) => p.key === i.component)?.name,
              )
              .join(" · "),
          );
        }
        if (componentKey || type === "info" || type === "edge") {
          rel(
            display,
            type === "info"
              ? componentUrl(person.key, a)
              : route(1, a, person.key, pin, "information", "info:" + o.id),
            x.direct
              ? evidence.length
                ? "Direct and derived"
                : "Direct declaration"
              : "Derived",
          );
          for (const { f, step } of evidence)
            rel(
              step.name,
              route(1, a, person.key, pin, "workflows", f.id + "/" + step.id),
              f.name,
            );
        }
      }
    }
    resolved = {
      ...Object.fromEntries([...rollup].map(([k, v]) => [k, [...v]])),
    };
  }
  const links = (rows: Link[]) =>
    rows.map(({ text, href, note }, i) => (
      <a key={i} href={href}>
        <span>
          {text}
          {note && <small>{note}</small>}
        </span>
        <ChevronRight />
      </a>
    ));
  return (
    <aside className="ex-side">
      <div className="ex-sub">
        <div className="ex-label">Inspector</div>
        <button onClick={close} aria-label="Close inspector">
          <X />
        </button>
      </div>
      <h2>{title}</h2>
      <div className="ins-kind">
        {kind} ·{" "}
        {index === 3
          ? "v" +
            (c.v === "service"
              ? workspace.serviceDefinitions[serviceId].version
              : bp.version)
          : pin.toUpperCase()}
        {index > 0 && index !== 3 ? " / " + app.snapshot : ""}
      </div>
      <div className="ex-ins-tabs">
        {["YAML", "Relationships", "Effective"].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === "Relationships" ? (
        <div className="ins-rel">{links(pairs)}</div>
      ) : (
        <pre>
          {yaml(
            tab === "Effective"
              ? {
                  ...definition,
                  platformSnapshot: id + "@" + pin,
                  ...(index
                    ? { applicationSnapshot: appId + "@" + app.snapshot }
                    : {}),
                  ...resolved,
                }
              : definition,
          )
            .split("\n")
            .map((l, i) => {
              let n = l.indexOf(":") + 1;
              return (
                <div key={i}>
                  <b>{l.slice(0, n)}</b>
                  {l.slice(n)}
                </div>
              );
            })}
        </pre>
      )}
      {actions.length > 0 && (
        <div className="ins-actions">{links(actions)}</div>
      )}
    </aside>
  );
}
