const mongoose = require('mongoose');

/** Every login attempt (admin website and the apps), kept for a year. Passwords and codes are never stored. */
const loginEventSchema = new mongoose.Schema(
    {
        kind: { type: String, enum: ['admin', 'staff', 'driver', 'provider', 'service-centre', 'service-centre-staff', 'executive', 'customer'], required: true },
        userId: { type: String },
        name: { type: String },
        login: { type: String }, // email / user name typed
        success: { type: Boolean, required: true },
        reason: { type: String }, // wrong-password | unknown-user | otp-sent | otp-wrong | ok
        ip: { type: String },
        device: { type: String },
        at: { type: Date, default: Date.now },
    },
    { versionKey: false }
);
loginEventSchema.index({ at: -1 });
loginEventSchema.index({ at: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });
loginEventSchema.index({ userId: 1, at: -1 });

module.exports = mongoose.models.LoginEvent || mongoose.model('LoginEvent', loginEventSchema);
