const mongoose = require('mongoose');

const redemptionSchema = new mongoose.Schema({
    reward: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Reward',
        required: true,
    },
    user: {
        type: String,
        required: true,
        refPath: 'bookedByModel'
    },
    redeemByModel: {
        type: String,
        enum: ['Showroom', 'ShowroomStaff', 'Staff', "Driver", 'Executive']
    },
    approval: {
        type: Boolean,
        default: false
    },
    rejected: {               // set when an admin rejects (approval alone can't tell rejected from pending)
        type: Boolean,
        default: false
    },
    address: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Address',
    },
    // Delivery workflow: pending -> approved -> dispatched -> delivered (or rejected, points returned)
    status: {
        type: String,
        enum: ['pending', 'approved', 'dispatched', 'delivered', 'rejected'],
        default: 'pending',
    },
    pointsUsed: { type: Number, default: 0 },
    courierName: { type: String, trim: true },
    trackingNumber: { type: String, trim: true },
    adminNote: { type: String, trim: true },
    approvedAt: { type: Date },
    dispatchedAt: { type: Date },
    deliveredAt: { type: Date },
    rejectedAt: { type: Date },
}, { timestamps: true });

redemptionSchema.index({ status: 1, createdAt: -1 });
redemptionSchema.index({ user: 1, createdAt: -1 });

const Redemption = mongoose.model('Redemption', redemptionSchema);

module.exports = Redemption
