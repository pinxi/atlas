import { useState } from "react";
import { announceWork, readWork, type Work, type Workspace } from "./work";

const actions = {
  Done: "Mark done",
  Verification: "Move to verification",
  Blocked: "Block",
  "In progress": "Reopen",
};

type Status = keyof typeof actions;

function reviewVersion(item: Work, tasks: Work[]) {
  return [item.version, ...[...item.dependsOn, ...item.links.map((l) => l.taskId)]
    .map((id) => tasks.find((t) => t.id === id)?.version)].join("/");
}

/** Only the open Development item is a target. An answer never supplies an ID or a status. */
export function ChatStatus({ item, work, answer, followUp }: {
  item: Work; work: Workspace; answer: string; followUp?: () => void;
}) {
  const [review, setReview] = useState<{ status: Status; version: string }>();
  const [note, setNote] = useState("");
  const [updates, setUpdates] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const closed = ["Done", "Cancelled"].includes(item.status);
  const labels = { ...actions, "In progress": closed ? "Reopen" : "Resume" };
  const objective = item.id.startsWith("OBJ-");
  const done = review?.status === "Done";
  const block = review?.status === "Blocked";
  const task = (id: string) => work.tasks.find((t) => t.id === id);
  const waiting = item.dependsOn.filter((id) => task(id)?.status !== "Done");
  const stale = review && review.version !== reviewVersion(item, work.tasks);
  const missing = done && (!item.criteria.trim() || !(item.evidence.trim() || note.trim()) || waiting.length > 0);

  function begin(status: Status) {
    setReview({ status, version: reviewVersion(item, work.tasks) });
    setNote("");
    setUpdates([]);
    setMessage("");
  }

  async function save() {
    if (!review || busy || stale || missing || (block && !note.trim())) return;
    setBusy(true);
    setMessage("");
    try {
      // Never adopt the server's "latest" implicitly. Only pin revisions the user saw.
      const latest = await readWork();
      const current = (objective ? latest.objectives : latest.tasks).find((w) => w.id === item.id);
      if (!current || review.version !== reviewVersion(current, latest.tasks)) {
        announceWork(latest);
        setReview(undefined);
        setMessage("The work changed. Review the latest version before saving.");
        return;
      }
      const patch: Partial<Work> = { id: item.id, status: review.status, blocker: block ? note.trim() : "" };
      if (done) {
        patch.nextAction = "";
        if (note.trim()) patch.evidence = [item.evidence, note.trim()].filter(Boolean).join("\n\n");
        if (updates.length) patch.links = item.links.map((l) =>
          updates.includes(l.taskId) ? { ...l, version: task(l.taskId)!.version } : l);
      }
      const response = await fetch("/api/work", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: "chat-status-" + crypto.getRandomValues(new Uint32Array(4)).join("-"), actor: "Explorer", kind: objective ? "objective" : "task",
          expected: item.version, summary: "Changed status to " + review.status + " in Chat", item: patch,
        }),
      });
      if (response.status === 409) {
        announceWork();
        setReview(undefined);
        setMessage("The work changed. Review the latest version before saving.");
        return;
      }
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error || "Unable to save the status.");
        return;
      }
      announceWork(result);
      setReview(undefined);
      setMessage(item.id + " moved to " + review.status + ".");
    } catch {
      announceWork();
      setMessage("Could not confirm the change. Check the latest status before retrying.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="chat-card chat-status" aria-label={"Actions for " + item.id}>
      <div className="chat-row">
        <strong>{item.id} · v{item.version}</strong>
        <span className="work-state" data-status={item.status}>{item.status}</span>
      </div>
      {message && <p role="status">{message}</p>}
      {!review ? (
        <div className="chat-row chat-actions">
          {(Object.keys(actions) as Status[]).filter((status) => closed ? status === "In progress"
            : status !== item.status && (status !== "In progress" || item.status === "Blocked")).map((status) => (
              <button key={status} className={status === "Done" ? "primary" : ""} onClick={() => begin(status)}>
                {labels[status]}
              </button>
            ))}
          {followUp && <button onClick={followUp}>Draft follow-up</button>}
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); save(); }}>
          <p><strong>{item.title}</strong></p>
          {stale ? <p role="alert">The work changed. Cancel and review the latest version.</p> : <>
            {done && <>
              <p className="chat-lines">{item.criteria || "Add acceptance criteria in Tasks before closing."}</p>
              {waiting.length > 0 && <p>Waiting on {waiting.join(", ")}.</p>}
              {item.links.map(({ taskId, version }) => {
                const live = task(taskId);
                return <div className="chat-link-review" key={taskId}>
                  <strong>{taskId}</strong> · {live?.status || "Unavailable"} · {live?.title}
                  {live && live.version !== version && <>
                    <label><input type="checkbox" checked={updates.includes(taskId)} disabled={busy}
                      onChange={(e) => setUpdates(e.target.checked ? [...updates, taskId] : updates.filter((id) => id !== taskId))} />
                      Update {taskId} from v{version} to v{live.version}</label>
                    <details><summary>Review v{live.version} evidence</summary>
                      <p className="chat-lines">{live.evidence || "No evidence recorded."}</p>
                    </details>
                  </>}
                </div>;
              })}
              {item.evidence && <details><summary>Recorded evidence</summary><p className="chat-lines">{item.evidence}</p></details>}
              {item.nextAction && <small>Closing clears the next action.</small>}
            </>}
            {(done || block) && <label>{block ? "Reason for blocking" : item.evidence.trim() ? "Additional evidence (optional)" : "Evidence"}
              <textarea rows={3} autoFocus disabled={busy} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>}
            {done && answer && !note && !item.evidence.includes(answer) && (
              <div className="chat-row"><button type="button" disabled={busy} onClick={() => setNote(answer)}>
                Use last answer as evidence
              </button></div>
            )}
            {review.status === "In progress" && <small>This moves the ticket to In progress.</small>}
            {item.blocker && <small>This clears the blocker.</small>}
          </>}
          <div className="chat-row chat-actions">
            <button type="submit" className="primary" disabled={busy || stale || missing || (block && !note.trim())}>
              {busy ? "Saving…" : updates.length ? "Update references & mark done" : labels[review.status] + " · " + item.id}
            </button>
            <button type="button" disabled={busy} onClick={() => { setReview(undefined); setMessage(""); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
