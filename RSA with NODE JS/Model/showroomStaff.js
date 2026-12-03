const mongoose = require('mongoose');

const showroomStaffSchema = new mongoose.Schema({
    designation: {
        type: String,
        trim: true,
        default: 'Staff',
    },
    name: {
        type: String,
        required: true,
        trim: true,
    },
    phoneNumber: {
        type: Number,
        required: true,
    },
    whatsappNumber: {
        type: Number,
        required: true,
    },
    rewardPoints: {
        type: Number,
        default: 0
    },
    // Empty when the person signed up with "my service centre is not in the list"
    showroomId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Showroom',
    },
    notListedShowroomName: { type: String, trim: true },  // the place they typed
    notListedPlace: { type: String, trim: true },
    signupSource: { type: String, enum: ['app', 'link', 'admin'], default: 'admin' },
}, { timestamps: true });

showroomStaffSchema.index({ phoneNumber: 1 });
showroomStaffSchema.index({ showroomId: 1 });

module.exports = mongoose.model('ShowroomStaff', showroomStaffSchema);
