import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { workspaceFields, workspaceNames, workspaceRef } from "./RecordedWorkspace";
import { items } from "./start";
import { readWork, statuses, type Kind, type Work, type Workspace } from "./work";

const classifications = [
  "Product", "Architecture", "Engineering", "Defect", "Agent",
  "Skill", "Orchestration", "Evaluation", "Memory",
].map((name) => "class:" + name);

const fields = {
  title: "Title", status: "Status", priority: "Priority", team: "Team",
  owner: "Owner", description: "Description", criteria: "Acceptance criteria",
  nextAction: "Next action", blocker: "Blocker", evidence: "Evidence",
  refs: "References", dependsOn: "Depends on", links: "Linked tasks",
};

export type Edit = { kind: Kind; item?: Work };

export function WorkEditor({
  edit, data, close, saved,
}: {
  edit: Edit;
  data: Workspace;
  close: () => void;
  saved: (work: Workspace, id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [base, setBase] = useState(edit.item);
  const [draft, setDraft] = useState<Work>(() => base ?? ({
    id: "", version: 0, title: "", team: "Architecture", owner: "",
    status: edit.kind === "task" ? "Backlog" : "Ready", priority: "Normal",
    description: "", criteria: "", evidence: "", nextAction: "", blocker: "",
    refs: [], dependsOn: [], links: [],
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState<Work>();
  const previous = useRef({ body: "", id: "" });
  const objective = edit.kind === "objective";
  const title = (base ? "Edit " : "New ") + edit.kind;
  // Close while still mounted so the dialog can restore focus to its opener.
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  function change<K extends keyof Work>(key: K, value: Work[K]) {
    setDraft((old) => ({ ...old, [key]: value }));
  }
  function edits(item: Work) {
    return (Object.keys(fields) as (keyof typeof fields)[])
      .filter((key) => key !== (objective ? "dependsOn" : "links"))
      .filter((key) => JSON.stringify(base?.[key]) !== JSON.stringify(item[key]));
  }
  const changed = edits(draft);
  const patch = Object.fromEntries(changed.map((key) => [key, draft[key]]));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (conflict || busy) return;
    setBusy(true);
    setError("");
    const command = {
      kind: edit.kind, actor: "Explorer", expected: base?.version ?? 0,
      item: { id: base?.id, ...patch },
    };
    const body = JSON.stringify(command);
    try {
      if (body !== previous.current.body) {
        previous.current = { body, id: "explorer-" + crypto.getRandomValues(new Uint32Array(4)).join("-") };
      }
      const requestId = previous.current.id;
      const response = await fetch("/api/work", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...command, requestId }),
      });
      const result = await response.json();
      if (response.status === 409 && base) {
        const now = await readWork();
        const latest = (objective ? now.objectives : now.tasks).find((i) => i.id === base.id);
        if (latest && latest.version !== base.version) {
          setConflict(latest);
          dialog.current?.scrollTo(0, 0);
          return;
        }
      }
      if (!response.ok) throw Error(result.error || "Could not save changes.");
      const work: Workspace = result;
      const entry = work.activity.find((a) => a.requestId === requestId);
      if (!entry) throw Error("Save unconfirmed. Retry to check the result.");
      saved(work, entry.item.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const targets = objective ? draft.links.map((link) => link.taskId) : draft.dependsOn;
  const remove = (id: string) => objective
    ? change("links", draft.links.filter((link) => link.taskId !== id))
    : change("dependsOn", targets.filter((key) => key !== id));
  return (
    <dialog className="work-editor" ref={dialog} aria-label={title}
      onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
      <form onSubmit={submit}>
        <header>
          <h2>{title}</h2>
          <button type="button" disabled={busy} onClick={close} aria-label="Close editor"><X /></button>
        </header>
        {conflict && (
          <div className="work-conflict" role="alert">
            <strong>Version {conflict.version} was saved while you were editing.</strong>
            <p>Review the saved changes before applying your draft.</p>
            {edits(conflict).map((key) => {
              const value = conflict[key];
              return <p key={key}>
                <b>{fields[key]}</b> · {Array.isArray(value) ? value.map((v) =>
                  typeof v === "string" ? v : v.taskId + " v" + v.version).join(", ") || "None"
                  : value || "Cleared"}
                {changed.includes(key) && <strong> · {key === "refs" ? "Reference edits will be combined" : "Your draft replaces this value"}</strong>}
              </p>;
            })}
            <button type="button" onClick={() => {
              // Reapply the draft's reference edits without dropping another editor's additions.
              const refs = conflict.refs.filter((key) => !base?.refs.includes(key) || draft.refs.includes(key));
              const added = draft.refs.filter((key) => !base?.refs.includes(key) && !refs.includes(key));
              setDraft({ ...conflict, ...patch, refs: [...refs, ...added] });
              setBase(conflict);
              setConflict(undefined);
            }}>Apply draft to latest version</button>
          </div>
        )}
        <fieldset disabled={busy || !!conflict}>
          <label className="work-full">Title
            <input autoFocus required value={draft.title} onChange={(e) => change("title", e.target.value)} />
          </label>
          <label>Team
            <select value={draft.team} onChange={(e) => change("team", e.target.value)}>
              <option>Architecture</option><option>Development</option>
            </select>
          </label>
          <label>Owner
            <input value={draft.owner} placeholder="Unassigned" list="work-owners" onChange={(e) => change("owner", e.target.value)} />
            <datalist id="work-owners">
              {["orchestrator", "product", "discovery", "modeler", "migration", "engineer", "frontend", "walkthrough", "challenger"].map((name) =>
                <option key={name} value={"atlas_" + name} />)}
            </datalist>
          </label>
          <label>Status
            <select value={draft.status} onChange={(e) => change("status", e.target.value)}>
              {statuses.map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <label>Priority
            <select value={draft.priority} onChange={(e) => change("priority", e.target.value)}>
              <option>Low</option><option>Normal</option><option>High</option>
            </select>
          </label>
          {!objective && <fieldset className="work-full work-classes">
            <legend>Classifications</legend>
            {classifications.map((key) =>
              <label key={key}>
                <input type="checkbox" checked={draft.refs.includes(key)}
                  onChange={(e) => change("refs", e.target.checked
                    ? [...draft.refs, key] : draft.refs.filter((ref) => ref !== key))} />
                {key.slice("class:".length)}
              </label>)}
          </fieldset>}
          {!objective && <fieldset className="work-full work-checkout">
            <legend>Recorded workspace</legend>
            <small className="work-full">One name per line. Editing these references leaves Git unchanged.</small>
            {workspaceFields.map(({ prefix, label }) => (
              <label key={prefix}>{label}
                <textarea rows={2} spellCheck={false} key={base?.version}
                  defaultValue={workspaceNames(draft.refs, prefix).join("\n")}
                  onChange={(e) => {
                    const names = e.target.value.split("\n").map((line) => line.trim()).filter(Boolean);
                    change("refs", [
                      ...draft.refs.filter((key) => !key.startsWith(prefix)),
                      ...Array.from(new Set(names), (name) => prefix + name),
                    ]);
                  }} />
              </label>
            ))}
          </fieldset>}
          <label className="work-full">Description
            <textarea value={draft.description} onChange={(e) => change("description", e.target.value)} />
          </label>
          <label className="work-full">Acceptance criteria
            <textarea required={draft.status === "Done"} value={draft.criteria} onChange={(e) => change("criteria", e.target.value)} />
          </label>
          <label>Next action
            <input value={draft.nextAction} onChange={(e) => change("nextAction", e.target.value)} />
          </label>
          <label>Blocker
            <input required={draft.status === "Blocked"} value={draft.blocker} onChange={(e) => change("blocker", e.target.value)} />
          </label>
          <label className="work-full">Evidence
            <textarea required={draft.status === "Done"} value={draft.evidence} onChange={(e) => change("evidence", e.target.value)} />
          </label>
          <label className="work-full">{objective ? fields.links : fields.dependsOn}
            <select value="" onChange={(e) => {
              const id = e.target.value;
              const task = data.tasks.find((t) => t.id === id);
              if (!task) return;
              if (objective) change("links", [...draft.links, { taskId: id, version: task.version }]);
              else change("dependsOn", [...targets, id]);
            }}>
              <option value="">Select a task…</option>
              {data.tasks.filter((t) => t.id !== draft.id && !targets.includes(t.id)).map((t) =>
                <option key={t.id} value={t.id}>{t.id} · {t.title}</option>)}
            </select>
          </label>
          {targets.map((id, i) => {
            const current = data.tasks.find((t) => t.id === id);
            return (
              <div key={id} className="work-full work-tag">
                {id} · {current?.title} {objective && "· v" + draft.links[i].version}
                {objective && current && current.version > draft.links[i].version &&
                  <button type="button" onClick={() => change("links", draft.links.map((link) =>
                    link.taskId === id ? { taskId: id, version: current.version } : link))}>Use v{current.version}</button>}
                <button type="button" aria-label={"Remove " + id} onClick={() => remove(id)}><X /></button>
              </div>
            );
          })}
          <label className="work-full">Catalog references
            <select value="" onChange={(e) => change("refs", [...draft.refs, e.target.value])}>
              <option value="" disabled>Select a record…</option>
              {Object.values(items).filter((r) => !draft.refs.includes(r.key)).map((r) =>
                <option key={r.key} value={r.key}>{r.name} · {r.key}</option>)}
            </select>
          </label>
          {draft.refs.filter((key) => objective || (!classifications.includes(key) && !workspaceRef(key))).map((key) =>
            <div className="work-full work-tag" key={key}>{key}
              <button type="button" aria-label={"Remove " + key} onClick={() => change("refs", draft.refs.filter((k) => k !== key))}><X /></button>
            </div>)}
        </fieldset>
        <footer>
          {error && <span role="alert">{error}</span>}
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className="primary" type="submit" disabled={busy || !!conflict || !changed.length}>
            {busy ? "Saving…" : base ? "Save changes" : "Create " + edit.kind}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
