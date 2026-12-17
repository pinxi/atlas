import { orderUrl } from "./navigation";
const nav = (
  section: string,
  tab: string,
  selected: string,
  stage: string,
  bp: string,
  mode = "",
) => orderUrl(section, tab, stage, bp, selected, mode);
export const journey = [
  [
    "Identify Orders API in the Application subsystem.",
    nav("application", "structure", "api", "target", "private"),
  ],
  [
    "See who validates and persists the order.",
    nav("application", "workflow", "validate", "target", "private"),
  ],
  [
    "Trace Order Record from Orders API to Reporting.",
    nav("application", "flows", "record", "target", "private"),
  ],
  [
    "Inspect the retained Oracle ledger in Hybrid.",
    nav("contract", "bindings", "record", "hybrid", "private", "information"),
  ],
  [
    "Follow the same record to Aurora in Target.",
    nav("contract", "bindings", "record", "target", "private", "information"),
  ],
  [
    "Check Reporting’s database input against the reader.",
    nav("contract", "bindings", "batch-database", "target", "private"),
  ],
  [
    "Inspect the reader’s TLS connection.",
    nav(
      "contract",
      "architecture",
      "net-batch-database",
      "target",
      "private",
      "network",
    ),
  ],
  [
    "Find the Private API pin in Application r2.",
    nav("contract", "realization", "api", "target", "private"),
  ],
  [
    "Explore the private, two-zone Compute design.",
    nav("blueprint", "architecture", "blueprint", "target", "private"),
  ],
  [
    "Trace Auto Scaling to the selected AWS Product.",
    nav("blueprint", "composition", "svc-asg", "target", "private"),
  ],
  [
    "Trace Auto Scaling impact across Orders states.",
    nav("blueprint", "consumers", "svc-asg", "target", "private"),
  ],
  [
    "Review the proposed maximum of ten instances.",
    nav("contract", "configuration", "api", "proposal", "next"),
  ],
  [
    "Return to the published target. Its maximum is still six.",
    nav("contract", "configuration", "api", "target", "private"),
  ],
];
