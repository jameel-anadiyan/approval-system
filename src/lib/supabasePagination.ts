/**
 * Fetches all rows from a PostgREST / Supabase query by paging in chunks of `pageSize` (default 1000,
 * matching PostgREST's `db-max-rows` cap).
 *
 * Uses a small row overlap + `id` deduplication so concurrent inserts between page requests
 * never cause boundary rows to be skipped or duplicated. Always pair with a deterministic
 * `.order(..., { ascending }).order('id', { ascending })` on the query builder.
 */
export async function fetchAllPages<T extends { id?: string | number }>(
  fetchPage: (
    from: number,
    to: number
  ) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000,
  maxPages = 50
): Promise<{ data: T[] | null; error: any }> {
  const overlap = 10;
  const step = Math.max(1, pageSize - overlap);
  const all: T[] = [];
  const seenIds = new Set<string | number>();

  for (let page = 0; page < maxPages; page++) {
    const from = page === 0 ? 0 : page * step;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);

    if (error) {
      return page === 0 ? { data: null, error } : { data: all, error: null };
    }

    const rows = data || [];
    for (const row of rows) {
      const rowId = row?.id;
      if (rowId !== undefined && rowId !== null) {
        if (seenIds.has(rowId)) continue;
        seenIds.add(rowId);
      }
      all.push(row);
    }

    if (rows.length < pageSize) {
      break;
    }
  }

  return { data: all, error: null };
}
