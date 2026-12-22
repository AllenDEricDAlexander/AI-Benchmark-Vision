import { load } from 'cheerio';
import type { Bench, Score, Report } from '../contract';

export type Card = {
  id: string;
  lab: string;
  model: string;
  aliases?: string[];
  published: string;
  url: string;
};

type Table = { rows: string[][]; line: number; heading: string };
type Candidate = { report: Report; benchmarks: Bench[]; scores: Score[] };

function textCell(raw: string): string {
  // Keep footnote qualifiers visible in evidence; strip formatting only.
  return load(
    raw
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<sup>\s*([0-9]+)\s*<\/sup>/gi, ' [$1]')
      .replace(/\*\*|__|`/g, '')
      .replace(/<br\s*\/?\s*>/gi, ' '),
    undefined,
    false,
  )
    .text()
    .trim()
    .replace(/\s+/g, ' ');
}

function numberCell(raw: string): { value: number; unit: string } | undefined {
  // Only a scalar value. An unresolved score pair, interval or label needs human review.
  const cleaned = raw.replace(/[*†‡]+$/g, '').trim();
  if (!/^[+-]?\d+(?:\.\d+)?\s*%?$/.test(cleaned)) return;
  const result = Number.parseFloat(cleaned);
  if (!Number.isFinite(result)) return;
  return { value: result, unit: cleaned.endsWith('%') ? 'percent' : 'reported_scale' };
}

function markdownCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => textCell(cell.replace(/\\\|/g, '|')));
}

function headingBefore(lines: string[], line: number): string {
  const headings: string[] = [];
  for (let i = line - 1; i >= 0 && headings.length < 2; i--) {
    const match = /^#{1,6}\s+(.+?)\s*$/.exec(lines[i]);
    if (match) headings.unshift(match[1]);
  }
  return headings.join(' / ');
}

function tables(markdown: string): Table[] {
  const lines = markdown.split(/\r?\n/);
  const found: Table[] = [];
  let fence: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const fenceMark = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (fenceMark) {
      if (!fence) fence = fenceMark[1][0];
      else if (fence === fenceMark[1][0]) fence = undefined;
      continue;
    }
    if (fence) continue;
    if (!lines[i].trim().includes('|') || i + 1 >= lines.length || !lines[i + 1].includes('|')) continue;
    const header = markdownCells(lines[i]);
    const divider = markdownCells(lines[i + 1]);
    if (
      header.length < 2 ||
      divider.length !== header.length ||
      !divider.every((cell) => /^:?-{2,}:?$/.test(cell))
    )
      continue;
    const table: Table = { line: i + 1, heading: headingBefore(lines, i), rows: [header] };
    i += 2;
    while (i < lines.length && /^\s*\|/.test(lines[i])) {
      table.rows.push(markdownCells(lines[i]));
      i++;
    }
    i--;
    found.push(table);
  }

  for (const match of markdown.matchAll(/<table(?:\s[^>]*)?>[\s\S]*?<\/table>/gi)) {
    if (match.index === undefined) continue;
    const line = markdown.slice(0, match.index).split(/\r?\n/).length;
    const $ = load(match[0]);
    const rows: string[][] = [];
    // Expand HTML rowspan/colspan so score cells stay aligned with their model column.
    $('table')
      .first()
      .find('tr')
      .each((rowIndex, row) => {
        const expanded = rows[rowIndex] ?? (rows[rowIndex] = []);
        let offset = 0;
        $(row)
          .children('th, td')
          .each((_, child) => {
            while (expanded[offset] !== undefined) offset++;
            const cell = textCell($(child).html() ?? '');
            const count = Math.min(64, Math.max(1, Number($(child).attr('colspan')) || 1));
            const repeat = Math.min(256, Math.max(1, Number($(child).attr('rowspan')) || 1));
            for (let r = rowIndex; r < rowIndex + repeat; r++) {
              const target = rows[r] ?? (rows[r] = []);
              for (let c = offset; c < offset + count; c++) {
                target[c] = c === offset || count === 1 ? cell : '';
              }
            }
            offset += count;
          });
      });
    found.push({
      line,
      heading: headingBefore(lines, line - 1),
      rows: rows.map((r) => Array.from(r, (x) => x ?? '')),
    });
  }
  return found.sort((a, b) => a.line - b.line);
}

function normalized(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function comparableName(s: string): string {
  return normalized(s);
}

function matchesModel(header: string, card: Card): boolean {
  const candidates = [card.model, ...(card.aliases ?? [])].map(normalized).filter(Boolean);
  const checkpoint = /^(.+?)(?:[_-]stage([12]))?$/i.exec(card.model);
  const stage = /\(Stage ([12]) SFT\)/i.exec(header);
  // The final MolmoWeb2 repo is the RL model; stage checkpoints have their own columns/rows.
  if (checkpoint && /^molmoweb2/i.test(checkpoint[1])) {
    const base = normalized(checkpoint[1]);
    if (normalized(header.split('(')[0]) === base) {
      return checkpoint[2] ? stage?.[1] === checkpoint[2] : !stage;
    }
  }
  const noQualifier = normalized(header.split(/\s*\(.*|\s+\d+(?:\.\d+)?B (?:total|active)\b/i)[0]);
  return candidates.includes(noQualifier) || candidates.includes(normalized(header));
}

const curatedFamilies: Array<[RegExp, string]> = [
  [/^terminal[- ]?bench[- ]?science(?:\b|$)/i, 'terminal_bench_science'],
  [/^terminal[- ]?bench(?:\b|$)/i, 'terminal_bench'],
  [/^osworld(?:\b|$)/i, 'osworld'],
  [/^swe[- ]?(?:bench[- ]?)?verified(?:\b|$)/i, 'swe_bench_verified'],
  [/^swe[- ]?(?:bench[- ]?)?multilingual(?:\b|$)/i, 'swe_bench_multilingual'],
  [/^swe[- ]?(?:bench[- ]?)?pro(?:\b|$)/i, 'swe_bench_pro'],
  [/^deep[- ]?swe(?:\b|$)/i, 'deepswe'],
  [/^(?:humanity[’']s last exam|hle)(?:\b|$)/i, 'hle'],
  [/^gpqa[ -]?diamond(?:\b|$)/i, 'gpqa_diamond'],
  [/^live[- ]?code[- ]?bench(?:\b|$)/i, 'livecodebench'],
  [/^mmlu[- ]?pro(?:\b|$)/i, 'mmlu_pro'],
  [/^mmmu[- ]?pro(?:\b|$)/i, 'mmmu_pro'],
  [/^aime(?:\b|$)/i, 'aime'],
  [/^math[- ]?500(?:\b|$)/i, 'math_500'],
  [/^swe[- ]?marathon(?:\b|$)/i, 'swe_marathon'],
  [/^automation[- ]?bench(?=$|\s+(?:v?\d|\())/i, 'automationbench'],
  [/^frontier[- ]?code(?=$|\s+(?:v?\d|\())/i, 'frontiercode'],
];

function indexBenchmarks(catalog: Bench[]): Map<string, string> {
  const index = new Map<string, string>();
  const collisions = new Set<string>();
  for (const entry of catalog) {
    for (const label of [entry.name, ...(entry.aliases ?? [])]) {
      const key = normalized(label);
      if (index.has(key) && index.get(key) !== entry.id) collisions.add(key);
      else index.set(key, entry.id);
    }
  }
  for (const key of collisions) index.delete(key);
  // Neither alias gives enough evidence to choose a particular test variant.
  index.delete('gpqa');
  index.delete('math');
  return index;
}

function resolveBenchmark(
  label: string,
  catalog: Map<string, Bench>,
  index: Map<string, string>,
): Bench | undefined {
  const cleaned = label
    .trim()
    .replace(/[*†‡]+$/g, '')
    .trim();
  if (
    !cleaned ||
    cleaned.length > 160 ||
    /^(?:total|overall|average|mean|avg|index total|model|benchmark|score|category|domain|parameter.*|latency|throughput|training speed|tokens?\/s|memory)$/i.test(
      cleaned,
    )
  ) {
    return;
  }
  const exact = index.get(normalized(cleaned));
  if (exact) return catalog.get(exact);
  if (
    /\b(?:total|overall|average|avg)$/i.test(cleaned) ||
    /^(?:mean|average|avg|general)\b|^\d+\s+benchmarks?|^planning\s+\(/i.test(cleaned)
  )
    return;
  for (const [pattern, id] of curatedFamilies) {
    if (pattern.test(cleaned) && catalog.has(id)) return catalog.get(id);
  }

  // Unmatched benchmark rows are preserved with their own distinct candidate ID.
  // A version or subset is left in the ID until reviewed.
  const candidateKey = normalized(cleaned);
  if (candidateKey.length < 2 || !/\p{L}/u.test(cleaned)) return;
  return { id: 'card_' + candidateKey, name: cleaned, domain: 'uncategorized' };
}

export function extractCard(card: Card, markdown: string, catalog: Bench[]): Candidate {
  const known = new Map(catalog.map((b) => [b.id, b]));
  const index = indexBenchmarks(catalog);
  const scoredBenchmarks = new Map<string, Bench>();
  const mentions = new Map<string, Report['mentions'][number]>();
  const scores: Score[] = [];
  const seen = new Set<string>();

  const labelPatterns = [
    /^benchmarks?(?:\s*\(.*\))?$/i,
    /^datasets?(?:\s*\(.*\))?$/i,
    /^evaluations?(?:\s*\(.*\))?$/i,
    /^tasks?(?:\s*\(.*\))?$/i,
  ];
  const findLabel = (row: string[]) => {
    for (const pattern of labelPatterns) {
      const i = row.findIndex((cell) => pattern.test(cell));
      if (i >= 0) return i;
    }
    return -1;
  };
  function record(
    table: Table,
    label: string,
    raw: string,
    column: string,
    metric = 'reported value',
    rowNotes = '',
  ) {
    const measurement = numberCell(raw);
    if (!measurement) return;
    const benchmark = resolveBenchmark(label, known, index);
    if (!benchmark) return;
    const signature = JSON.stringify([
      benchmark.id,
      label,
      column,
      measurement.value,
      measurement.unit,
      metric,
      rowNotes,
      table.heading,
    ]);
    if (seen.has(signature)) return;
    seen.add(signature);
    const locator = `表格起始 L${table.line} · ${label} · ${column}`;
    scoredBenchmarks.set(benchmark.id, benchmark);
    if (!mentions.has(benchmark.id))
      mentions.set(benchmark.id, { benchmark: benchmark.id, locator: card.url + ' · ' + locator });
    scores.push({
      benchmark: benchmark.id,
      model: card.model,
      organization: card.lab,
      value: measurement.value,
      metric,
      unit: measurement.unit,
      lower: /↓/.test(metric) ? true : /↑/.test(metric) ? false : undefined,
      protocol: [table.heading, label, column, rowNotes, '模型卡表格自动解析；运行条件待复核']
        .filter(Boolean)
        .join(' · '),
      version: label,
      reported: card.published,
      url: card.url,
      comparable: false,
      kind: 'lab',
      notes: locator,
      noExport: true,
    });
  }

  for (const table of tables(markdown)) {
    const evaluationHeading = /benchmark|evaluation|results|performance/i.test(table.heading);
    const standaloneScore = (row: string[]) =>
      evaluationHeading &&
      row.some((cell) => /^benchmarks?(?:\s*\(.*\))?$/i.test(cell)) &&
      row.some((cell) => /^(?:score|result)(?:\s*\(%\))?$/i.test(cell)) &&
      row.every((cell) =>
        /^(?:category|benchmark(?:s)?|dataset(?:s)?|evaluation(?:s)?|task(?:s)?|metric|score|result|notes|details|subset|split|setting|domain)(?:\s*\(%\))?$/i.test(
          cell,
        ),
      );
    const headerLine = table.rows.findIndex(
      (row) => findLabel(row) >= 0 && (row.some((cell) => matchesModel(cell, card)) || standaloneScore(row)),
    );
    if (headerLine < 0) {
      // A model-row evaluation table can express each benchmark as a separate column.
      if (!evaluationHeading) continue;
      const modelHeaderLine = table.rows.findIndex((row) => row.some((c) => /^model$/i.test(c)));
      if (modelHeaderLine < 0) continue;
      const header = table.rows[modelHeaderLine];
      const modelIndex = header.findIndex((cell) => /^model$/i.test(cell));
      const evaluationColumns = header
        .map((label, i) => ({ label, i }))
        .filter(
          ({ label, i }) =>
            i !== modelIndex &&
            label &&
            !/size|weights|(?:gpu|disk) memory|hardware|(?:gpu|cpu)s? used|parameters?|delta|^Δ$|^qwen.*base|^sico-gui$|^(?:avg|average)\b/i.test(
              label,
            ),
        );
      for (const row of table.rows.slice(modelHeaderLine + 1)) {
        if (!matchesModel(row[modelIndex] ?? '', card)) continue;
        for (const { label, i } of evaluationColumns) {
          // Restrict row-oriented discovery to registered evaluation names or explicit benchmark-like labels.
          const resolved = resolveBenchmark(label, known, index);
          if (
            !resolved ||
            (!known.has(resolved.id) &&
              !/(?:bench|eval|arena|world|mind2web|voyager|odysseys|deepshop|(?:^|\b)qa(?:\b|$))/i.test(
                label,
              ))
          )
            continue;
          record(table, label, row[i] ?? '', row[modelIndex]);
        }
      }
      continue;
    }
    const header = table.rows[headerLine];
    const labelIndex = findLabel(header);
    const metricIndex = header.findIndex((cell) => /^metric$/i.test(cell));
    const noteIndex = header.findIndex((cell) => /^notes?$/i.test(cell));
    const scoreIndexes = header
      .map((cell, index) =>
        matchesModel(cell, card) || (standaloneScore(header) && /^(?:score|result)(?:\s*\(%\))?$/i.test(cell))
          ? index
          : -1,
      )
      .filter((index) => index >= 0);

    for (const row of table.rows.slice(headerLine + 1)) {
      const label = row[labelIndex];
      if (!label || row.length < header.length || row.length > header.length + 1) continue;
      for (const c of scoreIndexes) {
        const metric = row[metricIndex] || 'reported value';
        if (/^avg\.?$/i.test(metric)) continue;
        record(table, label, row[c] ?? '', header[c], metric, row[noteIndex] ?? '');
      }
    }
  }

  return {
    report: {
      id: 'hf-card:' + card.id,
      lab: card.lab,
      model: card.model,
      published: card.published,
      kind: 'model_card',
      basis: '官方仓库模型卡（自动发现，仓库创建日期待核验为正式发布日期）',
      status: 'candidate',
      url: card.url,
      mentions: [...mentions.values()],
    },
    benchmarks: [...scoredBenchmarks.values()],
    scores,
  };
}
