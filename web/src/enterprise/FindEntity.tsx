import { useEffect, useRef, useState } from "react";
import { Search, X, Database } from "lucide-react";
import { directory, listRows, searchSections } from "./Directory";
import { decisionData } from "./start";
import { entityPath } from "./entity-path";

export function FindEntity({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [term, setTerm] = useState("");
  const [cursor, select] = useState(0);
  const [all, scope] = useState(false);
  const normalize = (text: string) =>
    text
      .toLowerCase()
      .replace(/[\s._/-]+/g, " ")
      .trim();
  const query = normalize(term);
  const catalogRecords = decisionData.records;
  const current = new Set(
    catalogRecords
      .filter((r) => r.lifecycle?.current || !r.version)
      .map((r) => r.key),
  );
  const matches = (...fields: (string | undefined)[]) =>
    fields.some((field) => field && normalize(field).includes(query));
  const results = all
    ? catalogRecords
        .filter((e) => matches(e.name, e.id, e.metadata?.key, e.key))
        .map((e) => {
          const key = e.key;
          return {
            group: e.kind,
            name: e.name,
            icon: Database,
            scope: key,
            href: entityPath(key),
            current: current.has(key),
          };
        })
    : searchSections.flatMap(([, ...items]) =>
        items.flatMap(([title, icon]) => {
          if (!query)
            return [
              {
                group: "Directories",
                name: title,
                icon,
                current: false,
                scope: "",
                href: directory(title),
              },
            ];
          return listRows(title)
            .filter((row) =>
              matches(
                row.name,
                row.scope,
                row.detail,
                row.identity,
                row.href.split("/").slice(2).join("/"),
              ),
            )
            .map((row) => ({
              group: title,
              current: current.has(row.identity),
              name: row.name,
              icon,
              scope: [row.scope, row.detail].filter(Boolean).join(" · "),
              href: row.href,
            }));
        }),
      );
  if (query)
    results.sort(
      (a, b) =>
        Number(normalize(b.name) === query) -
          Number(normalize(a.name) === query) ||
        Number(b.current) - Number(a.current) ||
        a.group.localeCompare(b.group) ||
        a.name.localeCompare(b.name),
    );
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    el.querySelector("input")?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    dialog.current
      ?.querySelector("#match-" + cursor)
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor, term]);
  return (
    <dialog
      className="entity-find"
      ref={dialog}
      aria-label="Find an entity"
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div>
        <Search />
        <input
          type="search"
          role="combobox"
          aria-label="Search all entities"
          aria-controls="matches"
          aria-expanded={true}
          aria-activedescendant={
            results[cursor] ? "match-" + cursor : undefined
          }
          value={term}
          placeholder="Find an entity…"
          onChange={(e) => {
            setTerm(e.target.value);
            select(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              close();
            }
            if (!results.length) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              select(
                (cursor + (e.key === "ArrowDown" ? 1 : -1) + results.length) %
                  results.length,
              );
            }
            if (e.key === "Enter") {
              e.preventDefault();
              location.hash = results[cursor].href;
              close();
            }
          }}
        />
        <button aria-label="Close search" onClick={close}>
          <X />
        </button>
      </div>
      <button
        type="button"
        aria-pressed={all}
        onClick={() => {
          scope(!all);
          select(0);
          dialog.current?.querySelector("input")?.focus();
        }}
      >
        {all ? "Return to current selections" : "Search entire catalog"}
      </button>
      <section id="matches" role="listbox" aria-label="Search results">
        {!results.length && (
          <p>No matches in {all ? "the catalog" : "the current selections"}.</p>
        )}
        {results.map(({ group, name, scope, href, icon: I }, i) => (
          <div key={group + href + name}>
            {group !== results[i - 1]?.group && (
              <div className="ex-label">{group}</div>
            )}
            <a
              id={"match-" + i}
              role="option"
              aria-selected={cursor === i}
              tabIndex={-1}
              href={href}
              onClick={close}
            >
              <I />
              <span>
                {name}
                <small>{scope}</small>
              </span>
            </a>
          </div>
        ))}
      </section>
      <footer>↑ ↓ Navigate　 Enter Open　 Esc Close</footer>
    </dialog>
  );
}
