import { createHash } from 'node:crypto';
import type { Bench } from '../contract';

export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function numeric(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  if (typeof value === 'string' && !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(value.trim()))
    return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function webUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const parsed = new URL(value);
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password)
      return parsed.toString();
  } catch {
    /* Source URL is optional. */
  }
}

export function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function sourceId(prefix: string, original: string): string {
  const readable = slug(original).slice(0, 65) || 'dataset';
  const suffix = createHash('sha256').update(original).digest('hex').slice(0, 10);
  return prefix + '_' + readable + '_' + suffix;
}

interface Identity {
  id: string;
  name: string;
  domain: string;
  aliases?: string[];
}

export const canonical: Record<string, Identity> = {
  terminal_bench: {
    id: 'terminal_bench',
    name: 'Terminal-Bench',
    domain: 'agent',
    aliases: ['TerminalBench'],
  },
  terminal_bench_science: { id: 'terminal_bench_science', name: 'Terminal-Bench Science', domain: 'science' },
  hle: { id: 'hle', name: "Humanity's Last Exam", domain: 'reasoning', aliases: ['HLE'] },
  gpqa: { id: 'gpqa', name: 'GPQA (full)', domain: 'science', aliases: ['GPQA'] },
  gpqa_diamond: { id: 'gpqa_diamond', name: 'GPQA Diamond', domain: 'science', aliases: ['GPQA-Diamond'] },
  gsm8k: { id: 'gsm8k', name: 'GSM8K', domain: 'math' },
  swe_bench: { id: 'swe_bench', name: 'SWE-bench', domain: 'coding_agent' },
  swe_bench_verified: { id: 'swe_bench_verified', name: 'SWE-bench Verified', domain: 'coding_agent' },
  swe_bench_pro: { id: 'swe_bench_pro', name: 'SWE-bench Pro', domain: 'coding_agent' },
  swe_bench_multilingual: {
    id: 'swe_bench_multilingual',
    name: 'SWE-bench Multilingual',
    domain: 'coding_agent',
  },
  swe_bench_multimodal: { id: 'swe_bench_multimodal', name: 'SWE-bench Multimodal', domain: 'coding_agent' },
  deepswe: { id: 'deepswe', name: 'DeepSWE', domain: 'coding_agent' },
  aime: { id: 'aime', name: 'AIME', domain: 'math' },
  hmmt: { id: 'hmmt', name: 'HMMT', domain: 'math' },
  mmlu: { id: 'mmlu', name: 'MMLU', domain: 'knowledge' },
  mmlu_pro: { id: 'mmlu_pro', name: 'MMLU-Pro', domain: 'knowledge' },
  mmmu: { id: 'mmmu', name: 'MMMU', domain: 'multimodal' },
  mmmu_pro: { id: 'mmmu_pro', name: 'MMMU-Pro', domain: 'multimodal' },
  physical_engineering_s_last_exam: {
    id: 'physical_engineering_s_last_exam',
    name: 'Physical Engineering’s Last Exam',
    domain: 'professional',
    aliases: ['PLE'],
  },
  cwe_bench: { id: 'cwe_bench', name: 'CWE-bench', domain: 'security' },
  screenspot_pro: { id: 'screenspot_pro', name: 'ScreenSpot-Pro', domain: 'computer_use' },
  multiloko: { id: 'multiloko', name: 'MultiLoKo', domain: 'multilingual' },
  ifbench: { id: 'ifbench', name: 'IFBench', domain: 'instruction_following' },
  apex_bench: { id: 'apex_bench', name: 'APEX Bench', domain: 'agent' },
  apex_agents: { id: 'apex_agents', name: 'APEX-Agents', domain: 'agent' },
  wildclawbench: { id: 'wildclawbench', name: 'WildClawBench', domain: 'agent' },
  claweval: { id: 'claweval', name: 'ClawEval', domain: 'agent' },
  video_mme: { id: 'video_mme', name: 'Video-MME', domain: 'multimodal' },
  skillsbench: { id: 'skillsbench', name: 'SkillsBench', domain: 'agent' },
  agents_last_exam: { id: 'agents_last_exam', name: "Agents' Last Exam", domain: 'coding_agent' },
  finance_agent: { id: 'finance_agent', name: 'Finance Agent', domain: 'professional' },
  vals_index: { id: 'vals_index', name: 'Vals Index', domain: 'professional' },
  livecodebench: { id: 'livecodebench', name: 'LiveCodeBench', domain: 'coding' },
  livecodebench_pro: { id: 'livecodebench_pro', name: 'LiveCodeBench Pro', domain: 'coding' },
  livebench: { id: 'livebench', name: 'LiveBench', domain: 'general' },
  humaneval: { id: 'humaneval', name: 'HumanEval', domain: 'coding' },
  mbpp: { id: 'mbpp', name: 'MBPP', domain: 'coding' },
  osworld: { id: 'osworld', name: 'OSWorld', domain: 'computer_use' },
  ifeval: { id: 'ifeval', name: 'IFEval', domain: 'instruction_following' },
  bbh: { id: 'bbh', name: 'BBH', domain: 'reasoning', aliases: ['Big-Bench Hard'] },
  arc_agi: { id: 'arc_agi', name: 'ARC-AGI', domain: 'reasoning' },
  bfcl: { id: 'bfcl', name: 'BFCL', domain: 'tool_use' },
  healthbench: { id: 'healthbench', name: 'HealthBench', domain: 'health' },
  hellaswag: { id: 'hellaswag', name: 'HellaSwag', domain: 'reasoning' },
  agentharm: { id: 'agentharm', name: 'AgentHarm', domain: 'security' },
  frontiermath: { id: 'frontiermath', name: 'FrontierMath', domain: 'math' },
  math_500: { id: 'math_500', name: 'MATH-500', domain: 'math' },
  math: { id: 'math', name: 'MATH (full)', domain: 'math' },
  mathvista: { id: 'mathvista', name: 'MathVista', domain: 'multimodal' },
  simpleqa: { id: 'simpleqa', name: 'SimpleQA', domain: 'factuality' },
  truthfulqa: { id: 'truthfulqa', name: 'TruthfulQA', domain: 'factuality' },
  winogrande: { id: 'winogrande', name: 'WinoGrande', domain: 'reasoning' },
  drop: { id: 'drop', name: 'DROP', domain: 'reasoning' },
  agieval: { id: 'agieval', name: 'AGIEval', domain: 'knowledge' },
  triviaqa: { id: 'triviaqa', name: 'TriviaQA', domain: 'knowledge' },
  mteb: { id: 'mteb', name: 'MTEB', domain: 'retrieval' },
  docvqa: { id: 'docvqa', name: 'DocVQA', domain: 'multimodal' },
  chartqa: { id: 'chartqa', name: 'ChartQA', domain: 'multimodal' },
  browsecomp: { id: 'browsecomp', name: 'BrowseComp', domain: 'agent' },
  browsecomp_zh: { id: 'browsecomp_zh', name: 'BrowseComp-ZH', domain: 'agent' },
  longbench: { id: 'longbench', name: 'LongBench', domain: 'long_context' },
  ruler: { id: 'ruler', name: 'RULER', domain: 'long_context' },
  gaia: { id: 'gaia', name: 'GAIA', domain: 'agent' },
  tau_bench: { id: 'tau_bench', name: 'tau-bench', domain: 'tool_use' },
  tau2_bench: { id: 'tau2_bench', name: 'tau2-bench', domain: 'tool_use' },
  mrcr: { id: 'mrcr', name: 'MRCR', domain: 'long_context' },
  cvebench: { id: 'cvebench', name: 'CVE-Bench', domain: 'security' },
  cybench: { id: 'cybench', name: 'Cybench', domain: 'security' },
  scicode: { id: 'scicode', name: 'SciCode', domain: 'science' },
  multi_swe_bench: { id: 'multi_swe_bench', name: 'Multi-SWE-Bench', domain: 'coding_agent' },
  evasionbench: { id: 'evasionbench', name: 'EvasionBench', domain: 'security' },
  olmocr_bench: { id: 'olmocr_bench', name: 'olmOCR-Bench', domain: 'multimodal' },
  open_asr: { id: 'open_asr', name: 'Open ASR Leaderboard', domain: 'audio' },
  arguana: { id: 'arguana', name: 'ArguAna', domain: 'retrieval' },
  bright: { id: 'bright', name: 'BRIGHT', domain: 'retrieval' },
  toolathlon: { id: 'toolathlon', name: 'Toolathlon', domain: 'tool_use' },
  long_horizon_terminal_bench: {
    id: 'long_horizon_terminal_bench',
    name: 'Long-Horizon-Terminal-Bench',
    domain: 'agent',
  },
  vlabench: { id: 'vlabench', name: 'VLABench', domain: 'robotics' },
  parsebench: { id: 'parsebench', name: 'ParseBench', domain: 'multimodal' },
  extractbench: { id: 'extractbench', name: 'ExtractBench', domain: 'multimodal' },
  longshot_bench: { id: 'longshot_bench', name: 'LongShot-Bench', domain: 'long_context' },
  lexam: { id: 'lexam', name: 'LEXam', domain: 'legal' },
  redline: { id: 'redline', name: 'RedlineBench', domain: 'legal' },
};

