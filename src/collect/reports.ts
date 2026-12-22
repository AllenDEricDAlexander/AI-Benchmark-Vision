import type { Source } from './contract';
import { radarSource } from './reports/radar';
import { cardsSource } from './reports/model-cards';

export const sources: Source[] = [radarSource, cardsSource];
