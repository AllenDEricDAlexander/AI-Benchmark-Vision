// One adapter corresponds to one independently refreshable source.
export type Bench = {
  id: string;
  name: string;
  domain: string;
  aliases?: string[];
  url?: string;
  released?: string;
  description?: string;
};
export type Report = {
  id: string;
  lab: string;
  model: string;
  published: string;
  url: string;
  kind: string;
  basis?: string;
  compiledFrom?: string;
  mentions: Array<{ benchmark: string; tracker?: boolean; locator?: string }>;
  status?: 'reference' | 'reviewed' | 'candidate';
};
export type Score = {
  benchmark: string;
  model: string;
  value: number;
  metric: string;
  unit: string;
  url: string;
  protocol: string;
  comparable: boolean;
  version?: string;
  lower?: boolean;
  organization?: string;
  reported?: string;
  /** Publication of this model version, independent of the evaluation run. */
  modelReleased?: string;
  notes?: string;
  verified?: boolean;
  sourceRank?: number;
  kind?: 'official' | 'lab' | 'community' | 'independent' | 'preference' | 'archive';
  // Explicit opt-out for third-party rows of an otherwise open source.
  noExport?: boolean;
};
export type Batch = {
  benchmarks: Bench[];
  scores: Score[];
  reports?: Report[];
  warnings?: string[];
  version?: string;
};
export type Source = {
  id: string;
  name: string;
  url: string;
  author: string;
  license: string;
  terms: string;
  policy: 'open' | 'local' | 'link';
  description: string;
  // License text and other required credit. No upstream payloads.
  notice?: string;
  collect?: () => Promise<Batch>;
};
