import type { Workspace } from "./workspace";
import type { Entity } from "./Entity";
export let technologyRecords: Entity[];
export let workspace: Workspace;
async function start() {
  const root = document.getElementById("root")!;
  root.textContent = "Loading Enterprise Explorer…";
  try {
    const [response, records] = await Promise.all([
      fetch("/api/explorer"),
      fetch("/api/entities"),
    ]);
    if (!records.ok) throw Error("Catalog unavailable");
    technologyRecords = ((await records.json()) as Entity[]).filter((e) =>
      ["Capability", "Product"].includes(e.kind),
    );
    if (!response.ok) throw Error("Explorer unavailable");
    workspace = await response.json();
    await import("./Explorer");
  } catch (error) {
    console.error(error);
    root.innerHTML =
      "<p>Could not load Enterprise Explorer. <button>Retry</button></p>";
    root.querySelector("button")!.onclick = () => location.reload();
  }
}
start();
