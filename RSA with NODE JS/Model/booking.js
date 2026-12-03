const mongoose = require('mongoose');
const visibleFilter = require('../plugins/visibleFilter');
const ReceivedHistorySchema = require('./receivedHistory');

const bookingSchema = new mongoose.Schema({
    workType: { type: String },
    fileNumber: { type: String, unique: true },
    location: { type: String },
    latitudeAndLongitude: { type: String },
    baselocation: { type: mongoose.Schema.Types.ObjectId, ref: 'BaseLocation' },
    showroom: { type: mongoose.Schema.Types.ObjectId, ref: 'Showroom' },
      showroomStaff: {  // Add this field
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ShowroomStaff'
  },
    company: { type: mongoose.Schema.Types.ObjectId, ref: 'Company' },
    totalDistence: { type: Number },
    dropoffLocation: { type: String },
    dropoffLatitudeAndLongitude: { type: String },
    trapedLocation: { type: String },
    serviceType: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceType' },
    customerName: { type: String },
    serviceCategory: { type: String },
    mob1: { type: String },
    mob2: { type: String },
    vehicleType: { type: String },
    brandName: { type: String },
    comments: { type: String },
    customerVehicleNumber: { type: String },
    status: { type: String, default: 'Booking Added' },
    driver: { type: mongoose.Schema.Types.ObjectId, ref: 'Driver' },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'Provider' },
    afterExpenseForProvider: { type: Number },
    afterExpenseForDriver: { type: Number },
    payableAmountForProvider: { type: Number },
    payableAmountForDriver: { type: Number },
    totalAmount: { type: Number },
    receivedAmount: { type: Number, default: 0 },
    receivedAmountStaff: { type: Number, default: 0 },
        receivedAmountDriver: { type: Number, default: 0 },
        receivedAmountShowroom: { type: Number, default: 0 },
        totalAmountShowroom: { type: Number, default: 0 },
multipleReceivedUser:{ type: Boolean },
    givenAmountByStaff: { type: Number, default: 0 },
    receivedAmountByCompany: { type: Number, default: 0 },
    showroomAmount: { type: Number, default: 0 },
    totalDriverDistence: { type: Number },
    driverSalary: { type: Number },
    transferedSalary: { type: Number },
    accidentOption: { type: String },
    insuranceAmount: { type: Number },
    adjustmentValue: { type: Number },
    amountWithoutInsurance: { type: Number },
    createdBy: { type: mongoose.Schema.Types.ObjectId, refPath: 'bookedByModel' },
    bookedByModel: {
        type: String,
        enum: ['Showroom', 'ShowroomStaff', 'Admin', 'Staff', 'Customer']
    },
     showroomApprove:{type:Boolean},
    bookedBy: { type: String },
    pickupDate: { type: Date },
    pickupTime: { type: Date },
    dropoffTime: { type: Date },
    vehicleNumber: { type: String },
    driverSalaryCheck: { type: Boolean },
    compnayAmountCheck: { type: Boolean },
    isWhatsappBooking: { type: Boolean, default: false },
    remark: { type: String },
    totalPoints: { type: Number },
    serviceVehicleNumber: { type: String },
    pickupImages: { type: [String], default: [] },
    dropoffImages: { type: [String], default: [] },
    feedback: [
        {
            questionId: { type: String },
            response: { type: String, enum: ["yes", "no"] },
            yesPoint: { type: Number },
            noPoint: { type: Number }
        }
    ],
    verified: { type: Boolean },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
verifiedAt: Date,
    feedbackCheck: { type: Boolean },
    showroomPointsAwarded: { type: Boolean, default: false }, // showroom booking points given (once, on verify)
    accountantVerified: { type: Boolean },
    cashPending: { type: Boolean },
    approve: { type: Boolean, default: false },
    receivedUser: { type: String },
        previousReceivedUser: { type: String },

    receivedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
        previousReceivedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },

    dummyDriverName: { type: String },
    dummyProviderName: { type: String },
    bookingStatus: { type: String },
    companyName: { type: String },
    pickupImagePending: { type: Boolean },
    dropoffImagePending: { type: Boolean },
    cancelStatus: { type: Boolean },
    cancelReason: { type: String },
    partialPayment: { type: Boolean },
    partialAmount: { type: Number },
    partialReceivedAmountStaff: { type: Boolean },
partialAmountStaff: { type: Number },
    partialPaymentRemark: { type: String },
    cancelKm: { type: Number },
    invoiceNumber: { type: String },
    pickupDistence: { type: String },
    invoiceStatus: { type: Boolean },
    cancelImage: {
        type: String,
    },
    inventoryImage: {
        type: String,
    },
    inventoryImagePending: { type: Boolean },
    notes: { type: mongoose.Schema.Types.ObjectId, ref: 'Notes' },
    rewardAmount: { type: Number },
    discountAmount: { type: Number },
    serviceDue: { type: Boolean },
    receivedHistory: [ReceivedHistorySchema],
    qrImage: { type: String },
    upiPayment: { type: Boolean, default: false },
    upiTransactionId: { type: String },
     driverTotalSalary: {
        type: Number,
        
        default: 0
    },
    archived: { 
        type: Boolean, 
        default: false,
        index: true // Add index for faster queries
    },
    archivedAt: { 
        type: Date 
    },
      whatsappId: { 
        type: String, 
        unique: true,
        sparse: true   // only bookings that came from WhatsApp have one
    },
    upiVerified: { type: Boolean, default: false },
    upiVerifiedAt: { type: Date },
    upiVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Staff' },
    
}, { timestamps: true });
// ADD THESE INDEXES FOR BETTER PERFORMANCE
bookingSchema.index({ createdAt: -1 });
bookingSchema.index({ status: 1, createdAt: -1 });
bookingSchema.index({ archived: 1, createdAt: -1 }); // For archiving
bookingSchema.index({ archived: 1, status: 1 }); // For filtering
// Per-driver / per-company lookups (driver lists, reports). Without these every driver
// query read the whole bookings collection and could freeze the server for minutes.
bookingSchema.index({ driver: 1, status: 1, pickupDate: 1 });
bookingSchema.index({ driver: 1, updatedAt: -1 });
bookingSchema.index({ driver: 1, createdAt: -1 });
bookingSchema.index({ company: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, createdAt: -1 });
bookingSchema.index({ showroom: 1, createdAt: -1 });
bookingSchema.index({ receivedUserId: 1 });
bookingSchema.index({ previousReceivedUserId: 1 });

