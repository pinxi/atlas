import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Box,
  Layers,
  Database,
  FileText,
  ChevronDown,
  ChevronRight,
  ArrowRight,
  Server,
  Globe,
  SquareTerminal,
  HardDrive,
  Store,
  ReceiptText,
  Building2,
  Radio,
  FileBarChart,
  Monitor,
  Files,
  Check,
} from "lucide-react";
import type { read } from "./explorer-model";
import { workspace } from "./start";
import { settlementGroup } from "./workspace";
import "./maps.css";

type Props = {
  context: ReturnType<typeof read>;
  selected: string;
  onSelect: (id: string) => void;
  view: "architecture" | "information" | "connectivity";
};
const symbols: Record<string, typeof Box> = {
  orders: Store,
  billing: ReceiptText,
  transaction: Building2,
  settlement: Layers,
  operations: Monitor,
  regulatory: FileBarChart,
  web: Monitor,
  api: SquareTerminal,
  batch: FileBarChart,
  db: Database,
  bucket: HardDrive,
  publisher: Radio,
  worker: Server,
  reports: Files,
  msk: Radio,
  apigee: Globe,
  cache: Database,
};
const resources: Record<string, string> = {
  "Shared MSK": "msk",
  "Shared cache": "cache",
  "Shared Apigee": "apigee",
};
type Relation = {
  from: string;
  to: string;
  verb: string;
  caption: string;
  note?: string;
};
const edgeId = ({ from, to, verb }: Relation) =>
  "edge:" + verb + "|" + from + "|" + to;
const isDashed = (verb: string) =>
  verb === "BINDS_TO" || verb === "CONNECTS_TO";
const app = (key: string) => "app:" + key;
const comp = (key: string) => "component:" + key;
const info = (key: string) => "info:" + key;
const res = (key: string) => "resource:" + key;
const target = (key: string) =>
  resources[key] ? res(resources[key]) : comp(key);

