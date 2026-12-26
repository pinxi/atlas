import { stringify } from "yaml";
import type { Choice } from "./orders-model";
import type { Item, Link } from "./start";

type Doc = Record<string, any>;
type Usage = {
  contract: string;
  name: string;
  status: string;
  implementation: string;
  pattern: string;
  current: boolean;
  paths: Link[][];
};
export type BlueprintChoice = Choice & {
  source: Item;
  resolved: Doc;
  records: Record<string, Doc>;
  usages: Usage[];
  relations: Link[];
};
export const blueprintKey = (ref: string) =>
  ref.replace(/^Blueprint\//, "").replace("/", "@");
export const blueprintURL = (bp: Choice, view = "architecture") =>
  "#entities/Blueprints/" + bp.id + "/" + bp.version + "/" + view;
const distinct = (values: string[] = []) => [...new Set(values)];
const stable = (key: string) => key.split("/").slice(0, 2).join("/");

export function blueprintWorkspace(data: Doc) {
  const catalog: Record<string, BlueprintChoice> = {};
  const records: Record<string, Doc> = Object.fromEntries(
    data.records.map((r: Doc) => [r.key, r]),
  );
  for (const r of data.records) {
    if (r.kind !== "Blueprint") continue;
    const key = blueprintKey(r.key);
    const resolved = r.effective || r.specification;
    const products = distinct(resolved.includes).filter((id) =>
      id.startsWith("Product/"),
    );
    const origins: Record<string, string> = {};
    const lineage: Doc[] = [];
    for (
      let parent = r;
      parent && !lineage.includes(parent);
      parent = records[parent.specification.specializes]
    ) {
      lineage.push(parent);
      for (const field of [
        "configuration",
        "requires",
        "interfaces",
        "constraints",
      ]) {
        for (const name of Object.keys(parent.specification[field] || {}))
          origins[field + "." + name] ??= parent.key;
      }
      for (const field of ["includes", "provides"]) {
        for (const ref of parent.specification[field] || [])
          origins[field + "." + ref] ??= parent.key;
      }
    }
    const root = lineage.at(-1)!;
    const feature =
      records[
        stable(
          root.metadata?.primaryCapability ||
            root.specification.provides?.[0] ||
            resolved.provides?.[0] ||
            "",
        )
      ];
    const requirements = ["inputs", "outputs"].flatMap((side) =>
      (resolved[side]?.requirements || []).map((term: string | Doc) => {
        const key = typeof term === "string" ? term : term.policy;
        const policy = records[key];
        return {
          label: policy
            ? policy.name + " v" + policy.version
            : key ||
              (typeof term === "object" && (term.description || term.id)) ||
              "",
          policy: !!policy,
        };
      }),
    );
    const product = records[products[0]];
    const family = root.name;
    const md = r.metadata || {};
    const configuration = Object.fromEntries(
      Object.entries(resolved.configuration || {}).map(([k, v]) => [
        k,
        (v as Doc)?.default,
      ]),
    );
    const output = resolved.interfaces?.outputs || [];
    const outputs = Array.isArray(output) ? output : Object.keys(output);
    const included = products.map((product) => ({
      product,
      role: origins["includes." + product] === r.key ? "direct" : "inherited",
    }));
    const aws = products.some((p) =>
      /^(Amazon |AWS |Elastic Load Balancing)/.test(records[p]?.name),
    );
    catalog[key] = {
      id: r.id,
      record: r.key,
      source: r,
      resolved,
      records,
      usages: [],
      relations: data.edges.filter(
        (edge: Doc) => edge.from === r.key || edge.to === r.key,
      ),
      version: r.version,
      name: r.name,
      icon: md.icon || product?.metadata?.icon || "box",
      family,
      definition: r.specification,
      definitionYaml: stringify(r.specification),
      effectiveYaml: stringify(resolved),
      effective: { configuration, includes: included, interfaces: { outputs } },
      origins,
      metadata: {
        ...md,
        stream: feature?.metadata?.stream,
        bucket: feature?.metadata?.bucket,
        capability: feature?.name || family,
        provider: md.provider || (aws ? "AWS" : "Enterprise"),
        hosting: md.hosting || (aws ? "Public Cloud" : "—"),
        owner: md.owner || "",
        purpose: md.purpose || "",
        guidance: md.guidance || "",
        current: r.lifecycle?.current,
        lifecycle: r.lifecycle?.status || "Published",
        requirements,
      },
      inputs: resolved.interfaces?.inputs || {},
      outputs,
      ingress: resolved.architecture?.ingress,
    };
  }
  // A proposal describes its own selections. Trace each exact Blueprint pin
  // through both refinement and composition without joining distinct Contracts.
  for (const c of data.records) {
    if (c.kind !== "Contract") continue;
    for (const selection of c.specification.target?.bindings || []) {
      if (selection.remove || !selection.to?.startsWith("Blueprint/")) continue;
      const id = selection.id
        ? selection.from.split("#")[0] + "#" + selection.id
        : selection.from;
      const current = data.current.origins?.["implementations:" + id] === c.key;
      const seen = new Map<string, Usage>();
      function trace(pin: string, path: Link[]) {
        const bp = catalog[blueprintKey(pin)];
        if (!bp || path.some((edge) => edge.from === pin)) return;
        let usage = seen.get(pin);
        if (!usage) {
          usage = {
            contract: c.key,
            name: c.name,
            status: c.lifecycle?.status || "Assess",
            implementation: id,
            pattern: selection.to,
            current,
            paths: [],
          };
          seen.set(pin, usage);
          bp.usages.push(usage);
        }
        usage.paths.push(path);
        for (const edge of bp.relations) {
          if (
            edge.from === pin &&
            edge.to.startsWith("Blueprint/") &&
            (edge.type === "INCLUDES" || edge.type === "SPECIALIZES")
          )
            trace(edge.to, [...path, edge]);
        }
      }
      trace(selection.to, []);
    }
  }
  return { catalog };
}
