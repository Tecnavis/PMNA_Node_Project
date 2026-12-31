const mongoose = require('mongoose');

/** What people changed in the system (one row per saving request): admin website and the apps.
 *  Only a short, safe summary of each request is kept (never passwords, codes or tokens). */
const activityLogSchema = new mongoose.Schema(
    {
        actor: { role: String, id: String, name: String },
        method: { type: String },
        path: { type: String },
        action: { type: String },   // readable, e.g. "Cancelled a booking"
        category: { type: String }, // booking | money | people | settings | delete | other
        targetId: { type: String },
        status: { type: Number },
        ok: { type: Boolean },
        ip: { type: String },
        device: { type: String },
        app: { type: String },       // Admin website | Driver app | Provider app | Service centre app | Executive app | Customer app | WhatsApp
        caseId: { type: String },    // booking file number, when the change is about a case
        bookingId: { type: String },
        subject: { type: String },   // vehicle · customer, or the driver / provider / service centre it is about
        amount: { type: Number },
        details: { type: String },   // short summary, e.g. "Status: Order Completed · Remark: paid cash"
        fields: { type: [String], default: undefined }, // names of the fields that were sent
        at: { type: Date, default: Date.now },
    },
    { versionKey: false }
);
activityLogSchema.index({ at: -1 });
activityLogSchema.index({ at: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });
activityLogSchema.index({ 'actor.id': 1, at: -1 });
activityLogSchema.index({ category: 1, at: -1 });
activityLogSchema.index({ caseId: 1, at: -1 });
activityLogSchema.index({ app: 1, at: -1 });

module.exports = mongoose.models.ActivityLog || mongoose.model('ActivityLog', activityLogSchema);
