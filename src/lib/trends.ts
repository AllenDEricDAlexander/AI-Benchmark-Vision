// The data point's axis is supplied by the selected source, never inferred from a model name.
export type DateBasis = 'release' | 'record' | 'arena';
export type Grain = 'day' | 'month' | 'quarter' | 'year';
export type GroupBy = 'family' | 'vendor';
export type Aggregate = 'best' | 'mean';
export type TimedScore = {
  id: number;
  date: string;
  model: string;
  organization: string;
  value: number;
  url: string;
  reported: string | null;
  released: string | null;
  rank?: number | null;
  source: string;
};
export type Instrument = {
  benchmark: string;
  protocol: string;
  source: string;
  version: string;
  title: string;
  metric: string;
  unit: string;
  lower: number;
  dates: number;
  total: number;
  dated: number;
};
export type TrendData = {
  basis: DateBasis;
  instruments: Instrument[];
  selected: Instrument | null;
  rows: TimedScore[];
};

const aliases: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  googledeepmind: 'Google',
  googledeepmindgoogle: 'Google',
  deepmind: 'Google',
  deepseek: 'DeepSeek',
  deepseekai: 'DeepSeek',
  alibaba: 'Alibaba',
  alibabacloud: 'Alibaba',
  qwen: 'Alibaba',
  qwenteam: 'Alibaba',
  meta: 'Meta',
  metaai: 'Meta',
  metallama: 'Meta',
  mistral: 'Mistral AI',
  mistralai: 'Mistral AI',
  xai: 'xAI',
  zai: 'Z.ai',
  zaizhipuai: 'Z.ai',
  zhipuai: 'Z.ai',
  moonshot: 'Moonshot AI',
  moonshotai: 'Moonshot AI',
  microsoft: 'Microsoft',
  bytedance: 'ByteDance',
  minimax: 'MiniMax',
  minimaxai: 'MiniMax',
};
const seriesRules: [RegExp, string, string][] = [
  [/^gpt[- ]oss(?:\b|[-_])/i, 'GPT-OSS', 'OpenAI'],
  [/^(?:chat)?gpt[- ]?(?:\d+(?:\.\d+)?(?:o|[a-z]\b)?(?=$|[- .(])|ada\b)/i, 'GPT', 'OpenAI'],
  [/^o[134](?:[- .]|$)/i, 'o 系列', 'OpenAI'],
  [/^claude(?:[- .]|$)/i, 'Claude', 'Anthropic'],
  [/^gemini(?:[- .]|$)/i, 'Gemini', 'Google'],
  [/^gemma(?:[- .]|$)/i, 'Gemma', 'Google'],
  [/^deepseek(?:[- .]|$)/i, 'DeepSeek', 'DeepSeek'],
  [/^qwen(?:[\d .-]|$)/i, 'Qwen', 'Alibaba'],
  [/^qwq(?:[ .-]|$)/i, 'QwQ', 'Alibaba'],
  [/^(?:meta[- ])?llama(?:[- .\d]|$)/i, 'Llama', 'Meta'],
  [/^muse[- ]/i, 'Muse', 'Meta'],
  [/^(?:codestral|mixtral|mistral)(?:[- .]|$)/i, 'Mistral', 'Mistral AI'],
  [/^grok(?:[- .]|$)/i, 'Grok', 'xAI'],
  [/^(?:chat)?glm(?:[- .\d]|$)/i, 'GLM', 'Z.ai'],
  [/^kimi(?:[- .]|$)/i, 'Kimi', 'Moonshot AI'],
  [/^minimax(?:[- .]|$)/i, 'MiniMax', 'MiniMax'],
  [/^(?:doubao[- ])?seed(?:[- .]|$)/i, 'Seed', 'ByteDance'],
  [/^phi(?:[- .]|$)/i, 'Phi', 'Microsoft'],
];

function vendorAlias(value: string) {
  const key = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return Object.hasOwn(aliases, key) ? aliases[key] : undefined;
}

export function identify(model: string, organization: string) {
  const parts = model.trim().split('/');
  const namespace = parts.length === 2 && /^[a-z0-9_.-]+$/i.test(parts[0]) ? parts[0] : '';
  const local = namespace && vendorAlias(namespace) ? parts[1] : model.trim();
  const org = organization?.trim() || namespace;
  const vendor = vendorAlias(org) || org;
  // Configuration suffixes are not distinct generations. Retain checkpoint dates and sizes in the ID.
  const suffix = local.match(
    /(?:_|\s+\()((?:minimal|none|low|medium|high|xhigh|max|\d+k|thinking|non-thinking))\)?$/i,
  );
  const config = suffix ? suffix[1].toLowerCase() : '';
  const version = suffix ? local.slice(0, -suffix[0].length) : local;
  const rule = seriesRules.find(([re, , maker]) => re.test(version) && (!vendor || maker === vendor));
  const producer = vendor || '厂商未知';
  // Some agent leaderboards use the short name, e.g. "Opus 4.8".
  const family =
    rule?.[1] ||
    (producer === 'Anthropic' && /^(?:opus|haiku|sonnet)[ -.]+\d/i.test(version) ? 'Claude' : version);
  const label = version
    .replace(/^gpt[- ]?/i, (s) => (rule?.[1] === 'GPT' ? 'GPT-' : s))
    .replace(/^claude(?=[- ])/i, 'Claude')
    .replace(/^gemini(?=[- ])/i, 'Gemini')
    .replace(/^qwen/i, 'Qwen')
    .replace(/^deepseek/i, 'DeepSeek');
  return { vendor: producer, family, config, version: version.toLowerCase(), label };
}

export type Identified = TimedScore & ReturnType<typeof identify>;
export type ModelPoint = { run: Identified; samples: Identified[] };
export type TrendPoint = { key: string; period: string; models: ModelPoint[]; value: number };
const presets: Record<GroupBy, string[]> = {
  family: ['GPT', 'Claude', 'Gemini', 'Qwen', 'DeepSeek', 'Grok', 'Llama'],
  vendor: ['OpenAI', 'Anthropic', 'Google', 'Alibaba', 'DeepSeek', 'xAI', 'Meta'],
};

export function groupChoices(rows: Identified[], group: GroupBy) {
  const all = Map.groupBy(rows, (r) => r[group]);
  if (group === 'vendor') all.delete('厂商未知');
  const names = [...all.keys()].sort(
    (x, y) => all.get(y)!.length - all.get(x)!.length || x.localeCompare(y, 'en'),
  );
  return [...new Set([...presets[group].filter((k) => all.has(k)), ...names])];
}

// Resolve the equivalent comparisons from the active protocol. One vendor can
// supply many families. Prefer its main series, then the most observed one.
export function switchGroups(rows: Identified[], from: GroupBy, keys: string[]) {
  const target = from === 'family' ? 'vendor' : 'family';
  const groups = Map.groupBy(rows, (r) => r[from]);
  return [...new Set(keys.flatMap((key) => groupChoices(groups.get(key) ?? [], target).slice(0, 1)))];
}

export function modelId(r: Identified) {
  return JSON.stringify([r.vendor, r.version, r.released]);
}
export function periodOf(date: string, grain: Grain) {
  if (grain === 'year') return date.slice(0, 4);
  if (grain === 'quarter') return date.slice(0, 4) + ' Q' + Math.ceil(Number(date.slice(5, 7)) / 3);
  return grain === 'month' ? date.slice(0, 7) : date;
}
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}
export function seriesRows(rows: TimedScore[]) {
  return rows
    .filter((r) => validDate(r.date) && Number.isFinite(r.value))
    .map((r) => ({ ...r, ...identify(r.model, r.organization) }));
}
export function makeTimeline(
  rows: Identified[],
  {
    group,
    keys,
    grain,
    aggregation,
    lower,
  }: { group: GroupBy; keys: string[]; grain: Grain; aggregation: Aggregate; lower: boolean },
) {
  const order = (a: Identified, b: Identified) =>
    (lower ? a.value - b.value : b.value - a.value) || a.model.localeCompare(b.model, 'en') || a.id - b.id;
  const buckets = new Map<string, Map<string, Identified[]>>();
  for (const r of rows) {
    const name = r[group];
    if (!keys.includes(name)) continue;
    const p = periodOf(r.date, grain);
    if (!buckets.has(name)) buckets.set(name, new Map());
    const byPeriod = buckets.get(name)!;
    if (!byPeriod.has(p)) byPeriod.set(p, []);
    byPeriod.get(p)!.push(r);
  }
  return keys.map((key) => {
    const points: TrendPoint[] = [];
    for (const [period, samples] of buckets.get(key) ?? []) {
      const models = [...Map.groupBy(samples, modelId).values()]
        .map((runs) => {
          runs.sort(order);
          return { run: runs[0], samples: runs };
        })
        .sort((a, b) => order(a.run, b.run));
      const value =
        aggregation === 'mean'
          ? models.reduce((s, m) => s + m.run.value, 0) / models.length
          : models[0].run.value;
      points.push({ key, period, models, value });
    }
    return { key, points: points.sort((a, b) => a.period.localeCompare(b.period)) };
  });
}

// Missing calendar buckets are explicit gaps. An event timeline connects only real, dated releases.
export function calendarPeriods(first: string, last: string, grain: Grain) {
  if (grain === 'day') return [];
  const size = grain === 'year' ? 12 : grain === 'quarter' ? 3 : 1;
  const index = (s: string) =>
    Number(s.slice(0, 4)) * 12 +
    (grain === 'year' ? 0 : grain === 'quarter' ? (Number(s.slice(-1)) - 1) * 3 : Number(s.slice(5, 7)) - 1);
  const periods: string[] = [];
  for (let i = index(first), stop = index(last); i <= stop; i += size)
    periods.push(periodOf(new Date(Date.UTC(Math.floor(i / 12), i % 12, 1)).toISOString(), grain));
  return periods;
}
