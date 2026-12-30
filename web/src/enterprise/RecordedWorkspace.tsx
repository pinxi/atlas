import { useState } from "react";
import { Copy, Folder, GitBranch } from "lucide-react";

export const workspaceFields = [
  { prefix: "branch:", label: "Branch", Icon: GitBranch },
  { prefix: "worktree:", label: "Worktree", Icon: Folder },
];

export const workspaceRef = (key: string) => workspaceFields.some(({ prefix }) => key.startsWith(prefix));

export function workspaceNames(refs: string[], prefix: string) {
  return [...new Set(refs.filter((ref) => ref.startsWith(prefix))
    .map((ref) => ref.slice(prefix.length).trim()).filter(Boolean))];
}

export function WorkspaceSummary({ refs }: { refs: string[] }) {
  const groups = workspaceFields.map(({ prefix, label, Icon }) => {
    const names = workspaceNames(refs, prefix);
    if (!names.length) return null;
    return <span key={prefix} title={"Recorded " + label.toLowerCase() + " · " + names.join(", ")}>
      <Icon aria-hidden="true" /><span>{label}{names.length > 1 && " (" + names.length + ")"} · {names.join(", ")}</span>
    </span>;
  });
  return <small className="workspace-summary">{groups.some(Boolean) ? groups : "No workspace recorded"}</small>;
}

export function RecordedWorkspace({ id, refs }: { id: string; refs: string[] }) {
  const [feedback, setFeedback] = useState("");
  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(label + " copied");
    } catch {
      setFeedback("Clipboard unavailable. Select the text to copy it.");
    }
  }
  return <section className="workspace-detail" aria-label="Recorded workspace">
    <h3>Recorded workspace</h3>
    <small>Saved on this task · Git status unverified</small>
    {[
      { label: "Task ID", names: [id] },
      ...workspaceFields.map(({ prefix, label }) => ({ label, names: workspaceNames(refs, prefix) })),
    ].map(({ label, names }) => <div className="workspace-values" key={label}>
      <span>{label}{names.length > 1 && " (" + names.length + ")"}</span>
      <div>{names.length ? names.map((name) => <div key={name}>
        <code>{name}</code>
        <button aria-label={"Copy " + label.toLowerCase() + " " + name}
          title={"Copy " + label.toLowerCase()} onClick={() => copy(label, name)}><Copy /></button>
      </div>) : <small>Not recorded</small>}</div>
    </div>)}
    <small role="status">{feedback}</small>
  </section>;
}
