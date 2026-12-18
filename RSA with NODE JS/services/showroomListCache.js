// The service-centre list used by the booking form, Rewards and the showroom payment report.
// - Read from the "showroom_list_covered" index only, so the full (large) records are never opened.
// - Kept in memory for 60 s; cleared whenever a showroom is added, changed or deleted.
// - While a refresh runs, callers get the previous list straight away.
const Showroom = require('../Model/showroom');

const TTL_MS = 60000;
const INDEX = 'showroom_list_covered';
const FIELDS = { _id: 1, name: 1, location: 1, district: 1, latitudeAndLongitude: 1, rewardPoints: 1, cashInHand: 1, 'services.bodyShop.amount': 1 };

let cache = null;
let cachedAt = 0;
let loading = null;
let dirty = false; // a showroom changed: next request waits for the fresh list

function shape(r) {
    return {
        _id: r._id,
        name: r.name,
        location: r.location ?? '',
        district: r.district ?? '',
        latitudeAndLongitude: r.latitudeAndLongitude ?? '',
        rewardPoints: r.rewardPoints ?? 0,
        cashInHand: r.cashInHand ?? 0,
        services: { bodyShop: { amount: r.services?.bodyShop?.amount ?? null } },
    };
}

async function loadFromDb() {
    let rows;
    try {
        rows = await Showroom.find({}, FIELDS).sort({ name: 1 }).hint(INDEX).lean().maxTimeMS(40000);
    } catch (e) {
        // index not built yet (first start after deploy): plain read of the same fields
        console.warn('[showroomListCache] index not ready, reading records:', e.message);
        rows = await Showroom.find({}, FIELDS).lean().maxTimeMS(40000);
        rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    cache = rows.filter((r) => r && r.name).map(shape);
    cachedAt = Date.now();
    return cache;
}

function refresh() {
    if (!loading) loading = loadFromDb().finally(() => { loading = null; });
    return loading;
}

async function getShowroomList() {
    if (dirty || !cache) {
        dirty = false;
        // if a read started before the change, wait for it and read again
        const fresh = loading ? loading.catch(() => {}).then(() => refresh()) : refresh();
        // if the database is slow or down, fall back to the last list we had
        return cache ? fresh.catch(() => cache) : fresh;
    }
    if (Date.now() - cachedAt < TTL_MS) return cache;
    // older than 60 s: send the previous list right away and refresh behind it
    refresh().catch((e) => console.error('[showroomListCache] refresh failed:', e.message));
    return cache;
}

function clearShowroomListCache() {
    dirty = true;
}

module.exports = { getShowroomList, clearShowroomListCache };
