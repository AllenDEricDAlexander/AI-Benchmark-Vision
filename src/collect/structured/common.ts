import { parquetMetadata, parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

export type Row = Record<string, unknown>;

export async function parquetRows(data: Buffer, maximumRows = 100_000): Promise<Row[]> {
  const metadata = parquetMetadata(data);
  const total = Number(metadata.num_rows);
  if (!Number.isSafeInteger(total) || total < 1 || total > maximumRows) {
    throw new Error(`Unexpected parquet row count: ${total}`);
  }
  const file = {
    byteLength: data.byteLength,
    slice(start: number, end?: number) {
      return Uint8Array.from(data.subarray(start, end)).buffer;
    },
  };
  const rows = await parquetReadObjects({ file, metadata, compressors });
  if (rows.length !== total)
    throw new Error(`Parquet row count mismatch: expected ${total}, got ${rows.length}`);
  return rows;
}

export function asNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'bigint' && typeof value !== 'string') return undefined;
  if (typeof value === 'string' && !value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function asDate(value: unknown): string | undefined {
  const date = asText(value)?.slice(0, 10);
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined;
}

export function note(fields: Array<[string, unknown]>): string {
  return fields
    .filter(
      ([, value]) => value !== null && value !== undefined && !(typeof value === 'string' && !value.trim()),
    )
    .map(([name, value]) => `${name}: ${String(value)}`)
    .join(' | ');
}

export function displayName(identifier: string): string {
  return identifier.replace(/_/g, ' ').replace(/\b[a-z]/g, (character) => character.toUpperCase());
}

export const ccBy4 = 'CC BY 4.0';
export const ccBy4Url = 'https://creativecommons.org/licenses/by/4.0/';
