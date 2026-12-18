const mongoose = require('mongoose');

const showroomSchema = new mongoose.Schema({
  name: { type: String, required: true },
  showroomId: { type: String, unique: true },
  description: { type: String },
  location: { type: String, required: true },
  
  latitudeAndLongitude: { type: String, required: true },
  username: { type: String },
  password: { type: String },
  helpline: { type: String },
  phone: { type: String, },
  mobile: { type: String },
  state: { type: String },
  district: { type: String },
  image: { type: String },
  rewardPoints: { type: Number, default: 0 },
  bookingPoints: { type: Number, default: 0 },
  bookingPointsForStaff: { type: Number, default: 0 },
   showroomLink: { type: String },
  mobileDeepLink: { type: String },
  universalLink: { type: String },
  qrData: { type: String },
      downloadFlowUrl: { type: String },


  cashInHand: { type: Number },
  services: {
    serviceCenter: {
      selected: { type: Boolean, default: false },
      amount: { type: Number, default: null }
    },
    bodyShop: {
      selected: { type: Boolean, default: false },
      amount: { type: Number, default: null }
    },
    showroom: {
      selected: { type: Boolean, default: false }
    }
  },
  addedBy: { // Optional reference to Marketing Executive (MX)
    type: mongoose.Schema.Types.ObjectId,
    ref: 'MarketingExecutive',
    default: null
  },
  // Executive who looks after this showroom now, set by admin / staff (empty = the executive who added it)
  assignedExecutive: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Executive',
    default: null,
    index: true
  },
  assignedAt: { type: Date, default: null },
  assignedBy: {
    id: { type: mongoose.Schema.Types.ObjectId, default: null },
    role: { type: String, default: '' },
    name: { type: String, default: '' }
  },
   // FIXED: Change links to Mixed type or a proper schema
  links: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  }
}, {
  timestamps: true // This adds createdAt and updatedAt automatically
});

// Small index holding only what the service-centre lists show. Lists are read from this index
// alone ("covered query"), so they never open the full records, however big those are.
showroomSchema.index(
  { name: 1, _id: 1, location: 1, district: 1, latitudeAndLongitude: 1, rewardPoints: 1, cashInHand: 1, 'services.bodyShop.amount': 1 },
  { name: 'showroom_list_covered' }
);

// Any change to a showroom clears the cached list (services/showroomListCache.js)
const clearListCache = () => { try { require('../services/showroomListCache').clearShowroomListCache(); } catch (e) { /* ignore */ } };
showroomSchema.post('save', clearListCache);
showroomSchema.post(/^(findOneAndUpdate|findOneAndDelete|findOneAndReplace|updateOne|updateMany|deleteOne|deleteMany)$/, clearListCache);
showroomSchema.post('insertMany', clearListCache);

module.exports = mongoose.model('Showroom', showroomSchema);