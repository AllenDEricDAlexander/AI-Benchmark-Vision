import { parquetMetadata, parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { bytes } from '../http';

export async function parquetRows(url: string, limit: number): Promise<Record<string, unknown>[]> {
  const content = await bytes(url, { maxBytes: 4 * 1024 * 1024 });
  const metadata = parquetMetadata(content);
  if (metadata.num_rows > limit) throw new Error('Parquet row bound exceeded: ' + metadata.num_rows);
  const file = Uint8Array.from(content).buffer;
  return parquetReadObjects({ file, compressors }) as Promise<Record<string, unknown>[]>;
}
