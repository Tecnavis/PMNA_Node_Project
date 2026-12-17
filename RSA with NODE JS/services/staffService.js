const Staff = require('../Model/staff');
const Booking = require('../Model/booking');
const ReceivedDetails = require('../Model/ReceivedDetails');
const mongoose = require('mongoose');

async function calculateTotalAmount(staffId) {
    try {
        const result = await Booking.aggregate([
            {
                $match: {
                    $and: [
                        { 
                            $or: [
                                { 
                                    $and: [
                                        { receivedUserId: new mongoose.Types.ObjectId(staffId) },
                                        { receivedUser: 'Staff' }
                                    ]
                                },
                                { 
                                    $and: [
                                        { previousReceivedUserId: new mongoose.Types.ObjectId(staffId) },
                                        { previousReceivedUser: 'Staff' }
                                    ]
                                }
                            ]
                        },
                        
                        { 
                            $or: [
                                // Regular completed payments
                                { 
                                    cashPending: false,
                                    status: 'Order Completed',
                                    workType: 'PaymentWork'
                                },
                                // Include partial payment bookings with cashPending: true
                                {
                                    cashPending: true,
                                    partialPayment: true,
                                    status: 'Order Completed',
                                    workType: 'PaymentWork'
                                }
                            ]
                        }
                    ]
                }
            },
            {
                $project: {
                    // Convert to numbers if they might be strings
                    receivedAmountStaff: { $toDouble: "$receivedAmountStaff" },
                    givenAmountByStaff: { $toDouble: "$givenAmountByStaff" },
                    // Calculate net amount for both regular and partial payment bookings
                    netAmount: {
                        $subtract: [
                            "$receivedAmountStaff",
                            { $ifNull: ["$givenAmountByStaff", 0] }
                        ]
                    }
                }
            },
            {
                $group: {
                    _id: null,
                    netTotalAmount: {
                        $sum: "$netAmount"
                    }
                }
            }
        ]);

        return result[0]?.netTotalAmount || 0;
    } catch (error) {
        console.error('Error calculating net total amount:', {
            error: error.message,
            staffId: staffId
        });
        return 0;
    }
}

async function calculateReceivedTotalAmount(staffId) {
    try {
        const result = await ReceivedDetails.aggregate([
            {
                $match: {
                    receivedUserId: new mongoose.Types.ObjectId(staffId),
                    receivedUser: 'Staff',
                    fileNumber: 'Advance Deduction'
                }
            },
            {
                $project: {
                    // Convert to numbers if they might be strings
                    receivedAmount: { $toDouble: "$receivedAmount" },
                    givenAmountByStaff: { $toDouble: "$givenAmountByStaff" }
                }
            },
            {
                $group: {
                    _id: null,
                    totalReceived: { $sum: "$receivedAmount" },
                    totalGiven: { $sum: "$givenAmountByStaff" }
                }
            },
            {
                $project: {
                    netTotalAmount: { $subtract: ["$totalReceived", "$totalGiven"] }
                }
            }
        ]);

        const total = result[0]?.netTotalAmount || 0;
        return total;
    } catch (error) {
        console.error('Error calculating received total amount:', {
            error: error.message,
            stack: error.stack,
            staffId: staffId
        });
        return 0;
    }
}

async function calculateNetTotalAmountInHand(staffId) {
    try {
        const [netAmount, receivedAmount] = await Promise.all([
            calculateTotalAmount(staffId),
            calculateReceivedTotalAmount(staffId)
        ]);

        return netAmount + receivedAmount;
    } catch (error) {
        console.error('Error in combined calculation:', error);
        return 0;
    }
}

// Same amount as calculateNetTotalAmountInHand, for many staff in TWO queries (one per collection,
// run together) instead of two per staff member. Returns Map(id -> amount).
async function staffCashForIds(ids) {
    const oids = ids.map((id) => new mongoose.Types.ObjectId(String(id)));
    const [bookingRows, receivedRows] = await Promise.all([
        Booking.aggregate([
            {
                $match: {
                    $and: [
                        {
                            $or: [
                                { receivedUserId: { $in: oids }, receivedUser: 'Staff' },
                                { previousReceivedUserId: { $in: oids }, previousReceivedUser: 'Staff' }
                            ]
                        },
                        {
                            $or: [
                                { cashPending: false, status: 'Order Completed', workType: 'PaymentWork' },
                                { cashPending: true, partialPayment: true, status: 'Order Completed', workType: 'PaymentWork' }
                            ]
                        }
                    ]
                }
            },
            {
                $project: {
                    netAmount: { $subtract: ['$receivedAmountStaff', { $ifNull: ['$givenAmountByStaff', 0] }] },
                    // a booking counts once for each staff member it belongs to (as receiver or previous receiver)
                    staffIds: {
                        $setUnion: [[
                            { $cond: [{ $eq: ['$receivedUser', 'Staff'] }, '$receivedUserId', null] },
                            { $cond: [{ $eq: ['$previousReceivedUser', 'Staff'] }, '$previousReceivedUserId', null] }
                        ]]
                    }
                }
            },
            { $unwind: '$staffIds' },
            { $match: { staffIds: { $in: oids } } },
            { $group: { _id: '$staffIds', net: { $sum: '$netAmount' } } }
        ]),
        ReceivedDetails.aggregate([
            { $match: { receivedUserId: { $in: oids }, receivedUser: 'Staff', fileNumber: 'Advance Deduction' } },
            {
                $group: {
                    _id: '$receivedUserId',
                    totalReceived: { $sum: { $toDouble: '$receivedAmount' } },
                    totalGiven: { $sum: { $toDouble: '$givenAmountByStaff' } }
                }
            },
            { $project: { net: { $subtract: ['$totalReceived', '$totalGiven'] } } }
        ])
    ]);
    const out = new Map();
    for (const r of [...bookingRows, ...receivedRows]) {
        const k = String(r._id);
        out.set(k, (out.get(k) || 0) + (r.net || 0));
    }
    return out;
}

module.exports = {
    staffCashForIds,
    calculateTotalAmount,
    calculateReceivedTotalAmount,
     calculateNetTotalAmountInHand
};