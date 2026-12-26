import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function Perspectives({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(false);
  const [right, setRight] = useState(false);
  useLayoutEffect(() => {
    const el = bar.current!;
    const sync = () => {
      setLeft(el.scrollLeft > 1);
      setRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
    };
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    el.addEventListener("scroll", sync);
    el.querySelector("[aria-current=page]")?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    sync();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, [children]);
  return (
    <div className="perspective-strip">
      {left && (
        <button
          aria-label="Earlier perspectives"
          onClick={() => bar.current?.scrollBy({ left: -220 })}
        >
          <ChevronLeft />
        </button>
      )}
      <div
        ref={bar}
        role="navigation"
        className="perspectives"
        aria-label="Perspectives"
        onKeyDown={(ev) => {
          if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
          ev.preventDefault();
          const item = ev.target as HTMLElement;
          const next =
            ev.key === "ArrowLeft"
              ? item.previousElementSibling
              : item.nextElementSibling;
          if (next instanceof HTMLElement) next.focus();
        }}
      >
        {children}
      </div>
      {right && (
        <button
          aria-label="More perspectives"
          onClick={() => bar.current?.scrollBy({ left: 220 })}
        >
          <ChevronRight />
        </button>
      )}
    </div>
  );
}
