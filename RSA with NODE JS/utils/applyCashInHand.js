// Puts freshly worked-out "cash in hand" amounts on a list of documents and saves only the ones
// that changed, in one write in the background (was: one save per row before the page could load).
function applyCashInHand(Model, docs, amounts) {
    const ops = [];
    for (const d of docs) {
        const value = amounts.get(String(d._id)) || 0;
        if ((d.cashInHand || 0) !== value) {
            ops.push({ updateOne: { filter: { _id: d._id }, update: { $set: { cashInHand: value } } } });
        }
        d.cashInHand = value;
    }
    if (ops.length) {
        Model.bulkWrite(ops, { ordered: false }).catch((e) => console.error(`[cashInHand:${Model.modelName}]`, e.message));
    }
    return docs;
}

module.exports = { applyCashInHand };
