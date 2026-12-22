import type { Source } from './contract';
import { arena } from './structured/arena';
import { arenaHistory } from './structured/arena-history';
import { epoch } from './structured/epoch';
import { mteb } from './structured/mteb';
import { mtebViewer } from './structured/mteb-viewer';
import { openLLM } from './structured/open-llm';

export const sources: Source[] = [arena, arenaHistory, epoch, openLLM, mteb, mtebViewer];