const hfCanonical: Record<string, string> = {
  'google/physical-engineerings-last-exam': 'physical_engineering_s_last_exam',
  'cais/hle': 'hle',
  'idavidrein/gpqa': 'gpqa',
  'openai/gsm8k': 'gsm8k',
  'collinear-ai/cwe-bench': 'cwe_bench',
  'harborframework/terminal-bench': 'terminal_bench',
  'harborframework/terminal-bench-2.0': 'terminal_bench',
  'harborframework/terminal-bench-2.1': 'terminal_bench',
  'harborframework/terminal-bench-science': 'terminal_bench_science',
  'mmmu/mmmu_pro': 'mmmu_pro',
  'allenai/olmocr-bench': 'olmocr_bench',
  'datacurve/deep-swe': 'deepswe',
  'tiger-lab/mmlu-pro': 'mmlu_pro',
  'likaixin/screenspot-pro': 'screenspot_pro',
  'swe-bench/swe-bench_multilingual': 'swe_bench_multilingual',
  'swe-bench/swe-bench_multimodal': 'swe_bench_multimodal',
  'swe-bench/swe-bench_verified': 'swe_bench_verified',
  'facebook/multiloko': 'multiloko',
  'allenai/ifbench_test': 'ifbench',
  'scaleai/swe-bench_pro': 'swe_bench_pro',
  'mercor/apex-v1-extended': 'apex_bench',
  'mercor/apex-agents': 'apex_agents',
  'futurema/evasionbench': 'evasionbench',
  'matharena/aime_2026': 'aime',
  'matharena/hmmt_feb_2026': 'hmmt',
  'internlm/wildclawbench': 'wildclawbench',
  'claw-eval/claw-eval': 'claweval',
  'mme-benchmarks/video-mme-v2': 'video_mme',
  'benchflow/skillsbench': 'skillsbench',
  'agents-last-exam/agents-last-exam': 'agents_last_exam',
  'vals-ai/finance_agent': 'finance_agent',
  'vals-ai/vals_index': 'vals_index',
  'hf-audio/open-asr-leaderboard': 'open_asr',
  'mteb/arguana': 'arguana',
  'mteb/bright': 'bright',
  'hkust-nlp/toolathlon': 'toolathlon',
  'intelligencelab/long-horizon-terminal-bench': 'long_horizon_terminal_bench',
  'vlabench/vlabench_primitive_ft_lerobot_video': 'vlabench',
  'llamaindex/parsebench': 'parsebench',
  'llamaindex/parsebench-2': 'parsebench',
  'llamaindex/extractbench': 'extractbench',
  'mbzuai/longshot-bench': 'longshot_bench',
  'lexam-benchmark/lexam': 'lexam',
  'joelniklaus/lexam-hard': 'lexam',
  'crosbylegal/redlinebench': 'redline',
};

