import { PanelRight, Store, ArrowLeftRight, Landmark } from "lucide-react";

export function PlatformIcon({ logical }: { logical: string }) {
  if (logical === "platform/banking") return <Landmark />;
  return logical === "platform/transfer" ? <ArrowLeftRight /> : <Store />;
}

export function InspectorToggle({
  shown,
  show,
}: {
  shown: boolean;
  show: (value: boolean) => void;
}) {
  return (
    <button
      title={shown ? "Hide inspector" : "Show inspector"}
      aria-label="Toggle inspector"
      aria-expanded={shown}
      onClick={() => show(!shown)}
    >
      <PanelRight />
    </button>
  );
}
