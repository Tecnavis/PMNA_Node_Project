/**
 * WhatsApp case intake: company case messages (Europ Assistance, TVS, ...) forwarded to the RSA
 * WhatsApp number (through Tecnavis Connect) or pasted by staff. Each message waits for the
 * office to check and approve before it becomes a booking.
 */
const mongoose = require('mongoose');

// Field keys the reader knows. Label names per field are in services/intakeParser.js (DEFAULT_LABELS).
const FIELD_KEYS = [
    'caseId', 'customerName', 'phone', 'vehicleNumber', 'make', 'model', 'variant', 'vin',
    'problem', 'pickup', 'dropName', 'drop', 'service', 'fleetType', 'eta', 'clientName',
    'amount', // payment work: amount agreed with the customer
];

/** One rule per company that sends cases. */
const intakeRuleSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },            // e.g. "Europ Assistance"
    company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    active: { type: Boolean, default: true },
    casePrefixes: { type: [String], default: [] },                 // e.g. ["TI0", "SI0"]
    keywords: { type: [String], default: [] },                     // e.g. ["Europ Assistance"]
    senders: { type: [String], default: [] },                      // 10-digit numbers allowed to send this company's cases
    extraLabels: { type: mongoose.Schema.Types.Mixed, default: {} }, // { pickup: ["Accident spot"], ... }
    serviceType: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceType', default: null },
    notes: { type: String, default: '' },
}, { timestamps: true });

/** One saved settings record: numbers of RSA staff who may forward cases of any company. */
const intakeSettingSchema = new mongoose.Schema({
    key: { type: String, default: 'main', unique: true },
    staffNumbers: { type: [String], default: [] },
}, { timestamps: true });

const fieldsShape = Object.fromEntries(FIELD_KEYS.map((k) => [k, { type: String, default: '' }]));

/** Every case message received. */
const intakeMessageSchema = new mongoose.Schema({
    source: { type: String, enum: ['whatsapp', 'pasted'], default: 'whatsapp' },
    externalId: { type: String, default: '' },                     // WhatsApp message id (no double entries)
    from: { type: String, default: '' },                           // sender, 10 digits
    senderName: { type: String, default: '' },
    text: { type: String, default: '' },                           // the message exactly as received
    rule: { type: mongoose.Schema.Types.ObjectId, ref: 'IntakeRule', default: null },
    company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    fields: fieldsShape,                                           // what was read from the message
    workType: { type: String, enum: ['RSAWork', 'PaymentWork'], default: 'RSAWork' }, // company case or payment work
    secondaryIds: { type: [String], default: [] },                 // e.g. "SI04086723" after "TI03765321 /"
    extraLines: { type: [String], default: [] },                   // lines that were not "Label: value"
    missing: { type: [String], default: [] },                      // important fields not found
    status: {
        type: String,
        enum: ['review', 'booked', 'duplicate', 'rejected', 'ignored', 'deleted'],
        default: 'review',
        index: true,
    },
    reason: { type: String, default: '' },                         // why duplicate / ignored / rejected
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
    fileNumber: { type: String, default: '' },                     // booking file number once booked
    handledBy: { type: String, default: '' },
    handledByName: { type: String, default: '' },
    handledAt: { type: Date, default: null },
}, { timestamps: true });

intakeMessageSchema.index({ status: 1, createdAt: -1 });
intakeMessageSchema.index({ 'fields.caseId': 1 });
intakeMessageSchema.index({ externalId: 1 }, { partialFilterExpression: { externalId: { $gt: '' } } });

module.exports = {
    FIELD_KEYS,
    IntakeRule: mongoose.models.IntakeRule || mongoose.model('IntakeRule', intakeRuleSchema),
    IntakeSetting: mongoose.models.IntakeSetting || mongoose.model('IntakeSetting', intakeSettingSchema),
    IntakeMessage: mongoose.models.IntakeMessage || mongoose.model('IntakeMessage', intakeMessageSchema),
};