export function hfBench(dataset: string, tags: string[] = []): Bench {
  const match = hfCanonical[dataset.toLowerCase()];
  const known = Object.hasOwn(canonical, match) ? canonical[match] : undefined;
  const task = dataset.split('/').at(-1)!;
  const license =
    tags.find((tag) => typeof tag === 'string' && tag.startsWith('license:'))?.slice(8) || '未声明';
  const url = 'https://huggingface.co/datasets/' + dataset;
  const description = 'HF 官方评测目录。题集许可标签：' + license + '。成绩许可按来源另核。';
  return known
    ? { ...known, aliases: [...(known.aliases || []), dataset], url, description }
    : {
        id: sourceId('hf', dataset),
        name: task,
        domain: 'uncategorized',
        aliases: [dataset],
        url,
        description,
      };
}

const exactEee: Record<string, string> = {
  ...Object.fromEntries(Object.keys(canonical).map((id) => [id, id])),
  terminalbench: 'terminal_bench',
  terminal_bench_2_0: 'terminal_bench',
  terminal_bench_2_1: 'terminal_bench',
  swebenchpro: 'swe_bench_pro',
  swebench_pro: 'swe_bench_pro',
  swe_bench_verified_leaderboard: 'swe_bench_verified',
  big_bench_hard: 'bbh',
  openai_humaneval: 'humaneval',
  livecodebenchpro: 'livecodebench_pro',
  humanity_s_last_exam: 'hle',
  humanitys_last_exam: 'hle',
  mmmu_multiple_choice: 'mmmu',
  mmmu_open_ended: 'mmmu',
  openai_mrcr_v2: 'mrcr',
  tau_bench_2_airline: 'tau2_bench',
  tau_bench_2_retail: 'tau2_bench',
  tau_bench_2_telecom: 'tau2_bench',
  multi_swe_bench_leaderboard: 'multi_swe_bench',
};

export function eeeBench(collection: string, dataset: string, link: string): Bench {
  const lookup = (name: string) => {
    const key = slug(name);
    return Object.hasOwn(exactEee, key) && Object.hasOwn(canonical, exactEee[key])
      ? canonical[exactEee[key]]
      : undefined;
  };
  const known = lookup(dataset) || lookup(collection);
  if (known) return { ...known, aliases: [...new Set([...(known.aliases || []), dataset])], url: link };
  return {
    id: sourceId('eee', collection + ':' + dataset),
    name: dataset,
    domain: 'uncategorized',
    url: link,
    aliases: [collection],
  };
}
