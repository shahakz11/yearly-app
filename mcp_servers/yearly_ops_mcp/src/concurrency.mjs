/**
 * Run an async worker over `items` with at most `concurrency` in-flight calls,
 * preserving the exact input order in the returned array.
 */
export async function mapWithConcurrency(items, concurrency, worker) {
  const list = Array.from(items);
  if (list.length === 0) return [];

  const limit = Math.max(1, Math.min(Math.floor(Number(concurrency) || 1), list.length));
  const results = new Array(list.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < list.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(list[index], index);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
  return results;
}
