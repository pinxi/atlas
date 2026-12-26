import type { ReactNode } from "react";
import type { BlueprintChoice } from "./blueprint-workspace";
import { Icon } from "./Orders";

type Props = {
  bp: BlueprintChoice;
  products: string[];
  features: string[];
  card: (key: string, note?: string) => ReactNode;
};

// Connect a Product to a feature only when the Product declares it and
// the pattern selects it. These are composition paths, never network routes.
export function BlueprintTopology({ bp, products, features, card }: Props) {
  const spec = bp.resolved;
  const cfg = spec.configuration || {};
  const value = (key: string) =>
    cfg[key]?.default ?? spec.interfaces?.inputs?.[key];
  const conditional = new Map<string, string>();
  for (const key of Object.keys(cfg)) {
    for (const ref of cfg[key].enables || []) conditional.set(ref, key);
  }
  const selected = [...new Set([...features, ...conditional.keys()])];
  const matches = (product: string) =>
    selected.filter((c) =>
      bp.records[product]?.specification.provides?.includes(c),
    );
  const unmatched = selected.filter(
    (c) => !products.some((product) => matches(product).includes(c)),
  );
  const renderFeature = (ref: string) =>
    card(
      ref,
      conditional.has(ref)
        ? "When " + conditional.get(ref) + " is enabled"
        : "Capability",
    );
  const compute = products.includes("Product/amazon-ec2-auto-scaling");
  const database = products.some((p) =>
    ["Product/amazon-aurora", "Product/amazon-rds"].includes(p),
  );
  const lanes = compute
    ? [
        {
          name: "Network and ingress",
          products: products.filter((p) =>
            [
              "Product/amazon-vpc",
              "Product/elastic-load-balancing",
              "Product/aws-waf",
            ].includes(p),
          ),
        },
        {
          name: "Compute",
          products: products.filter((p) =>
            ["Product/amazon-ec2", "Product/amazon-ec2-auto-scaling"].includes(
              p,
            ),
          ),
        },
      ]
    : [];
  const rest = products.filter(
    (p) => !lanes.some((l) => l.products.includes(p)),
  );
  if (rest.length)
    lanes.push({
      name: compute
        ? "Supporting products"
        : database
          ? "Database"
          : "Products",
      products: rest,
    });

  function settings() {
    if (compute)
      return (
        <>
          {value("min") != null && value("max") != null && (
            <span>
              Capacity {value("min")}–{value("max")}
            </span>
          )}
          {value("desired") != null && <span>Desired {value("desired")}</span>}
          {value("instanceType") && <span>{value("instanceType")}</span>}
        </>
      );
    if (database)
      return (
        <>
          {(value("engine") || spec.architecture?.engine) && (
            <span>{value("engine") || spec.architecture.engine}</span>
          )}
          {cfg.engine?.options && (
            <span>Engine options · {cfg.engine.options.join(" / ")}</span>
          )}
          {spec.architecture?.availability && (
            <span>{spec.architecture.availability}</span>
          )}
          {value("multiAZ") === true && <span>Multi-AZ</span>}
          {value("writer") != null && <span>Writers · {value("writer")}</span>}
          {value("readers") != null && (
            <span>Readers · {value("readers")}</span>
          )}
        </>
      );
  }
  return (
    <section
      className="oc-infra bp-topology"
      aria-label="Blueprint architecture"
    >
      <div className="oc-caption">
        {bp.metadata?.provider} · {bp.family}
      </div>
      {bp.metadata?.purpose && <p>{bp.metadata.purpose}</p>}
      <div className="bt-root">
        <Icon name={bp.icon} />
        {bp.name} · v{bp.version}
      </div>
      {lanes.length > 0 && <div className="bt-connector">Includes</div>}
      <div className="bt-lanes">
        {lanes
          .filter((l) => l.products.length)
          .map((lane) => (
            <section key={lane.name} className="bt-lane" data-lane={lane.name}>
              <div className="bt-head">
                <strong>{lane.name}</strong>
                {lane.name === "Network and ingress" && bp.ingress && (
                  <span>Ingress · {bp.ingress}</span>
                )}
                {(lane.name === "Compute" || database) && settings()}
              </div>
              <div className="bt-products">
                {lane.products.map((ref) => {
                  const caps = matches(ref);
                  const origin = bp.origins["includes." + ref];
                  return (
                    <div key={ref} className="bt-product">
                      {card(
                        ref,
                        origin && origin !== bp.record
                          ? "From " + bp.records[origin]?.name
                          : "Product",
                      )}
                      {caps.length > 0 && (
                        <>
                          <div className="bt-connector">Provides</div>
                          <div className="bt-features">
                            {caps.map(renderFeature)}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
      </div>
      {unmatched.length > 0 && (
        <>
          <div className="bt-connector">Blueprint provides</div>
          <div className="bt-features">{unmatched.map(renderFeature)}</div>
        </>
      )}
      {!!bp.outputs.length && (
        <>
          <div className="bt-connector">Outputs</div>
          <div className="bt-outputs">
            {bp.outputs.map((name) => {
              const output = spec.interfaces?.outputs?.[name];
              return (
                <div key={name}>
                  <strong>{name}</strong>
                  {output?.operations && (
                    <small>{output.operations.join(" · ")}</small>
                  )}
                  {output?.enabledBy && (
                    <small>When {output.enabledBy} is enabled</small>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
      {Object.entries<Record<string, any>>(spec.requires || {}).map(
        ([role, need]) => (
          <div className="oc-role" key={role}>
            <div className="oc-caption">
              Requires · {role}
              {need.optional ? " (optional)" : ""}
            </div>
            {need.access && <p>{need.access}</p>}
            <div className="oc-cards">
              {(need.capabilities || []).map((ref: string) => card(ref))}
            </div>
          </div>
        ),
      )}
    </section>
  );
}
