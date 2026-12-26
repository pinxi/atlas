import {
  Box,
  Database,
  Server,
  FileText,
  Workflow,
  Users,
  ShieldCheck,
  Network,
  Package,
  Layers,
  Code2,
} from "lucide-react";
import "./orders.css";

const icons: Record<string, typeof Box> = {
  server: Server,
  database: Database,
  file: FileText,
  component: Box,
  workflow: Workflow,
  team: Users,
  shield: ShieldCheck,
  network: Network,
  core: Code2,
  group: Layers,
  box: Package,
};
export function Icon({ name }: { name: string }) {
  const src = icons[name] ? null : "/icons/" + name + ".svg";
  const I = icons[name] || Box;
  return src ? <img alt="" src={src} /> : <I />;
}
export function yaml(value: unknown, indent = ""): string {
  if (typeof value !== "object" || value === null)
    return typeof value === "string" &&
      /^[\d.]+$|^[@#]|: |[\r\n]|\s#|^(true|false|null)$|^\s|\s$/.test(value)
      ? JSON.stringify(value)
      : String(value);
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (!entries.length) return Array.isArray(value) ? "[]" : "{}";
  return entries
    .map(([key, v]) => {
      const line = indent + (Array.isArray(value) ? "-" : key + ":");
      return (
        line +
        (v && typeof v === "object" && Object.keys(v).length ? "\n" : " ") +
        yaml(v, indent + "  ")
      );
    })
    .join("\n");
}