// When the status last changed — used by the Operations board for "stuck for X min" alerts.
// Set automatically on every status change (save, findOneAndUpdate, updateOne, updateMany).
bookingSchema.add({ statusChangedAt: { type: Date } });
// Our own customer channels: 'customer-app' | 'whatsapp' (empty for office / showroom / partner bookings)
bookingSchema.add({
    bookingSource: { type: String },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
    customerNotifiedStatus: { type: String },
    driverPointsAwarded: { type: Boolean },     // driver booking points given (once, on verify)
    executivePointsAwarded: { type: Boolean },  // executive booking points given (once, on verify)
    photosDeletedAt: { type: Date },     // set when photos were removed with the bulk photo delete
    photosDeletedNote: { type: String },
});
bookingSchema.pre('save', function (next) {
    if (this.isNew || this.isModified('status')) {
        this.statusChangedAt = new Date();
        this.$locals.statusChanged = !this.isNew;
    }
    next();
});
bookingSchema.post('save', function (doc) {
    if (doc.$locals?.statusChanged && doc.bookingSource) require('../services/customerNotify').statusChanged(doc._id);
});
const markStatusChange = function (next) {
    const update = this.getUpdate() || {};
    const changesStatus = Object.prototype.hasOwnProperty.call(update, 'status')
        || (update.$set && Object.prototype.hasOwnProperty.call(update.$set, 'status'));
    if (changesStatus && !Array.isArray(update)) {
        update.$set = update.$set || {};
        update.$set.statusChangedAt = new Date();
        this.setUpdate(update);
    }
    next();
};
bookingSchema.pre(['findOneAndUpdate', 'updateOne', 'updateMany'], markStatusChange);
bookingSchema.post(['findOneAndUpdate', 'updateOne'], function () {
    const u = this.getUpdate() || {};
    if (u.status === undefined && u.$set?.status === undefined) return;
    const q = this.getQuery() || {};
    if (q._id) require('../services/customerNotify').statusChanged(q._id);
});

// ---- Case activity log (Model/bookingEvent.js): who changed the status / driver, and when.
// Runs after the change and never blocks or fails the booking update.
const EVENT_FIELDS = ['status', 'driver', 'provider'];
const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const touchedEventFields = (u) => EVENT_FIELDS.filter((k) => hasOwn(u, k) || hasOwn(u.$set, k));
bookingSchema.post('init', function (doc) {
    doc.$locals.eventOrig = { status: doc.status, driver: doc.driver, provider: doc.provider };
});
bookingSchema.pre('save', function (next) {
    this.$locals.eventIsNew = this.isNew;
    next();
});
bookingSchema.post('save', function (doc) {
    try {
        const events = require('../services/bookingEvents');
        if (doc.$locals.eventIsNew) events.record(doc._id, 'created', { to: doc.status || '' });
        else events.recordChanges(doc._id, doc.$locals.eventOrig, { status: doc.status, driver: doc.driver, provider: doc.provider });
        doc.$locals.eventOrig = { status: doc.status, driver: doc.driver, provider: doc.provider };
    } catch (e) {
        console.error('[bookingEvents]', e.message);
    }
});
bookingSchema.pre(['findOneAndUpdate', 'updateOne'], async function () {
    this._eventsBefore = undefined;
    try {
        const u = this.getUpdate() || {};
        if (Array.isArray(u) || !touchedEventFields(u).length) return;
        // same visibility rules as the update itself: findOneAndUpdate is filtered by visibleFilter, updateOne is not
        const q = { ...this.getQuery() };
        if (this.op === 'updateOne') q._includeHidden = true;
        this._eventsBefore = await this.model.findOne(q).select('status driver provider').lean();
    } catch (e) {
        this._eventsBefore = undefined;
    }
});
bookingSchema.post(['findOneAndUpdate', 'updateOne'], function () {
    try {
        const before = this._eventsBefore;
        if (!before) return;
        const u = this.getUpdate() || {};
        const set = { ...u, ...(u.$set || {}) };
        const after = { status: hasOwn(set, 'status') ? set.status : before.status };
        if (hasOwn(set, 'driver')) after.driver = set.driver;
        if (hasOwn(set, 'provider')) after.provider = set.provider;
        require('../services/bookingEvents').recordChanges(before._id, before, after);
    } catch (e) {
        console.error('[bookingEvents]', e.message);
    }
});

bookingSchema.plugin(visibleFilter);

module.exports = mongoose.model('Booking', bookingSchema);
