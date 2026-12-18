const Showroom = require('../Model/showroom');
const Booking = require('../Model/booking');
const { default: mongoose } = require('mongoose');

// ..........................................................................................................
async function calculateNetTotalAmountInHandShowroom(showroomId) {
    try {
        // First aggregation for regular bookings
        const result = await Booking.aggregate([
            {
                $match: {
                    showroom: new mongoose.Types.ObjectId(showroomId),
                    status: 'Order Completed',
                    workType: 'PaymentWork',
                }
            },
            {
                $addFields: {
                    effectiveReceivedAmount: {
                        $ifNull: ["$receivedAmountShowroom", 0] // Handle null/undefined values
                    },
                    effectiveShowroomAmount: {
                        $ifNull: ["$showroomAmount", 0] // Handle null/undefined values
                    }
                }
            },
            {
                $group: {
                    _id: null,
                    netTotalAmount: {
                        $sum: {
                            $subtract: ["$effectiveShowroomAmount", "$effectiveReceivedAmount"]
                        }
                    }
                }
            }
        ]);

        return result[0]?.netTotalAmount || 0;
    } catch (error) {
        console.error('Error calculating net total amount:', error);
        return 0;
    }
}

// Update financial values in showroom side
async function updateShowroomFinancials(showroomId) { // Added showroomId parameter
    try {
        const cashInHand = await calculateNetTotalAmountInHandShowroom(showroomId);
        
        // Prepare the update object
        const updateData = {
            cashInHand,
        };

        const updatedShowroom = await Showroom.findByIdAndUpdate(
            showroomId,
            updateData,
            { new: true }
        );

        return updatedShowroom;
    } catch (error) {
        console.error('Error updating showroom financials:', error);
        throw error;
    }
}

// "Cash in hand" for many showrooms with ONE database query (the old way ran two queries
// per showroom, so a list of 300 showrooms made 600 queries before the page could load).
// ids: list of showroom ids, or null for every showroom. Returns Map(id -> amount).
async function cashInHandForShowrooms(ids = null) {
    const match = { status: 'Order Completed', workType: 'PaymentWork', showroom: { $ne: null } };
    if (ids) match.showroom = { $in: ids.map((id) => new mongoose.Types.ObjectId(String(id))) };
    const rows = await Booking.aggregate([
        { $match: match },
        {
            $group: {
                _id: '$showroom',
                net: { $sum: { $subtract: [{ $ifNull: ['$showroomAmount', 0] }, { $ifNull: ['$receivedAmountShowroom', 0] }] } },
            },
        },
    ]);
    return new Map(rows.map((r) => [String(r._id), r.net || 0]));
}

// Writes the amounts back in one go (only where the stored value changed).
async function saveCashInHand(showrooms, amounts) {
    const ops = [];
    for (const sh of showrooms) {
        const value = amounts.get(String(sh._id)) || 0;
        if ((sh.cashInHand || 0) !== value) {
            ops.push({ updateOne: { filter: { _id: sh._id }, update: { $set: { cashInHand: value } } } });
        }
    }
    if (ops.length) {
        await Showroom.bulkWrite(ops, { ordered: false });
        require('./showroomListCache').clearShowroomListCache();
    }
    return ops.length;
}

/**
 * Adds a fresh cashInHand to each showroom in the list (plain objects or documents) and
 * saves the changed values in the background. Never throws: on error the stored values stay.
 */
async function withFreshCashInHand(showrooms, ids = undefined) {
    try {
        const list = showrooms.map((s) => (s && typeof s.toObject === 'function' ? s.toObject() : s));
        if (!list.length) return list;
        const amounts = await cashInHandForShowrooms(ids ? ids : list.map((s) => s._id));
        saveCashInHand(list, amounts).catch((e) => console.error('saveCashInHand:', e.message));
        return list.map((s) => ({ ...s, cashInHand: amounts.get(String(s._id)) || 0 }));
    } catch (e) {
        console.error('withFreshCashInHand:', e.message);
        return showrooms;
    }
}

// For the full showroom list: update the stored totals in the background (never makes the
// page wait). Runs at most every 2 minutes; matches by showroom id so the database index is used.
let lastCashRefresh = 0;
let cashRefreshRunning = false;
function refreshShowroomCashInBackground(showrooms) {
    if (cashRefreshRunning || Date.now() - lastCashRefresh < 120000 || !showrooms?.length) return;
    lastCashRefresh = Date.now();
    cashRefreshRunning = true;
    const list = showrooms.map((s) => ({ _id: s._id, cashInHand: s.cashInHand }));
    cashInHandForShowrooms(list.map((s) => s._id))
        .then((amounts) => saveCashInHand(list, amounts))
        .catch((e) => console.error('refreshShowroomCashInBackground:', e.message))
        .finally(() => { cashRefreshRunning = false; });
}

module.exports = {
    refreshShowroomCashInBackground,
    calculateNetTotalAmountInHandShowroom,
    updateShowroomFinancials,
    cashInHandForShowrooms,
    saveCashInHand,
    withFreshCashInHand,
};