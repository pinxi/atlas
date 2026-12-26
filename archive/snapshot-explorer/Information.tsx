import {PlatformExchanges} from "./platform-flows";
import { useEffect, useRef } from "react";
import { Box, Diamond, ArrowRight, GitBranch, Database } from "lucide-react";
import { activity, type Context } from "./navigation";
import { workspace } from "./start";
export function Information({
  c,
  selected,
  onSelect,
}: {
  c: Context;
  selected: string;
  onSelect: (t: string) => void;
}) {
  const { pin, appId, app, route } = c;
  const { information, exchanges, workflows } = activity(c);
  const bindings = new URLSearchParams(location.hash.split("?")[1]).get("bindings") !== "off";
  function show(enabled: boolean) {
    location.hash = location.hash.split("?")[0] + (enabled ? "" : "?bindings=off");
  }
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector(".exchange-selected");
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const component = (id: string) => app.parts.find((p) => p.key === id)!;
  function column(id: string, direction: "PRODUCES" | "CONSUMES") {
    const matches = exchanges.filter(
      (x) => x.object === id && x.relationship === direction,
    );
    const peers =
      (workspace.exchangeRollups[c.id + "/" + pin] || [])
        .find((x) => x.object === id && x.relationship === direction)
        ?.origins.filter((x) => x.app !== appId) || [];
    return (
      <div className="participants">
        <span>{direction === "PRODUCES" ? "Produced by" : "Consumed by"}</span>
        {!matches.length && !peers.length && (
          <small>None declared in {app.name}</small>
        )}
        {peers.map((x) => (
          <div key={x.app + "/" + x.component}>
            <a
              href={route(
                1,
                x.app,
                x.component,
                pin,
                "information",
                "info:" + id,
              )}
            >
              <Box />
              <span>
                {c.apps[x.app].name}
                <strong>
                  {c.apps[x.app].parts.find((p) => p.key === x.component)?.name}
                </strong>
              </span>
            </a>
          </div>
        ))}
        {matches.map((x) => (
          <div key={x.component}>
            <button
              className="mx-component"
              aria-pressed={selected === "component:" + x.component}
              onClick={() => onSelect("component:" + x.component)}
            >
              <Box />
              {component(x.component).name}
            </button>
            {x.direct && <small>Direct declaration</small>}
            {x.evidence.map((e) => {
              const f = workflows.find((w) => w.id === e.workflow)!,
                step = f.steps.find((s) => s.id === e.step)!;
              return (
                <a
                  key={f.id + step.id}
                  href={route(
                    1,
                    appId,
                    x.component,
                    pin,
                    "workflows",
                    f.id + "/" + step.id,
                  )}
                >
                  <GitBranch />
                  <span>
                    {f.name}
                    <strong>{step.name}</strong>
                  </span>
                </a>
              );
            })}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="exchange-list" ref={ref}>
      <PlatformExchanges c={c}/>
      <div className="exchange-bar">
        <strong>{information.length} information objects</strong>
        {information.length > 1 && (
          <select aria-label="Jump to information object" value="" onChange={e => {
            const card = ref.current?.querySelectorAll<HTMLButtonElement>(".info-mid .mx-info")[Number(e.target.value)];
            card?.scrollIntoView({block:"center"});
            card?.focus({preventScroll:true});
          }}>
            <option value="" disabled>Jump to object…</option>
            {information.map((o,i) => <option key={o.id} value={i}>{o.name}</option>)}
          </select>
        )}
        <label>
          <input
            type="checkbox"
            key={String(bindings)}
            defaultChecked={bindings}
            onChange={(e) => show(e.target.checked)}
          />{" "}
          Bindings
        </label>
      </div>
      {information.map((o) => {
        const dest = o.binding ? component(o.binding) : undefined;
        const focus = selected === "info:" + o.id;
        return (
          <div
            key={o.id}
            className={"exchange " + (focus ? "exchange-selected" : "")}
          >
            {column(o.id, "PRODUCES")}
            <ArrowRight />
            <div className="info-mid">
              <button
                className="mx-info"
                aria-pressed={focus}
                onClick={() => onSelect("info:" + o.id)}
              >
                <Diamond />
                <span>
                  {o.name}
                  <small>
                    {o.classification} · {o.version}
                  </small>
                </span>
              </button>
              {bindings && dest && (
                <a href={route(2, appId, dest.key)}>
                  <Database />
                  <span>
                    {dest.name}
                    <small>{workspace.catalog[dest.bp].name}</small>
                  </span>
                </a>
              )}
              {bindings && (o.binding === "Shared MSK" || o.binding === "Transactions Topic") && (
                <a href={route(0, appId, c.part.key, pin, "resources", "msk")}>
                  {o.binding}
                </a>
              )}
            </div>
            <ArrowRight />
            {column(o.id, "CONSUMES")}
          </div>
        );
      })}
    </div>
  );
}
