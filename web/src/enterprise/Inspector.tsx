import { useState } from "react";
import { X, ChevronRight } from "lucide-react";
import { stringify } from "yaml";
import { entityPath, nameOf } from "./entity-path";
import { items, decisionData, type Item } from "./start";
import { edgeByKey, related, effective, definitionOf } from "./architecture";
export function Inspector({
  subject,
  selected,
  close,
}: {
  subject: string;
  selected: string;
  close: () => void;
}) {
  const [tab, set] = useState("Definition");
  const edge = edgeByKey(selected);
  const item = items[selected] || items[subject];
  const id = item.key;
  const rel = edge ? [edge] : related(id);
  const definition =
    edge ||
    (tab === "Record"
      ? item
      : tab === "Effective"
        ? effective(id)
        : definitionOf(item));
  const actions = new Set<string>();
  if (edge) {
    actions.add(edge.from);
    actions.add(edge.to);
    actions.add(edge.properties?.via);
    actions.add(edge.properties?.origin || items[edge.from]?.origin);
  } else {
    if (id !== subject && item.parent !== subject) actions.add(id);
    if (item.parent) actions.add(item.parent);
    for (const e of rel)
      if (
        e.from === id &&
        [
          "INCLUDES",
          "DEFINES",
          "REQUIRES",
          "BINDS_TO",
          "SCOPES",
          "SPECIALIZES",
        ].includes(e.type)
      )
        actions.add(e.to);
    for (const e of rel) {
      if (e.type === "BINDS_TO" && e.from === id && e.properties?.origin)
        actions.add(e.properties.origin);
    }
    if (item.origin) actions.add(item.origin);
  }
  function link(key: string, note?: string) {
    return (
      <a className="ex-more" href={entityPath(key)}>
        <span>
          {note ? (
            <small>{note}</small>
          ) : items[key]?.kind === "Binding" ? (
            "Inspect binding · "
          ) : (
            "Open "
          )}
          {nameOf(key)}
          {items[key]?.version ? " · v" + items[key].version : ""}
        </span>
        <ChevronRight />
      </a>
    );
  }
  return (
    <aside className="ex-side">
      <div className="ex-sub">
        <div className="ex-label">Inspector</div>
        <button onClick={close} aria-label="Close inspector">
          <X />
        </button>
      </div>
      <h2>{edge?.type || item.name}</h2>
      <div className="ins-kind">
        {edge
          ? nameOf(edge.from) + " → " + nameOf(edge.to)
          : item.kind + (item.version ? " · v" + item.version : " · Current")}
      </div>
      {edge && (
        <p className="ins-trace">
          {edge.type === "BINDS_TO" && edge.properties?.access === "ingress"
            ? "The API selects the gateway. Requests enter from the gateway."
            : edge.properties?.derived
              ? "Derived from the logical architecture"
              : edge.properties?.purpose === "fulfillment"
                ? "Provider selected by the Contract"
                : edge.type === "BINDS_TO"
                  ? "Binding selected by the Contract"
                  : "Declared on the source record"}
        </p>
      )}
      {!edge && (
        <div className="ex-ins-tabs">
          {["Definition", "Effective", "Record", "Relationships"].map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => set(t)}>
              {t}
            </button>
          ))}
        </div>
      )}
      {tab === "Relationships" && !edge ? (
        <div className="ins-rel">
          {rel.length
            ? rel.map((e, i) => (
                <div key={i}>
                  {link(
                    e.from === id ? e.to : e.from,
                    (e.from === id ? "→ " : "← ") + e.type,
                  )}
                  {e.properties && (
                    <details>
                      <summary>Evidence</summary>
                      <pre>{stringify(e.properties)}</pre>
                    </details>
                  )}
                </div>
              ))
            : "No relationships declared."}
        </div>
      ) : (
        <pre>
          {stringify(definition)
            .split("\n")
            .map((l, i) => {
              const n = l.indexOf(":") + 1;
              return (
                <div key={i}>
                  <b>{l.slice(0, n)}</b>
                  {l.slice(n)}
                </div>
              );
            })}
        </pre>
      )}
      {tab === "Record" &&
        !edge &&
        !item.version &&
        item.kind !== "Binding" &&
        item.kind !== "Component" && <Metadata key={item.key} item={item} />}
      <div className="ins-actions">
        {[...actions]
          .filter((k) => items[k] && k !== subject)
          .map((k) => (
            <div key={k}>{link(k)}</div>
          ))}
      </div>
    </aside>
  );
}
function Metadata({ item }: { item: Item }) {
  const [error, fail] = useState(""),
    [saving, save] = useState(false);
  return (
    <details className="edit-details">
      <summary>Edit metadata</summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const metadata = Object.fromEntries(new FormData(e.currentTarget));
          save(true);
          try {
            const response = await fetch(
              "/api/entities/" + item.key + "/metadata",
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  expected: decisionData.sequence,
                  metadata,
                }),
              },
            );
            if (!response.ok) throw new Error((await response.json()).error);
            location.reload();
          } catch (err) {
            fail(String(err));
            save(false);
          }
        }}
      >
        <label>
          Owner
          <input name="owner" defaultValue={item.metadata?.owner || ""} />
        </label>
        <label>
          Description
          <textarea
            name="description"
            defaultValue={item.metadata?.description || ""}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={saving}>Save metadata</button>
      </form>
    </details>
  );
}
