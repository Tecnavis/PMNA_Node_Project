// Records reward point changes. Never throws: a failed history line must not undo or block
// the points change itself.
const RewardLedger = require('../Model/rewardLedger');

async function recordPoints(entry) {
    try {
        const pts = Number(entry?.points);
        if (!entry?.user || !entry?.userModel || !Number.isFinite(pts) || pts === 0) return null;
        return await RewardLedger.create({ ...entry, points: pts });
    } catch (e) {
        console.error('reward ledger write failed:', e.message);
        return null;
    }
}

function actorOf(req) {
    const u = req?.user || {};
    return {
        by: String(u.id || u._id || ''),
        byName: u.name || u.user?.name || u.email || '',
    };
}

module.exports = { recordPoints, actorOf };
