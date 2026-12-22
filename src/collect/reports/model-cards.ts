import { createHash } from 'node:crypto';
import type { Batch, Bench, Report, Score, Source } from '../contract';
import { getJSON, getText } from '../http';
import { comparableName, extractCard } from './card-parser';
import { loadRadarCards, radarBenchmarks } from './radar';

const HF = 'https://huggingface.co';
const baselineEnd = '2026-11-09';
const maxRecentRepos = 40;

export const labs = [
  ['Qwen', 'Qwen'],
  ['deepseek-ai', 'DeepSeek'],
  ['zai-org', 'Z.ai'],
  ['moonshotai', 'Moonshot AI'],
  ['mistralai', 'Mistral'],
  ['nvidia', 'NVIDIA'],
  ['google', 'Google'],
  ['meta-llama', 'Meta'],
  ['microsoft', 'Microsoft'],
  ['openai', 'OpenAI'],
  ['allenai', 'Ai2'],
  ['MiniMaxAI', 'MiniMax'],
  ['tencent', 'Tencent'],
  ['bytedance-research', 'ByteDance'],
] as const;

type ModelMeta = {
  id: string;
  sha?: string;
  createdAt?: string;
  pipeline_tag?: string;
  gated?: boolean | string;
  private?: boolean;
  disabled?: boolean;
  tags?: string[];
};

function safeRepositorySlug(value: string, author: string): boolean {
  return /^[\w.-]+\/[\w.-]+$/.test(value) && value.split('/')[0].toLowerCase() === author.toLowerCase();
}

function hfRepository(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'huggingface.co') return;
    const [owner, repo] = parsed.pathname.split('/').filter(Boolean);
    return owner && repo ? `${owner}/${repo}`.toLowerCase() : undefined;
  } catch {
    return;
  }
}

function eligible(meta: ModelMeta, author: string): boolean {
  if (
    !safeRepositorySlug(meta.id, author) ||
    !meta.createdAt?.match(/^\d{4}-\d{2}-\d{2}T/) ||
    meta.createdAt.slice(0, 10) <= baselineEnd ||
    meta.private ||
    meta.disabled ||
    meta.gated !== false ||
    !/^[a-z0-9]{40}$/i.test(meta.sha ?? '')
  )
    return false;
  if (!(meta.pipeline_tag === 'text-generation' || meta.pipeline_tag === 'image-text-to-text')) return false;
  // Quantized checkpoints, serving formats and adapters are usually variants of another report.
  if (
    /(?:^|[-_])(?:fp8|fp4|nvfp4|mxfp\d|int\d+|bf16|gguf|awq|gptq|mlx|lora|adapter|draft)(?:[-_]|$)/i.test(
      meta.id.split('/')[1],
    )
  )
    return false;
  return true;
}

function modelAliases(repo: string): string[] {
  const model = repo.split('/')[1];
  if (/^DeepSeek-/i.test(model)) return [model.replace(/^DeepSeek-/, 'DS-')];
  const olmicro = /^olmicro-(\d+(?:\.\d+)?[mb])-base$/i.exec(model);
  if (olmicro) return [olmicro[1]];
  if (/^mistralai\/NemoChonk-Nano-95B-A7B-Preview$/i.test(repo)) return ['Mistral 5 Nano Preview'];
  if (/^mistralai\/NemoChonk-Flash-422B-A24B-Preview$/i.test(repo)) return ['Mistral 5 Flash Preview'];
  return [];
}

function canonicalContent(markdown: string): string {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\s*\r?\n/, '');
  return createHash('sha256').update(body.trim()).digest('hex');
}