export function Maps({ context, selected, onSelect, view }: Props) {
  const { apps, platformData, pin, appId, index } = context;
  const platform = index === 0,
    banking = context.id === "banking",
    architecture = view === "architecture";
  const [hidden, setHidden] = useState<string[]>([
    "Technology",
    "Connectivity",
  ]);
  const [folded, fold] = useState<string[]>([]);
  const visible = (k: string) => !hidden.includes(k);
  const toggle = (keys: string[], key: string) =>
    keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
  const names = platform ? platformData.apps : [appId];
  const active = names.map(
    (k) => workspace.activities[k + "/" + apps[k].snapshot],
  );
  const information = active.flatMap((a) => a.information);
  const parts = context.app.parts;
  const groups = [...new Set(parts.map((c) => c.group))];
  const collapsed = (group: string) =>
    architecture && visible("Subsystems") && folded.includes(group);
  const hasShared = banking;
  const bindings = visible("Bindings");
  const flows = !architecture || visible("Information flows");
  const shared = !architecture || visible("Shared resources");
  const technical = architecture && visible("Technology");
  const connectivity = architecture && visible("Connectivity");
  const networkPanel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (connectivity)
      networkPanel.current?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      });
  }, [connectivity]);
  const nodes: string[] = [];
  const relations: Relation[] = [];
  function add(
    from: string,
    verb: string,
    to: string,
    caption: string,
    note?: string,
  ) {
    relations.push({ from, to, verb, caption, note });
  }
  const event = info("transaction-completed"),
    msk = res("msk"),
    cache = res("cache"),
    proxy = res("apigee");
  if (platform) {
    nodes.push(...names.map(app));
    if (flows) {
      if (banking) {
        nodes.push(event);
        for (const [idx, a] of active.entries()) {
          for (const verb of ["PRODUCES", "CONSUMES"] as const) {
            if (
              a.exchanges.some(
                (e) =>
                  e.object === "transaction-completed" &&
                  e.relationship === verb,
              )
            )
              add(
                app(names[idx]),
                verb,
                event,
                verb === "PRODUCES" ? "Produces" : "Consumes",
              );
          }
        }
      } else {
        nodes.push(info("payment-request"));
        add(app("orders"), "PRODUCES", info("payment-request"), "Produces");
        add(app("billing"), "CONSUMES", info("payment-request"), "Consumes");
      }
    }
    if (banking && shared && view !== "information") {
      nodes.push(msk, cache, proxy);
      if (
        flows &&
        information.some(
          (i) => i.id === "transaction-completed" && i.binding === "Shared MSK",
        )
      )
        add(event, "BINDS_TO", msk, "Binds to", "transactions");
      add(
        proxy,
        "CONNECTS_TO",
        app("transaction"),
        "Connects to",
        "Transaction API",
      );
      for (const k of names)
        for (const [from, , to, output] of apps[k].links) {
          if (resources[to])
            add(
              app(k),
              "CONNECTS_TO",
              target(to),
              "Connects to",
              apps[k].parts.find((p) => p.key === from)?.name + " · " + output,
            );
        }
    }
  } else {
    nodes.push(...parts.map((p) => comp(p.key)));
    if (flows && view !== "connectivity") {
      for (const i of information) {
        nodes.push(info(i.id));
        if (bindings && i.binding && (!resources[i.binding] || shared)) {
          add(info(i.id), "BINDS_TO", target(i.binding), "Binds to");
        }
      }
      for (const x of active[0].exchanges) {
        add(
          comp(x.component),
          x.relationship,
          info(x.object),
          x.relationship === "PRODUCES" ? "Produces" : "Consumes",
        );
      }
    }
    for (const [src, input, dest, out, protocol] of context.app.links) {
      if (resources[dest] && !shared) continue;
      if (
        view === "connectivity" ||
        (resources[dest] && view !== "information")
      ) {
        add(
          comp(src),
          "CONNECTS_TO",
          target(dest),
          "Connects to",
          protocol || input + " · " + out,
        );
      }
    }
    if (appId === "transaction" && shared && view !== "information")
      add(proxy, "CONNECTS_TO", comp("api"), "Connects to", "mTLS · 443");
  }
  for (const r of relations)
    for (const id of [r.from, r.to]) if (!nodes.includes(id)) nodes.push(id);

  const touches = (r: Relation) =>
    selected === edgeId(r) || selected === r.from || selected === r.to;
  function linked(id: string) {
    return relations.some(
      (r) =>
        touches(r) &&
        (r.from === id || r.to === id) &&
        !closed(r.from) &&
        !closed(r.to),
    );
  }
  function card(id: string, expanded = false) {
    const [kind, key] = id.split(":");
    const p =
      kind === "component" ? parts.find((c) => c.key === key) : undefined;
    const a = kind === "app" ? apps[key] : undefined;
    const resource = kind === "resource" ? workspace.items[key] : undefined;
    const i =
      kind === "info" ? information.find((o) => o.id === key) : undefined;
    const blueprint = p && workspace.catalog[p.bp];
    const Icon = symbols[key] || (kind === "info" ? FileText : Box);
    const name =
      a?.name ||
      p?.name ||
      resource?.name ||
      i?.name ||
      (key === "payment-request" ? "Payment request" : key);
    const sub =
      a?.owner ||
      resource?.detail ||
      i?.classification ||
      (p ? (technical ? blueprint?.name : p.role) : "Proposed integration");
    const icon = technical ? resource?.icon || blueprint?.icon : undefined;
    const active = selected === id;
    return (
      <button
        type="button"
        className={"mx-card mx-" + kind}
        aria-pressed={active}
        data-related={!active && linked(id)}
        onClick={() => onSelect(id)}
        title={name + " · " + sub}
      >
        <span className="mx-symbol">
          {icon && !["server", "database"].includes(icon) ? (
            <img alt="" src={"/icons/" + icon + ".svg"} />
          ) : (
            <Icon />
          )}
        </span>
        <span className="mx-text">
          <strong>{name}</strong>
          <small>{sub}</small>
        </span>
        {a && <span className="mx-snapshot">{a.snapshot}</span>}
        {a && expanded && (
          <span className="mx-app-details">
            <b>{a.cap}</b>
            {a.parts.map((c) => (
              <span key={c.key}>
                <Box />
                {c.name}
              </span>
            ))}
          </span>
        )}
        {resource && key === "msk" && (
          <span className="mx-msk" title={settlementGroup(pin)}>
            {appId === "transaction" && !platform
              ? "Topic · transactions"
              : "Group · " + settlementGroup(pin)}
          </span>
        )}
      </button>
    );
  }
  function groupHead(group: string) {
    return (
      <div className="mx-group-head">
        <button
          aria-pressed={selected === "group:" + group}
          onClick={() => onSelect("group:" + group)}
        >
          <Layers />
          {group}
        </button>
        <button
          aria-label={
            (collapsed(group) ? "Expand " : "Collapse ") + group + " subsystem"
          }
          aria-expanded={!collapsed(group)}
          onClick={() => foldGroup(group)}
        >
          {collapsed(group) ? <ChevronRight /> : <ChevronDown />}
        </button>
      </div>
    );
  }

  const describe = (k: string) => {
    const [kind, key] = k.split(":");
    return (
      (
        {
          component: parts.find((p) => p.key === key)?.name,
          info:
            information.find((i) => i.id === key)?.name || "Payment request",
          app: apps[key]?.name,
          resource: workspace.items[key]?.name,
        } as Record<string, string | undefined>
      )[kind] || key
    );
  };
  function relationButton(r: Relation, text = r.caption) {
    const id = r.to === info("payment-request") ? r.to : edgeId(r);
    return (
      <button
        data-related={touches(r)}
        className={"mx-rel" + (isDashed(r.verb) ? " mx-dashed" : "")}
        aria-label={
          describe(r.from) +
          " " +
          r.caption.toLowerCase() +
          " " +
          describe(r.to)
        }
        aria-pressed={selected === id}
        onClick={() => onSelect(id)}
        title={r.note || text}
      >
        {text}
      </button>
    );
  }
  function rows() {
    const inOrder = relations.slice().sort((a, b) => {
      const rank = (r: Relation) => {
        const i = information.findIndex(
          (o) => info(o.id) === r.to || info(o.id) === r.from,
        );
        return (
          (i < 0 ? information.length : i) * 4 +
          ["PRODUCES", "CONSUMES", "BINDS_TO", "CONNECTS_TO"].indexOf(r.verb)
        );
      };
      return rank(a) - rank(b);
    });
    return (
      <div className="mx-rows">
        {inOrder
          .filter((r) => !closed(r.from) && !closed(r.to))
          .map((r) => (
            <div className="mx-row" key={edgeId(r)}>
              {card(r.from)}
              <div className="mx-link">
                {relationButton(r)}
                <ArrowRight />
                {r.note && <small>{r.note}</small>}
              </div>
              {card(r.to)}
            </div>
          ))}
        {nodes
          .filter(
            (id) =>
              !closed(id) &&
              (!visible("Subsystems") ||
                !architecture ||
                !id.startsWith("component:")) &&
              !relations.some((r) => r.from === id || r.to === id),
          )
          .map((id) => (
            <div key={id}>{card(id)}</div>
          ))}
      </div>
    );
  }
  function compact() {
    return (
      <>
        {architecture && !platform && visible("Subsystems") && (
          <div className="mx-groups">
            {groups.map((g) => (
              <section key={g} className="mx-group">
                {groupHead(g)}
                {!collapsed(g) &&
                  parts
                    .filter((c) => c.group === g)
                    .map((c) => <div key={c.key}>{card(comp(c.key))}</div>)}
              </section>
            ))}
          </div>
        )}
        {rows()}
      </>
    );
  }
  function setLayer(k: string) {
    setHidden(toggle(hidden, k));
    if (!selected) return;
    if (
      k === "Subsystems" &&
      (selected.startsWith("group:") || folded.length > 0)
    )
      onSelect("");
    else if (k === "Connectivity" && selected.startsWith("edge:")) onSelect("");
    else if (
      k === "Information flows" &&
      (selected.includes("info:") || selected.startsWith("edge:"))
    )
      onSelect("");
    else if (k === "Bindings" && selected.startsWith("edge:BINDS_TO"))
      onSelect("");
    else if (k === "Shared resources" && selected.includes("resource:"))
      onSelect("");
  }
  function foldGroup(g: string) {
    const hides = parts.some(
      (p) => p.group === g && selected.includes(comp(p.key)),
    );
    if (!collapsed(g) && (hides || selected.includes("info:"))) onSelect("");
    fold(toggle(folded, g));
  }
  const layers = platform
    ? [
        "Information flows",
        ...(banking ? ["Shared resources", "Technology"] : []),
      ]
    : [
        "Subsystems",
        "Information flows",
        "Bindings",
        ...(hasShared ? ["Shared resources"] : []),
        "Technology",
        "Connectivity",
      ];
  const options = architecture
    ? layers
    : view === "information" && !platform
      ? ["Bindings"]
      : [];
  const controls = (
    <div className="mx-tools">
      {options.map((k) => {
        const pressed = k === "Connectivity" ? connectivity : visible(k);
        return (
          <button
            key={k}
            aria-pressed={pressed}
            disabled={
              (!flows && k === "Bindings") ||
              (platform && !shared && k === "Technology")
            }
            onClick={() => setLayer(k)}
          >
            <span>{pressed && <Check />}</span>
            {k}
          </button>
        );
      })}
    </div>
  );

  // Coordinates refer to an 860-unit wide canvas. Text stays at native size.
  const x = (v: number) => v / 8.6 + "%";
  const scene: ReactNode[] = [];
  const lines: ReactNode[] = [];
  const closed = (id: string) =>
    id.startsWith("component:") &&
    collapsed(parts.find((c) => comp(c.key) === id)?.group || "");
  function at(
    id: string,
    left: number,
    top: number,
    width = 222,
    height = 74,
    expanded = false,
  ) {
    if (
      !nodes.includes(id) ||
      closed(id) ||
      (id.startsWith("info:") &&
        relations
          .filter((r) => r.to === id || r.from === id)
          .every((r) => closed(r.from) || closed(r.to)))
    )
      return;
    scene.push(
      <div
        key={id}
        className="mx-at"
        style={{
          left: x(left - width / 2),
          top: top - height / 2,
          width: x(width),
          height,
        }}
      >
        {card(id, expanded)}
      </div>,
    );
  }
  function block(
    g: string,
    left: number,
    top: number,
    width: number,
    height: number,
  ) {
    if (!visible("Subsystems") || !groups.includes(g)) return;
    scene.push(
      <section
        key={g}
        className="mx-group"
        data-folded={collapsed(g)}
        style={{ left: x(left), top, width: x(width), height }}
      >
        {groupHead(g)}
        {collapsed(g) && (
          <button className="mx-count" onClick={() => fold(toggle(folded, g))}>
            {parts.filter((c) => c.group === g).length}{" "}
            {parts.filter((c) => c.group === g).length === 1
              ? "component"
              : "components"}{" "}
            · Expand
          </button>
        )}
      </section>,
    );
  }
  // Arrows run in the direction of information transfer. Inverse labels preserve graph semantics.
  function path(
    from: string,
    to: string,
    d: string,
    labelX: number,
    labelY: number,
    inv = false,
    verb?: string,
  ) {
    const r = relations.find(
      (r) =>
        r.from === (inv ? to : from) &&
        r.to === (inv ? from : to) &&
        (!verb || r.verb === verb),
    );
    if (!r || closed(from) || closed(to)) return;
    const hot = touches(r);
    const dashed = isDashed(r.verb) || r.to === info("payment-request");
    lines.push(
      <path
        key={edgeId(r)}
        d={d}
        strokeWidth={hot ? 2.5 : undefined}
        strokeDasharray={dashed ? "5 4" : undefined}
        stroke={hot ? "#2063ce" : dashed ? "#8e80be" : "#7b92a7"}
        markerEnd={hot ? "url(#mx-hot)" : "url(#mx-end)"}
      />,
    );
    scene.push(
      <div
        key={edgeId(r)}
        className="mx-label"
        style={{ left: x(labelX), top: labelY }}
      >
        {relationButton(r, inv ? "Consumed by" : r.caption)}
      </div>,
    );
  }
  const L = 140,
    M = 430,
    R = 720;
  let height = 520;
  if (platform && banking) {
    const transaction = app("transaction"),
      settlement = app("settlement");
    const operations = app("operations"),
      regulatory = app("regulatory");
    const y = 83,
      bottom = shared ? 425 : 245;
    height = bottom + 90;
    at(transaction, L, y, 246, 102);
    at(settlement, R, y, 246, 102);
    at(event, M, y, 194, 80);
    path(transaction, event, "M263 83 H333", 298, 66);
    path(event, settlement, "M527 83 H597", 562, 66, true);
    at(proxy, L, 256, 224, 80);
    at(msk, M, 256, 226, 98);
    path(proxy, transaction, "M140 216 V134", 140, 175);
    path(event, msk, "M430 123 V207", 430, 165);
    path(
      transaction,
      msk,
      "M228 134 V165 Q228 173 236 173 H281 Q289 173 289 181 V248 Q289 256 297 256 H317",
      289,
      201,
    );
    path(settlement, msk, "M660 134 V248 Q660 256 652 256 H543", 660, 194);
    at(operations, L, bottom, 246, 102);
    at(regulatory, R, bottom, 246, 102);
    at(cache, M, bottom, 188, 80);
    path(operations, cache, "M263 425 H336", 299, 406);
    path(regulatory, cache, "M597 425 H524", 561, 406);
  } else if (platform) {
    height = 374;
    at(app("orders"), L, 187, 248, 316, true);
    at(app("billing"), R, 187, 248, 316, true);
    at(info("payment-request"), M, 187, 188, 86);
    path(app("orders"), info("payment-request"), "M264 187 H336", 300, 166);
    path(
      info("payment-request"),
      app("billing"),
      "M524 187 H596",
      560,
      166,
      true,
    );
  } else if (appId === "orders") {
    const web = comp("web"),
      api = comp("api"),
      batch = comp("batch"),
      db = comp("db"),
      bucket = comp("bucket");
    const request = info("request"),
      confirm = info("confirmation"),
      reject = info("rejection"),
      record = info("record");
    const summary = info("summary"),
      exp = info("export");
    const storage = parts.some((p) => p.key === "bucket");
    height = flows ? (storage ? 639 : 528) : 310;
    block("Application", 14, 8, 832, flows ? 237 : 128);
    at(web, L, flows ? 144 : 90, 212, 82);
    at(api, R, flows ? 144 : 90, 212, 82);
    at(request, M, 72, 200, 58);
    at(confirm, M, 144, 200, 58);
    at(reject, M, 216, 200, 54);
    path(
      web,
      request,
      "M246 119 H256 Q264 119 264 111 V80 Q264 72 272 72 H330",
      291,
      56,
    );
    path(
      request,
      api,
      "M530 72 H580 Q588 72 588 80 V111 Q588 119 596 119 H614",
      569,
      56,
      true,
    );
    path(api, confirm, "M614 144 H530", 572, 128);
    path(confirm, web, "M330 144 H246", 288, 128, true);
    path(
      api,
      reject,
      "M614 169 H596 Q588 169 588 177 V208 Q588 216 580 216 H530",
      572,
      199,
    );
    path(
      reject,
      web,
      "M330 216 H272 Q264 216 264 208 V177 Q264 169 256 169 H246",
      287,
      199,
      true,
    );
    block("Batch", 14, flows ? 275 : 155, 252, 125);
    block("Data", 304, flows ? 386 : 155, 252, 119);
    block("Storage", flows ? 304 : 594, flows ? 513 : 155, 252, 119);
    at(batch, L, flows ? 352 : 232, 212, 76);
    at(record, M, 343, 200, 76);
    at(db, M, flows ? 463 : 232, 212, 74);
    at(bucket, flows ? M : R, flows ? 583 : 232, 212, 74);
    path(
      api,
      record,
      "M700 185 V316 Q700 325 691 325 H530",
      573,
      309,
      false,
      "PRODUCES",
    );
    path(
      record,
      api,
      "M530 361 H727 Q736 361 736 352 V185",
      575,
      346,
      true,
      "CONSUMES",
    );
    path(record, batch, "M330 343 H246", 288, 325, true);
    path(record, db, "M430 381 V426", 430, 403);
    at(summary, L, 486, 210, 70);
    at(exp, R, 486, 210, 70);
    path(
      api,
      exp,
      "M794 185 V409 Q794 417 786 417 H728 Q720 417 720 425 V451",
      720,
      416,
    );
    path(batch, summary, "M140 390 V451", 140, 422);
    path(summary, bucket, "M140 521 V575 Q140 583 148 583 H324", 227, 567);
    path(exp, bucket, "M720 521 V575 Q720 583 712 583 H536", 630, 567);
  } else {
    const tx = appId === "transaction",
      settle = appId === "settlement",
      ops = appId === "operations";
    const two = tx || ops;
    const start = comp(parts[0].key),
      end = comp(parts[1].key);
    const mid = info(
      tx
        ? "transaction-record"
        : settle
          ? "position"
          : ops
            ? "inquiry"
            : appId === "billing"
              ? "invoice"
              : "daily-report",
    );
    const top = settle && flows ? 276 : 105;
    height = top + 130;
    block("Application", 14, top - 78, two ? 832 : 252, 128);
    if (!two) block(parts[1].group, 594, top - 78, 252, 128);
    at(start, L, top, 212, 76);
    at(end, R, top, 212, 76);
    at(mid, M, top, 196, 78);
    path(start, mid, "M246 " + top + " H332", 289, top - 18);
    path(mid, end, "M528 " + top + " H614", 571, top - 18, two);
    if (tx) {
      height = 445;
      block("Data", 304, 245, 252, 135);
      at(comp("db"), M, 327, 212, 78);
      at(event, R, 326, 206, 84);
      at(msk, R, 494, 222, 94);
      at(proxy, L, 325, 218, 80);
      if (shared) height = 562;
      path(proxy, start, "M140 285 V143", 140, 215);
      path(mid, comp("db"), "M430 144 V288", 430, 212);
      path(end, event, "M720 143 V284", 720, 215);
      path(event, msk, "M720 368 V447", 720, 407);
      path(
        end,
        msk,
        "M826 105 H836 Q844 105 844 113 V420 Q844 428 836 428 H796 V447",
        797,
        245,
      );
    } else if (settle) {
      at(event, L, 82, 220, 78);
      at(msk, M, 82, 218, 92);
      path(event, start, "M140 121 V238", 140, 163, true);
      path(event, msk, "M250 82 H321", 285, 64);
      path(
        start,
        msk,
        "M198 238 V177 Q198 169 206 169 H422 Q430 169 430 161 V128",
        290,
        152,
      );
    } else if (shared && banking) {
      height = 425;
      const cx = ops ? R : L;
      at(cache, cx, 320, 212, 76);
      path(ops ? end : start, cache, "M" + cx + " 143 V282", cx, 213);
    }
  }
  const simple = !architecture || !flows;
  const connections = context.app.links.filter(
    ([a, , b]) => !resources[b] && !closed(comp(a)) && !closed(comp(b)),
  );
  const focusEdge = selected.startsWith("edge:")
    ? selected.slice(5).split("|")
    : null;
  return (
    <div className="mx">
      {options.length > 0 && controls}
      {selected && (
        <div className="mx-context" role="status">
          <strong>
            {focusEdge?.length === 3
              ? describe(focusEdge[1]) +
                " " +
                focusEdge[0].toLowerCase().replaceAll("_", " ") +
                " " +
                describe(focusEdge[2])
              : describe(selected)}
          </strong>
          {selected === info("payment-request") && (
            <span>Proposed integration</span>
          )}
          <button onClick={() => onSelect("")}>Clear selection</button>
        </div>
      )}
      <div
        className="mx-stage"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("button")) onSelect("");
        }}
      >
        {simple ? (
          compact()
        ) : (
          <>
            <div className="mx-map" style={{ height }}>
              <svg
                aria-hidden="true"
                viewBox={"0 0 860 " + height}
                preserveAspectRatio="none"
              >
                <defs>
                  {["end", "hot"].map((id) => (
                    <marker
                      key={id}
                      id={"mx-" + id}
                      refX="8"
                      refY="4"
                      markerWidth="8"
                      markerHeight="8"
                      orient="auto"
                    >
                      <path
                        d="M0 0 L8 4 L0 8Z"
                        fill={id === "hot" ? "#2063ce" : "#7b92a7"}
                      />
                    </marker>
                  ))}
                </defs>
                <g fill="none" strokeWidth="1.4">
                  {lines}
                </g>
              </svg>
              {scene}
            </div>
            <div className="mx-small">{compact()}</div>
          </>
        )}
        {connectivity && !platform && (
          <section className="mx-connections" ref={networkPanel}>
            <h3>Intended connections</h3>
            {connections.length ? (
              connections.map(([src, input, dst, out, protocol]) => {
                const r = {
                  from: comp(src),
                  to: comp(dst),
                  verb: "CONNECTS_TO",
                  caption: "Connects to",
                };
                return (
                  <div key={edgeId(r)} className="mx-row">
                    {card(r.from)}
                    <div className="mx-link">
                      {relationButton(r)}
                      <ArrowRight />
                      <small>{protocol || input + " · " + out}</small>
                    </div>
                    {card(r.to)}
                  </div>
                );
              })
            ) : (
              <p>Expand the subsystems to see internal connections.</p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
