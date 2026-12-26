export type Choice = {
  record: string;
  id: string;
  definitionYaml: string;
  effectiveYaml: string;
  definition: Record<string, unknown>;
  origins: Record<string, string>;
  effective: {
    includes?: { product?: string; role?: string }[];
    configuration?: Record<string, string | number | boolean>;
    interfaces: { outputs: string[] } | null;
  };
  metadata?: {
    stream?: string;
    current?: boolean;
    bucket?: string;
    capability?: string;
    provider?: string;
    hosting?: string;
    owner: string;
    lifecycle: string;
    purpose: string;
    guidance: string;
    requirements: { label: string; policy: boolean }[];
  };
  name: string;
  version: string;
  family: string;
  icon: string;
  inputs: Record<string, string | boolean | number>;
  outputs: string[];

  ingress?: string;
};
