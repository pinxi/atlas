import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { directory, listRows, searchSections } from "./Directory";
import type { Platform } from "./workspace";

export function FindEntity({
  pins,
  close,
}: {
  pins: Record<Platform, string>;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [term, setTerm] = useState("");
  const [cursor, select] = useState(0);
  const query = term.trim().toLowerCase();
  const results = searchSections.flatMap(([, ...items]) =>
    items.flatMap(([title, icon]) => {
      if (!query)
        return [
          {
            group: "Directories",
            name: title,
            icon,
            scope: "",
            href: directory(title),
          },
        ];
      return listRows(title, pins)
        .filter((row) =>
          [row.name, row.scope, row.detail, row.stream, row.product].some(
            (value) => value?.toLowerCase().includes(query),
          ),
        )
        .map((row) => ({
          group: title,
          name: row.name,
          icon,
          scope: [row.product, row.stream, row.scope, row.detail]
            .filter(Boolean)
            .join(" · "),
          href: row.href,
        }));
    }),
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
      <section id="matches" role="listbox" aria-label="Search results">
        {!results.length && <p>No matches in the current snapshots.</p>}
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
