import { useRef, useState, type ReactNode } from "react";

export type Filters = { query: string; team: string; owner: string; priority: string; status: string };
type Options = { owners: string[]; statuses: string[]; priorities: string[] };
const example = "Show blocked high-priority Development tasks";

// Only describe list filters. Never send a backlog request to a work-creating helper.
function proposal(request: string, { owners, statuses, priorities }: Options): Filters | undefined {
  let words = request.trim().replace(/[?.]$/, "");
  const about = words.match(/\b(?:about|containing|matching|text:)\s+(.+)$/i);
  const query = about?.[1].replace(/^the\s+/i, "").replace(/^"(.+)"$/, "$1") || "";
  if (about) words = words.slice(0, about.index);
  const owned = words.match(/\b(?:owned by|assigned to|owner:)\s+(.+)$/i);
  const owner = owners.find((name) => name.toLowerCase() === owned?.[1].trim().toLowerCase());
  if (owned && !owner) return;
  if (owned) words = words.slice(0, owned.index);
  function take(values: string[]) {
    for (const value of values) {
      const pattern = new RegExp("\\b" + value + "\\b", "i");
      if (pattern.test(words)) {
        words = words.replace(pattern, " ");
        return value;
      }
    }
    return "";
  }
  const team = take(["Architecture", "Development"]);
  const priority = take(priorities);
  const status = take(statuses);
  if (words.replace(/\b(show|find|filter|list|me|all|tasks?|priority|in|and|the|with|team|status)\b/gi, "").replace(/[\s,-]/g, "")) return;
  if (query || team || priority || status || owner || /\ball tasks\b/i.test(request))
    return { query, team, priority, status, owner: owner || "" };
}

export function BacklogChat(props: Options & {
  current: Filters; undo?: Filters; count: (filters: Filters) => number;
  fields: (filters: Filters, change: (patch: Partial<Filters>) => void, preview: boolean) => ReactNode;
  apply: (filters: Filters) => void; restore: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState<Filters>();
  const [error, setError] = useState("");
  const [request, setRequest] = useState("");
  const matches = props.count(draft || props.current);
  function preview(text: string) {
    const next = proposal(text, props);
    setRequest(text);
    setDraft(next);
    setError(next ? "" : "Couldn’t interpret those filters. The list is unchanged. Try a status, team, priority, “owned by” or “about”.");
  }
  function finish(action?: () => void) {
    try {
      action?.();
    } catch {
      setError("Couldn’t update the filters. The list is unchanged. Try again.");
      return;
    }
    setDraft(undefined);
    setRequest("");
    setError("");
    field.current?.focus();
  }
  return (
    <div className="chat-entry">
      <div className="chat-card">
        <p>Filter the backlog on this page. No tasks will change.</p>
        <div className="chat-chips">
          {[example, "Find tasks about the journal"].map((text) =>
            <button key={text} onClick={() => preview(text)}>{text}</button>)}
        </div>
        <form className="filter-request" onSubmit={(e) => { e.preventDefault(); preview(request); }}>
          <textarea ref={field} autoFocus rows={2} aria-label="Filter backlog" placeholder="Describe the tasks to show"
            value={request} onChange={(e) => { setRequest(e.target.value); setDraft(undefined); setError(""); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              e.currentTarget.form!.requestSubmit();
            }} />
          <button disabled={!request.trim()}>Preview filters</button>
        </form>
      </div>
      {error && <div className="chat-card work-warning" role="alert">{error}</div>}
      {(draft || props.undo) && <div className="chat-card">
        <strong role="status">{draft ? "Proposed" : "Applied"} · {matches} {matches === 1 ? "task" : "tasks"}</strong>
        {draft && <>
          <p>Applying replaces all five filters.</p>
          {props.fields(draft, (patch) => setDraft({ ...draft, ...patch }), true)}
        </>}
        {!matches && <p>No matches. Clear a condition or try a different search.</p>}
        <div className="chat-row chat-actions">
          {draft ? <>
            <button className="primary" onClick={() => finish(() => props.apply(draft))}>Apply filters</button>
            <button onClick={() => finish()}>Cancel</button>
          </> : <button onClick={() => finish(props.restore)}>Undo</button>}
        </div>
      </div>}
    </div>
  );
}
