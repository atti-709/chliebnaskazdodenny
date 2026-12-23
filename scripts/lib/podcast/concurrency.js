/**
 * Runs an async function over all items, at most `limit` at a time. One failure does
 * not stop the others.
 * @param {Array} items - Items to process
 * @param {number} limit - Maximum number of parallel calls
 * @param {(item: any) => Promise<any>} fn - Processes one item
 * @returns {Promise<Array<{item: any, value?: any, error?: Error}>>} Results in item order
 */
export async function mapWithLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0

  const worker = async () => {
    while (next < items.length) {
      const index = next++
      const item = items[index]
      try {
        results[index] = { item, value: await fn(item) }
      } catch (error) {
        results[index] = { item, error }
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
