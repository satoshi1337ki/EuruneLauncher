export type VersionSummary = {
  id: string;
  type: string;
  url: string;
  releaseTime: string;
};

export type Account = {
  kind: "offline";
  name: string;
  uuid: string;
};

export type Progress = {
  phase: string;
  done: number;
  total: number;
  message: string;
};

export type JavaInfo = {
  path: string;
  major: number;
  source: "system" | "runtime";
};

export type Settings = {
  memory_mb: number;
  java_path: string;
  jvm_args: string;
  keep_open: boolean;
  discord_confirmed: boolean;
  discord_url: string;
  api_url: string;
  player_secret: string;
};

export type BootstrapReport = {
  java: JavaInfo | null;
  network: boolean;
  data_dir: boolean;
};

export type CatalogHit = {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  icon_url: string | null;
  downloads: number;
  project_type: string;
  categories: string[];
};
