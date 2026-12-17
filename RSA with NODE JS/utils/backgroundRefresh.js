// Runs a slow "recalculate totals" job in the background instead of making a page wait for it.
// - at most once every `everyMs` per key (opening a list ten times a minute recalculates once)
// - only `concurrency` items at a time, so the database is not flooded
// - errors are logged, never thrown
const last = new Map();
const running = new Set();

function backgroundRefresh(key, items, worker, { everyMs = 120000, concurrency = 4 } = {}) {
    const now = Date.now();
    if (running.has(key) || now - (last.get(key) || 0) < everyMs) return;
    last.set(key, now);
    running.add(key);
    const queue = [...items];
    const lane = async () => {
        while (queue.length) {
            const item = queue.shift();
            try {
                await worker(item);
            } catch (e) {
                console.error(`[backgroundRefresh:${key}]`, e.message);
            }
        }
    };
    Promise.all(Array.from({ length: Math.max(1, concurrency) }, lane)).finally(() => running.delete(key));
}

module.exports = { backgroundRefresh };
