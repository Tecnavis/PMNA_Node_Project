const Booking = require('../Model/booking');

async function calculateNetTotalAmountInHand(companyId) {
    const result = await Booking.aggregate([
        {
            $match: {
                company: companyId,
                status: 'Order Completed',
                workType: 'RSAWork',
                    $or: [{ approve: false }, { approve: { $exists: false } }]
            }
        },
        {
            $group: {
                _id: null,
                netTotalAmount: {
                    $sum: {
                        $cond: {
                            if: { $gte: ['$receivedAmountByCompany', '$totalAmount'] }, // If receivedAmountByCompany is greater than or equal to totalAmount
                            then: 0, // Do not add anything (skip this value)
                            else: { $subtract: ['$totalAmount', '$receivedAmountByCompany'] } // Calculate difference if totalAmount > receivedAmountByCompany
                        }
                    }
                }
            }
        }

    ]); 
    return result[0]?.netTotalAmount || 0;
}

// Same amount as calculateNetTotalAmountInHand, for many companies in ONE query. Returns Map(id -> amount).
async function companyCashForIds(ids) {
    const rows = await Booking.aggregate([
        {
            $match: {
                company: { $in: ids },
                status: 'Order Completed',
                workType: 'RSAWork',
                $or: [{ approve: false }, { approve: { $exists: false } }]
            }
        },
        {
            $group: {
                _id: '$company',
                netTotalAmount: {
                    $sum: {
                        $cond: {
                            if: { $gte: ['$receivedAmountByCompany', '$totalAmount'] },
                            then: 0,
                            else: { $subtract: ['$totalAmount', '$receivedAmountByCompany'] }
                        }
                    }
                }
            }
        }
    ]);
    return new Map(rows.map((r) => [String(r._id), r.netTotalAmount || 0]));
}

module.exports = {
    calculateNetTotalAmountInHand,
    companyCashForIds
}