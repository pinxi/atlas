import { useState, useEffect, type FormEvent } from "react";
import { decisionData, type Item } from "./start";
import { stringify } from "yaml";
import "./record.css";

export function RecordEditor({ record, view }: { record: Item; view: string }) {
  const data = record.metadata || {};
  const lifecycle = data.lifecycle || record.lifecycle;
  const definition = stringify(record.specification);
  const [saved] = useState(
    () => history.state?.savedRecord === record.key && history.state.savedField,
  );
  useEffect(() => {
    if (saved) {
      const { savedRecord, savedField, ...state } = history.state;
      history.replaceState(state, "");
    }
  }, [saved]);
  const [editing, edit] = useState(false);
  const [saving, save] = useState(false);
  const [error, fail] = useState("");
  const [yaml, change] = useState(definition);
  const [preview, setPreview] = useState("");
  async function submit(
    e: FormEvent<HTMLFormElement>,
    action: "metadata" | "specification" | "validate",
  ) {
    e.preventDefault();
    if (saving) return;
    save(true);
    fail("");
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const payload = action === "metadata" ? { metadata: fields } : { yaml };
    try {
      const response = await fetch(
        "/api/entities/" + record.key + "/" + action,
        {
          method:
            action === "metadata"
              ? "PATCH"
              : action === "specification"
                ? "PUT"
                : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expected: decisionData.sequence, ...payload }),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        fail(result.error || "Unable to save this version.");
        return;
      }
      if (action === "validate") {
        setPreview(
          stringify(result.effective || result.specification || result),
        );
        return;
      }
      // Refresh the inspector, inherited definitions and Contract paths together.
      history.replaceState(
        { ...history.state, savedRecord: record.key, savedField: action },
        "",
      );
      location.reload();
    } catch {
      fail("Could not confirm the change. Reload to check this revision.");
    } finally {
      save(false);
    }
  }
  const problem = error && (
    <p role="alert" className="wide">
      {error}
    </p>
  );
  if (view === "overview")
    return (
      <div className="bp-record">
        <section>
          {saved === "metadata" && <p role="status">Metadata saved.</p>}
          <header>
            <h2>{data.owner || "Blueprint details"}</h2>
            {!editing && (
              <button onClick={() => edit(true)}>Edit metadata</button>
            )}
          </header>
          {editing ? (
            <form onSubmit={(e) => submit(e, "metadata")}>
              <label className="wide">
                Owner
                <input name="owner" defaultValue={data.owner} />
              </label>
              <label className="wide">
                Purpose
                <textarea name="purpose" defaultValue={data.purpose} />
              </label>
              <label className="wide">
                Guidance
                <textarea name="guidance" defaultValue={data.guidance} />
              </label>
              {problem}
              <footer className="wide">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => edit(false)}
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving}>
                  Save metadata
                </button>
              </footer>
            </form>
          ) : (
            <>
              <p>{data.purpose}</p>
              <p>{data.guidance}</p>
              <small>
                {[
                  data.provider,
                  data.hosting,
                  lifecycle?.status,
                  lifecycle?.support,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </>
          )}
        </section>
      </div>
    );
  if (view === "specification") {
    const draft = lifecycle?.status === "Draft";
    return (
      <div className="bp-record">
        <section>
          {saved === "specification" && (
            <p role="status">Specification saved.</p>
          )}
          <h2>Authored specification</h2>
          {draft ? (
            <form
              onSubmit={(e) =>
                submit(
                  e,
                  (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                    "value",
                  ) === "save"
                    ? "specification"
                    : "validate",
                )
              }
            >
              <label className="wide">
                {record.kind} specification
                <textarea
                  rows={18}
                  name="yaml"
                  value={yaml}
                  spellCheck={false}
                  onChange={(e) => {
                    change(e.target.value);
                    setPreview("");
                    fail("");
                  }}
                  disabled={saving}
                />
              </label>
              {problem}
              <footer className="wide">
                <button type="submit" disabled={saving}>
                  Validate &amp; preview
                </button>
                <button
                  type="submit"
                  value="save"
                  disabled={saving || !preview || yaml === definition}
                >
                  Save specification
                </button>
              </footer>
              {preview && (
                <div className="wide">
                  <h2>Effective preview</h2>
                  <pre>{preview}</pre>
                </div>
              )}
            </form>
          ) : (
            <>
              <p>Only draft revisions can be edited.</p>
              <pre>{yaml}</pre>
            </>
          )}
        </section>
      </div>
    );
  }
  return null;
}
