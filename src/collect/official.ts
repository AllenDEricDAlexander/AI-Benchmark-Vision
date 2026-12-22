import type { Source } from './contract';
import { aider } from './official/aider';
import { saturation } from './official/saturation';
import { swebench } from './official/swebench';
import { livecodebench } from './official/livecodebench';
import { osworld, osworldV2 } from './official/osworld';
import { hle } from './official/hle';
import { terminalSources } from './official/terminal';

export const sources: Source[] = [
  ...terminalSources,
  swebench,
  livecodebench,
  osworld,
  osworldV2,
  aider,
  saturation,
  hle,
  {
    id: 'swe_bench_pro_scale',
    name: 'SWE-bench Pro (Scale)',
    url: 'https://labs.scale.com/leaderboard/swe_bench_pro',
    author: 'Scale AI and SWE-bench Pro project authors',
    license: 'Leaderboard redistribution terms unconfirmed',
    terms: 'https://labs.scale.com/leaderboard/swe_bench_pro',
    policy: 'link',
    description: '官方榜单提供独立数据子集及版本。待核实结构化结果许可后接入，Hugging Face 社区成绩另列。',
  },
];
