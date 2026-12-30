import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { Badge } from "./ChatPanel";
import { helper, useChat } from "./chat";
import type { Work, Workspace } from "./work";

export type SavedRun = {
  id: string;
  recorder: string;
  client: string;
  agent: string;
  parentRunId: string;
  sessionRef: string;
  workedOn: { id: string; version: number }[];
  status: "Running" | "Finished" | "Failed" | "Stopped";
  startedAt: string;
  result: string;
};
type ItemRuns = { createdFrom: SavedRun | null; runs: SavedRun[] };

const clients: Record<string, string> = { claude: "Claude Code", codex: "Codex" };

function RunRow({ run, item, runs = [], resume }: {
  run: SavedRun; item: Work; runs?: SavedRun[]; resume?: (run: SavedRun) => void;
}) {
  const pin = run.workedOn.find((w) => w.id === item.id);
  const specialists = runs.filter((r) => r.parentRunId === run.id);
  const resumable = run.status === "Finished" && run.client === "claude" && run.recorder === "helper" &&
    !run.parentRunId && run.sessionRef && run.agent === "atlas_orchestrator"; // A code change continues from its own card.
  // Only the helper knows whether its run is still going.
  const unsure = run.status === "Running" && run.recorder === "helper" && helper.state !== "ready";
  return (
    <li>
      <div className="chat-row">
        <strong>{run.agent || (run.parentRunId ? "Unidentified specialist" : "Unidentified agent")}</strong>
        <Badge status={unsure ? "Unknown" : run.status} />
      </div>
      <small>
        {[run.id, clients[run.client] || run.client, new Date(run.startedAt).toLocaleString(),
          pin && "Read " + item.id + " at v" + pin.version].filter(Boolean).join(" · ")}
      </small>
      {run.parentRunId && !runs.some((r) => r.id === run.parentRunId) && <small>Specialist for {run.parentRunId}</small>}
      {run.recorder === "session" && <small>Reported by the session</small>}
      {run.result && <p>{run.result}</p>}
      {resume && resumable && (
        <button aria-label={"Continue chat from " + run.id} onClick={() => resume(run)}>Continue chat</button>
      )}
      {specialists.length > 0 && (
        <ul className="chat-subs" aria-label="Specialists">
          {specialists.map((r) => <RunRow key={r.id} run={r} item={item} runs={runs} />)}
        </ul>
      )}
    </li>
  );
}

/** The saved runs of a task or objective. Read again whenever the page reads its work. */
export function Runs({ item, objective, data, resume }: { item: Work; objective?: string; data: Workspace; resume: (run: SavedRun) => void }) {
  useChat();
  const [found, setFound] = useState<ItemRuns>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const response = await fetch("/api/runs?item=" + encodeURIComponent(item.id), { cache: "no-store", signal: controller.signal });
      const json = response.headers.get("Content-Type")?.startsWith("application/json");
      // An older Atlas has no such address. Its 404 is plain text, while an unknown item gets a JSON error.
      const absent = response.status === 404 && !json;
      const next = absent ? undefined : await response.json();
      if (controller.signal.aborted) return;
      setFound(response.ok ? next : undefined);
      setError(absent || response.ok ? "" : "Unable to load runs. " + (next.error || "Atlas answered " + response.status) + ".");
    })().catch(() => {
      if (!controller.signal.aborted) setError("Unable to load runs. Try refreshing.");
    });
    return () => controller.abort();
  }, [item.id, data]);
  if (!found) return error && <p className="work-warning"><AlertCircle />{error}</p>;
  const { createdFrom, runs } = found;
  const top = runs.filter((run) => !runs.some((r) => r.id === run.parentRunId));
  // The helper records the open item first, followed by its explicit or sole linking objective.
  const parents = data.objectives.filter((o) => o.links.some((link) => link.taskId === item.id));
  const context = objective ?? (parents.length === 1 ? parents[0].id : undefined);
  const rows = (list: SavedRun[]) => (
    <ul>{list.map((run) => <RunRow key={run.id} run={run} item={item} runs={runs}
      resume={run.workedOn[0]?.id === item.id && run.workedOn[1]?.id === context ? resume : undefined} />)}</ul>
  );
  return (
    <section className="work-runs" aria-label="Agent runs">
      {error && <p className="work-warning"><AlertCircle />{error}</p>}
      <h3>Created from</h3>
      {createdFrom ? <ul><RunRow run={createdFrom} item={item} /></ul> : <p>No run recorded</p>}
      <h3>Worked on in</h3>
      {top.length ? rows(top.slice(0, 5)) : <p>No recorded run has worked on this.</p>}
      {top.length > 5 && <details><summary>Earlier runs ({top.length - 5})</summary>{rows(top.slice(5))}</details>}
    </section>
  );
}
