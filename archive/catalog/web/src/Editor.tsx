import { useState } from "react";
import { type D, pairs, fmt, api, changes } from "./data";
import { X } from "lucide-react";
function reveal(node: HTMLHeadingElement | null) {
  node?.scrollIntoView({ block: "start" });
}
export function Diff({ before, after }: { before: D; after: D }) {
  const rows = changes(before, after);
  return (
    <table>
      <thead>
        <tr>
          <th>Field</th>
          <th>Before</th>
          <th>After</th>
          <th>Change</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={row.status}>
            <td>{row.key}</td>
            <td>{row.before}</td>
            <td>{row.after}</td>
            <td>{row.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function bump(v: string) {
  const m = v.match(/^(\d+)\.(\d+)\.\d+$/);
  return m ? m[1] + "." + (+m[2] + 1) + ".0" : v + "-branch";
}
export default function Editor({
  mode,
  db,
  record,
  expanded,
  seq,
  close,
  saved,
}: {
  mode: string;
  db: D;
  record: D;
  expanded: D;
  seq: number;
  close: () => void;
  saved: (id: string) => void;
}) {
  const [base] = useState({ seq, record, expanded });
  const old = base.record;
  const fresh = mode.startsWith("New");
  const [draft, setDraft] = useState<D>(() =>
    fresh
      ? {
          type: mode[4].toUpperCase() + mode.slice(5),
          logical: "",
          version: "1.0.0",
          label: "",
          owner: old.owner,
          ...(mode === "New variant"
            ? { parent: old.id, defaults: {} }
            : mode === "New blueprint"
              ? { inputs: {}, outputs: {}, components: {} }
              : { role: "proposed", subsystems: {}, bindings: [] }),
        }
      : {
          ...structuredClone(old),
          derivedFrom: old.id,
          version: bump(old.version),
          ...(old.type === "Snapshot" ? { role: "proposed" } : {}),
        },
  );
  const [subs, setSubs] = useState<D>(() =>
    Object.fromEntries(
      pairs(draft.subsystems).map(([k, id]) => [k, structuredClone(db[id])]),
    ),
  );
  const [preview, setPreview] = useState<D>();
  const [err, error] = useState("");
  const [busy, setBusy] = useState(false);
  const [raw, setRaw] = useState<string>();
  const [name, nameSet] = useState("");
  const [component, setComponent] = useState("");
  const [revision, setRevision] = useState(base.seq);
  function update(d: D) {
    setDraft({ ...draft, ...d });
    setPreview(undefined);
    error("");
  }
  function sub(k: string, s: D) {
    setSubs({ ...subs, [k]: s });
    update({});
  }
  const snapshot = draft.type === "Snapshot",
    variant = draft.type === "Variant";
  const records: D[] = [];
  const final: D = { ...draft, id: draft.logical + "@" + draft.version };
  if (snapshot) {
    final.subsystems = {};
    for (const [k, s] of pairs(subs)) {
      if (s.id && fmt(s) === fmt(db[s.id])) final.subsystems[k] = s.id;
      else {
        const logical = s.logical || draft.logical + "/" + k;
        const id = logical + "@" + draft.version;
        records.push({
          ...s,
          ...(s.id ? { derivedFrom: s.id } : {}),
          logical,
          version: draft.version,
          id,
          owner: s.owner || draft.owner,
        });
        final.subsystems[k] = id;
      }
    }
  }
  records.push(final);
  async function submit(save: boolean) {
    setBusy(true);
    error("");
    try {
      const data = await api(save ? "save" : "preview", {
        records,
        seq: revision,
      });
      if (save) saved(final.id);
      else setPreview(data);
    } catch (e) {
      error(String(e));
    } finally {
      setBusy(false);
    }
  }
  function field(
    label: string,
    value: any,
    change: (v: any) => void,
    t = "string",
  ) {
    return (
      <label key={label}>
        {label}
        <input
          type={t === "number" ? "number" : "text"}
          value={value ?? ""}
          onChange={(e) =>
            change(
              e.target.value === ""
                ? undefined
                : t === "number"
                  ? +e.target.value
                  : t === "boolean" &&
                      ["true", "false"].includes(e.target.value)
                    ? e.target.value === "true"
                    : e.target.value,
            )
          }
        />
      </label>
    );
  }
  const variants = Object.values(db).filter((s) => s.type === "Variant");
  function add(k: string, s: D) {
    const instance = prompt("Component key");
    if (instance && variants.length)
      sub(k, {
        ...s,
        instances: {
          ...s.instances,
          [instance]: { variant: variants[0].id, inputs: {} },
        },
      });
  }
  const fields = variant
    ? { ...db[draft.parent]?.inputs, ...draft.inputs }
    : draft.inputs;
  return (
    <div className="scrim">
      <section role="dialog" aria-label={mode}>
        <header>
          <h2>
            {mode} {fresh ? "" : " · " + old.label}
          </h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        <div className="editor" inert={busy}>
          {raw !== undefined ? (
            <>
              <textarea
                aria-label="JSON draft"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
              />
              <button
                onClick={() => {
                  try {
                    const a = JSON.parse(raw);
                    if (!a.record?.type || !a.subsystems)
                      throw Error("Expected record and subsystems");
                    setDraft(a.record);
                    setSubs(a.subsystems);
                    setRaw(undefined);
                    error("");
                  } catch (e) {
                    error(String(e));
                  }
                }}
              >
                Apply JSON
              </button>
              <button onClick={() => setRaw(undefined)}>Cancel JSON</button>
            </>
          ) : (
            <>
              <div className="fields">
                {fresh &&
                  field("Logical ID", draft.logical, (v) =>
                    update({ logical: v || "" }),
                  )}
                {field("Version", draft.version, (v) =>
                  update({ version: v || "" }),
                )}
                {field("Name", draft.label, (v) => update({ label: v }))}
                {field("Owner", draft.owner, (v) => update({ owner: v }))}
                {snapshot &&
                  field("Role", draft.role, (v) => update({ role: v }))}
              </div>
              {variant && <p>Parent · {draft.parent}</p>}
              {!snapshot && (
                <>
                  <h3>Service components</h3>
                  {pairs(draft.components).map(([key, id]) => (
                    <p key={key}>
                      {key} · {id}
                    </p>
                  ))}
                  <input
                    placeholder="Component key"
                    value={component}
                    onChange={(e) => setComponent(e.target.value)}
                  />
                  <select
                    aria-label="Attach service"
                    disabled={!component}
                    value=""
                    onChange={(e) => {
                      update({
                        components: {
                          ...draft.components,
                          [component]: e.target.value,
                        },
                      });
                      setComponent("");
                    }}
                  >
                    <option value="" disabled>
                      Attach service
                    </option>
                    {Object.values(db)
                      .filter((d) => d.type === "Service")
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label} · {d.version}
                        </option>
                      ))}
                  </select>
                  <h3>Defaults</h3>
                </>
              )}
              {!snapshot && (
                <div className="fields">
                  {pairs(fields)
                    .filter(
                      ([k, f]) =>
                        !f.fixed &&
                        !draft.removeInputs?.includes(k) &&
                        ["string", "number", "boolean"].includes(f.type),
                    )
                    .map(([k, f]) =>
                      field(
                        "Default " + k,
                        draft.defaults?.[k] ?? f.default,
                        (v) =>
                          variant
                            ? update({
                                defaults: { ...draft.defaults, [k]: v },
                              })
                            : update({
                                inputs: {
                                  ...fields,
                                  [k]: { ...f, default: v },
                                },
                              }),
                        f.type,
                      ),
                    )}
                </div>
              )}
              {pairs(subs).map(([key, s]) => (
                <article key={key}>
                  <h3>
                    {key} · {s.id || "new"}
                  </h3>
                  {pairs(s.instances).map(([k, i]) => {
                    if (i.existing)
                      return (
                        <p key={k}>
                          {k} · {i.existing}
                        </p>
                      );
                    const change = (v: D) =>
                      sub(key, {
                        ...s,
                        instances: { ...s.instances, [k]: { ...i, ...v } },
                      });
                    const v = db[i.variant];
                    return (
                      <div key={k}>
                        <label>
                          {k} variant
                          <select
                            value={i.variant}
                            onChange={(e) =>
                              change({ variant: e.target.value })
                            }
                          >
                            {variants.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.label} · {a.version} ({a.parent})
                              </option>
                            ))}
                          </select>
                        </label>
                        <div className="fields">
                          {pairs({ ...db[v?.parent]?.inputs, ...v?.inputs })
                            .filter(
                              ([n, f]) =>
                                !f.fixed &&
                                !v?.removeInputs?.includes(n) &&
                                ["string", "boolean", "number"].includes(
                                  f.type,
                                ),
                            )
                            .map(([n, f]) =>
                              field(
                                k +
                                  " " +
                                  n +
                                  " · inherits " +
                                  fmt(v?.defaults?.[n] ?? f.default),
                                i.inputs?.[n],
                                (val) => {
                                  const inputs = { ...i.inputs, [n]: val };
                                  if (val === undefined) delete inputs[n];
                                  change({ inputs });
                                },
                                f.type,
                              ),
                            )}
                        </div>
                      </div>
                    );
                  })}
                  <button onClick={() => add(key, s)}>+ Add instance</button>
                </article>
              ))}
              {snapshot && (
                <>
                  <input
                    placeholder="Subsystem key"
                    value={name}
                    onChange={(e) => nameSet(e.target.value)}
                  />
                  <button
                    disabled={!name || name in subs}
                    onClick={() => {
                      sub(name, {
                        type: "Subsystem",
                        label: name,
                        instances: {},
                      });
                      nameSet("");
                    }}
                  >
                    + Add subsystem
                  </button>
                  <h3>Bindings</h3>
                  {draft.bindings?.map((b: D, i: number) => (
                    <div className="fields" key={i}>
                      {["source", "input", "target", "output"].map((k) =>
                        field(k, b[k], (v) =>
                          update({
                            bindings: draft.bindings.map((a: D, j: number) =>
                              i === j ? { ...b, [k]: v } : a,
                            ),
                          }),
                        ),
                      )}
                      <button
                        onClick={() =>
                          update({
                            bindings: draft.bindings.filter(
                              (_: D, j: number) => i !== j,
                            ),
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() =>
                      update({ bindings: [...(draft.bindings || []), {}] })
                    }
                  >
                    + Add binding
                  </button>
                </>
              )}
              <p>
                <button
                  onClick={() => {
                    setPreview(undefined);
                    setRaw(
                      JSON.stringify(
                        { record: draft, subsystems: subs },
                        null,
                        2,
                      ),
                    );
                  }}
                >
                  Edit full definition as JSON
                </button>
              </p>
              {preview && (
                <>
                  <h3 ref={reveal}>Revision preview</h3>
                  <Diff before={fresh ? {} : base.expanded} after={preview} />
                </>
              )}
            </>
          )}
        </div>
        {err && (
          <p role="alert">
            {err}
            {err.toLowerCase().includes("catalog changed") && (
              <button
                onClick={async () => {
                  const latest = await api("catalog");
                  setRevision(latest.seq);
                  setPreview(undefined);
                  error("");
                }}
              >
                Keep draft and retry against current catalog
              </button>
            )}
          </p>
        )}
        <footer>
          <button
            disabled={busy || raw !== undefined}
            onClick={() => submit(false)}
          >
            Preview changes
          </button>
          <button
            className="primary"
            disabled={busy || !preview}
            onClick={() => submit(true)}
          >
            Save revision
          </button>
        </footer>
      </section>
    </div>
  );
}
