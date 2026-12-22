import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
export const root = resolve('data/generated');
export function current() {
  const name = readFileSync(root + '/current', 'utf8').trim();
  if (!/^[\d-]+$/.test(name)) throw Error('快照标识异常');
  return root + '/' + name;
}
