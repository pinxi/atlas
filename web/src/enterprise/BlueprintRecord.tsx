import { useState, type FormEvent } from "react";
import type { Choice } from "./orders-model";
import "./record.css";

export function approvalLabel(bp: Choice) {
  const last = [...(bp.metadata?.reviews || [])]
    .reverse()
    .find((r) => r.domain === "Architecture");
  if (
    last?.specificationDigest &&
    last.specificationDigest !== bp.metadata?.digest
  )
    return "Specification changed";
  if (
    last?.status === "Approved" &&
    last.reviewBy &&
    last.reviewBy < new Date().toISOString().slice(0, 10)
  )
    return "Expired";
  return last
    ? last.status + (last.example ? " (example)" : "")
    : "Not reviewed";
}

export function BlueprintRecord({
  id,
  bp,
  refresh,
}: {
  id: string;
  bp: Choice;
  refresh: () => void;
}) {
  const [editing, edit] = useState(false);
  const [saving, save] = useState(false);
  const [error, fail] = useState("");
  const [saved, confirm] = useState(false);
  const data = bp.metadata;
  if (!data) return <p>No metadata recorded for this version.</p>;
  const { reviews } = data;
  const latest = [...reviews]
    .reverse()
    .find((r) => r.domain === "Architecture");
  const today = new Date().toISOString().slice(0, 10);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    const payload = {
      ...Object.fromEntries(new FormData(e.currentTarget)),
      version: bp.version,
      expectedCount: reviews.length,
    };
    save(true);
    fail("");
    try {
      const response = await fetch(
        "/api/blueprints/" + encodeURIComponent(id) + "/reviews",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        fail(result.error);
        return;
      }
      bp.metadata = result;
      refresh();
      edit(false);
      confirm(true);
    } catch {
      fail("Could not confirm the save. Reload to check the review history.");
    } finally {
      save(false);
    }
  }
  return (
    <div className="bp-record">
      <section>
        <header>
          <h2>Approval history</h2>
          {!editing && (
            <button
              onClick={() => {
                edit(true);
                confirm(false);
                fail("");
              }}
            >
              Record review
            </button>
          )}
        </header>
        <p>
          External decisions for {bp.name} v{bp.version} across all platform
          snapshots. Recording a review does not authorize deployment.
        </p>
        {saved && <p role="status">Review recorded.</p>}
        {editing && (
          <form onSubmit={submit}>
            <label>
              Review status
              <select name="status" required defaultValue="">
                <option value="" disabled>
                  Select status
                </option>
                {["In review", "Approved", "Rejected", "Withdrawn"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Reviewer or board
              <input name="actor" required maxLength={120} />
            </label>
            <label>
              Effective date
              <input
                type="date"
                name="effectiveOn"
                required
                defaultValue={today}
                min={latest?.effectiveOn}
                max={today}
              />
            </label>
            <label>
              Next review (optional)
              <input type="date" name="reviewBy" />
            </label>
            <label className="wide">
              Decision reference
              <input name="reference" required maxLength={160} />
            </label>
            <label className="wide">
              Decision notes
              <textarea name="notes" required maxLength={1200} rows={3} />
            </label>
            {error && (
              <span className="wide" role="alert">
                {error}
              </span>
            )}
            <footer className="wide">
              <button
                type="button"
                disabled={saving}
                onClick={() => edit(false)}
              >
                Cancel
              </button>
              <button disabled={saving} type="submit">
                {saving ? "Saving…" : "Save review"}
              </button>
            </footer>
          </form>
        )}
        {!reviews.length && <p>No reviews recorded for this version.</p>}
        {[...reviews].reverse().map((r, i) => (
          <article key={r.recordedAt}>
            <header>
              <b>
                {r.status}
                {r.example ? " (example)" : ""}
              </b>
              <span>Effective {r.effectiveOn}</span>
            </header>
            <dl>
              <dt>Reviewer</dt>
              <dd>{r.actor}</dd>
              <dt>Reference</dt>
              <dd>{r.reference}</dd>
              <dt>Notes</dt>
              <dd>{r.notes}</dd>
              {r.reviewBy && (
                <>
                  <dt>Next review</dt>
                  <dd>
                    {r.reviewBy}
                    {!i && r.reviewBy < today ? " · Overdue" : ""}
                  </dd>
                </>
              )}
              <dt>Recorded</dt>
              <dd>
                {new Date(r.recordedAt)
                  .toISOString()
                  .slice(0, 19)
                  .replace("T", " ")}{" "}
                UTC
              </dd>
            </dl>
          </article>
        ))}
      </section>
    </div>
  );
}
