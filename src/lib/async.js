/**
 * Runs `fn` over `items` with at most `limit` calls in flight.
 * Never rejects: each result is `{ item, value }` or `{ item, error }`, in input order.
 */
export async function mapSettled(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { item: items[index], value: await fn(items[index]) };
      } catch (error) {
        results[index] = { item: items[index], error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
