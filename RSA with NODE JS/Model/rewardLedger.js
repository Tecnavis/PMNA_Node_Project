const mongoose = require('mongoose');

// Every change to someone's reward points, so points in and out can always be checked.
const rewardLedgerSchema = new mongoose.Schema({
    userModel: { type: String, enum: ['Showroom', 'ShowroomStaff', 'Staff', 'Driver', 'Executive'], required: true },
    user: { type: mongoose.Schema.Types.ObjectId, required: true },
    points: { type: Number, required: true },          // + added, - used
    kind: {
        type: String,
        enum: ['booking', 'visit', 'feedback', 'redeem', 'refund', 'admin', 'discount'],
        required: true,
    },
    note: { type: String, trim: true, default: '' },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    fileNumber: { type: String },
    redemption: { type: mongoose.Schema.Types.ObjectId, ref: 'Redemption' },
    by: { type: String },        // who did it (admin / staff id)
    byName: { type: String },
}, { timestamps: true });

rewardLedgerSchema.index({ userModel: 1, user: 1, createdAt: -1 });
rewardLedgerSchema.index({ kind: 1, createdAt: -1 });

module.exports = mongoose.model('RewardLedger', rewardLedgerSchema);