export async function collectCards(): Promise<Batch> {
  const cards = await loadRadarCards();
  const catalog = radarBenchmarks(cards);
  // Match existing model cards and any report whose evidence list points to the same HF repository.
  const knownRepos = new Set(
    cards.model_cards
      .flatMap((card) => [card.url, ...(card.source_urls ?? [])])
      .map(hfRepository)
      .filter(Boolean),
  );
  const knownModels = new Set(
    cards.model_cards.map((card) => comparableName(card.organization) + '/' + comparableName(card.model)),
  );
  const benchmarks = new Map<string, Bench>();
  const reports: Report[] = [];
  const scores: Score[] = [];
  const warning: string[] = [];
  const seenRepos = new Set<string>();
  const seenContent = new Map<string, Report>();
  let discovered = 0;
  let parsed = 0;
  let withoutTables = 0;
  let successfulLists = 0;

  for (const [author, lab] of labs) {
    const params = new URLSearchParams({
      author,
      sort: 'createdAt',
      direction: '-1',
      limit: String(maxRecentRepos),
      full: 'true',
    });
    let repos: ModelMeta[];
    try {
      repos = await getJSON<ModelMeta[]>(HF + '/api/models?' + params.toString(), {
        ttl: 6 * 3600,
        maxBytes: 10_000_000,
      });
      if (!Array.isArray(repos) || repos.some((repo) => typeof repo.id !== 'string'))
        throw new Error('unexpected model list');
      successfulLists++;
    } catch (error) {
      if (/HTTP (403|429)\b/.test(String(error))) throw error;
      warning.push(lab + ' 模型目录暂不可用：' + String(error).slice(0, 300));
      continue;
    }
    if (repos.length === maxRecentRepos && (repos.at(-1)?.createdAt?.slice(0, 10) ?? '') >= baselineEnd) {
      warning.push(lab + ' 存在更多候选仓库，本次限定最近 ' + maxRecentRepos + ' 项。');
    }
    for (const repo of repos) {
      if (!eligible(repo, author)) continue;
      const key = repo.id.toLowerCase();
      const model = repo.id.split('/')[1];
      const fingerprint = comparableName(lab) + '/' + comparableName(model);
      if (seenRepos.has(key) || knownRepos.has(key) || knownModels.has(fingerprint)) continue;
      seenRepos.add(key);
      discovered++;
      try {
        // Fetch only the public README at the exact API revision. No model weights, private or gated content.
        const markdown = await getText(HF + '/' + repo.id + '/raw/' + repo.sha + '/README.md', {
          ttl: 365 * 24 * 3600,
          maxBytes: 2_000_000,
        });
        const card = {
          id: repo.id,
          lab,
          model,
          aliases: modelAliases(repo.id),
          published: repo.createdAt!.slice(0, 10),
          url: HF + '/' + repo.id + '/blob/' + repo.sha + '/README.md',
        };
        const extracted = extractCard(card, markdown, catalog);
        if (extracted.scores.length) parsed++;
        else withoutTables++;
        for (const b of extracted.benchmarks) benchmarks.set(b.id, b);
        scores.push(...extracted.scores);

        // Identical model cards are one report; preserve own-model scores and all mention locators.
        const content = lab + '/' + canonicalContent(markdown);
        const previous = seenContent.get(content);
        if (previous) {
          const previousModels = previous.model.split(' / ');
          if (!previousModels.includes(model)) previous.model += ' / ' + model;
          // Prefer the oldest repository as the stable representative of duplicated content.
          if (
            card.published < previous.published ||
            (card.published === previous.published && extracted.report.id < previous.id)
          ) {
            previous.published = card.published;
            previous.id = extracted.report.id;
            previous.url = extracted.report.url;
          }
          const adoption = new Set(previous.mentions.map((m) => m.benchmark));
          for (const mention of extracted.report.mentions) {
            if (!adoption.has(mention.benchmark)) previous.mentions.push(mention);
          }
        } else {
          reports.push(extracted.report);
          seenContent.set(content, extracted.report);
        }
      } catch (error) {
        // A denied or throttled request stops this adapter; do not publish a partial replacement.
        if (/HTTP (403|429)\b/.test(String(error))) throw error;
        warning.push(repo.id + ' 模型卡读取失败：' + String(error).slice(0, 300));
      }
    }
  }

  if (!successfulLists || (discovered > 0 && reports.length === 0)) {
    throw new Error('Model card discovery did not produce a readable candidate set');
  }

  return {
    benchmarks: [...benchmarks.values()],
    reports,
    scores,
    version: '官方 Hugging Face 模型目录 · 固定基线之后',
    warnings: [
      '扫描 ' +
        successfulLists +
        '/' +
        labs.length +
        ' 个官方机构账号最近 ' +
        maxRecentRepos +
        ' 个公开仓库；仅采文本与多模态生成模型，基线截止 ' +
        baselineEnd +
        '。',
      '发现 ' +
        discovered +
        ' 个候选模型卡，读取 ' +
        reports.length +
        ' 份去重候选报告；' +
        parsed +
        ' 个仓库包含可识别的自有模型数值表，' +
        withoutTables +
        ' 个仓库无可识别成绩表。图片表、歧义多值和无明确本模型列均留待人工复核。',
      '候选提取使用仓库创建日期。所有候选及自动提取成绩均为待审，不纳入固定参考采用率，也不作为可比排名。本批仅作本地研究。',
      ...warning,
    ],
  };
}

export const cardsSource: Source = {
  id: 'official-cards',
  name: '官方模型卡 · Hugging Face',
  url: 'https://huggingface.co/models',
  author: 'Open model publishers · ' + labs.map((value) => value[1]).join(', '),
  license: 'Each publisher’s source terms; local research only',
  terms: 'https://huggingface.co/terms-of-service',
  policy: 'local',
  description: '每日发现官方组织的新发布仓库，从固定提交的公开模型卡提取候选评测与成绩。',
  notice:
    'Each linked model card remains attributed to its official publisher; preserve the immutable repository revision and the original table locator. Hugging Face Hub API documentation: https://huggingface.co/docs/hub/en/api. All automatically extracted reports require review of release date, score provenance and protocol before adoption analysis or public redistribution.',
  collect: collectCards,
};
