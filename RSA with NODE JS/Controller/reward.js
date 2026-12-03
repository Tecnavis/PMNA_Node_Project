const { Reward, RewardFor } = require('../Model/reward');
const ShowroomStaff = require('../Model/showroomStaff');
const Booking = require('../Model/booking');
const Staff = require('../Model/staff');
const Driver = require('../Model/driver');
const Showroom = require('../Model/showroom');
const Redemption = require('../Model/redemption');
const { default: mongoose } = require('mongoose');
const { createAddress } = require('../services/address.service');
const asyncErrorHandler = require('../Middileware/asyncErrorHandler');
const { NotFoundError, BadRequestError } = require('../Middileware/errorHandler');
const { StatusCodes } = require('http-status-codes');
const RewardLedger = require('../Model/rewardLedger');
const { recordPoints, actorOf } = require('../services/rewardLedger');

const USER_MODELS = ['ShowroomStaff', 'Staff', 'Driver', 'Executive', 'Showroom'];
const userModelFor = (type) => {
  switch (type) {
    case 'ShowroomStaff': return ShowroomStaff;
    case 'Staff': return Staff;
    case 'Driver': return Driver;
    case 'Executive': return require('../Model/executive');
    case 'Showroom': return Showroom;
    default: return null;
  }
};

// Courier address for a reward item: parse + check every required field before any points move
// Apps that do not collect an address yet (driver / executive / older builds) send none:
// the redemption is still taken and marked "address missing" so the office calls them.
async function checkedAddress(address) {
  if (!address || (typeof address === 'string' && !address.trim())) return null;
  let a = address;
  if (typeof a === 'string') {
    try { a = JSON.parse(a); } catch (e) { throw new Error('Address is not valid. Please fill it again.'); }
  }
  const Address = require('../Model/address');
  const clean = (v) => String(v ?? '').trim();
  const digits = (v) => clean(v).replace(/\D/g, '').slice(-10);
  const doc = new Address({
    fullName: clean(a.fullName || a.name),
    phone: digits(a.phone),
    whatsappNumber: digits(a.whatsappNumber || a.phone),
    email: clean(a.email) || undefined,
    addressLine1: clean(a.addressLine1 || a.address),
    addressLine2: clean(a.addressLine2) || undefined,
    city: clean(a.city),
    state: clean(a.state) || 'Kerala',
    pinCode: clean(a.pinCode || a.pincode).replace(/\D/g, ''),
    addressType: ['Home', 'Work', 'Other'].includes(a.addressType) ? a.addressType : 'Work',
  });
  try {
    await doc.validate();
  } catch (e) {
    const first = Object.values(e.errors || {})[0];
    throw new Error(first?.message || 'Address is incomplete.');
  }
  return doc;
}

// Create a new reward
exports.createReward = async (req, res) => {
  const { name, price, description, pointsRequired, stock, rewardFor } = req.body;

  try {
    const image = req.file ? req.file.filename : null;

    if (!name || !price || !pointsRequired || !stock || !rewardFor || !description) {
      return res.status(400).json({ message: 'Required fields are missing.' });
    }

    const reward = new Reward({
      name,
      price: +price,
      description,
      pointsRequired: +pointsRequired,
      stock: +stock,
      rewardFor,
      image,
    });

    await reward.save();
    res.status(201).json(reward);

  } catch (error) {
    console.log(error)
    console.log(error.message)
    res.status(500).json({ error: error.message });
  }
};

// Get all rewards
exports.getAllRewards = async (req, res) => {
  try {
    const { rewardFor } = req.query;
    // Define the filter object
    const filter = {};

    // Add rewardFor to the filter if it exists in the query
    if (rewardFor) {
      filter.rewardFor = rewardFor;
    }
    // Fetch rewards based on the filter
    const rewards = await Reward.find(filter).sort({ pointsRequired: -1 });
    res.status(200).json(rewards);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Get a single reward by ID
exports.getRewardById = async (req, res) => {
  try {
    const { id } = req.params;
    const reward = await Reward.findById(id);

    if (!reward) {
      return res.status(404).json({ message: 'Reward not found.' });
    }

    res.status(200).json(reward);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Update a reward
exports.updateReward = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, price, description, pointsRequired, stock, rewardFor, image } = req.body;

    const img = req.file ? req.file.filename : image;

    const updatedReward = await Reward.findByIdAndUpdate(
      id,
      { name, price, description, pointsRequired, stock, rewardFor, image: img },
      { new: true }
    );

    if (!updatedReward) {
      return res.status(404).json({ message: 'Reward not found.' });
    }

    res.status(200).json(updatedReward);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Delete a reward
exports.deleteReward = async (req, res) => {
  try {
    const { id } = req.params;
    const deletedReward = await Reward.findByIdAndDelete(id);

    if (!deletedReward) {
      return res.status(404).json({ message: 'Reward not found.' });
    }

    res.status(200).json({ message: 'Reward deleted successfully.' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.redeemReward = async (req, res) => {
  const src = req.method === 'GET' ? req.query : { ...req.query, ...(req.body || {}) };
  const { rewardId = '', rewardFor, userId, bookingId = '', staffId, userType, address } = src;

  try {
    const tokenRole = req.user?.role || req.user?.user?.role;
    const forWhom = String(userId || staffId || '');
    if (tokenRole === 'executive' || tokenRole === 'Executive') {
      if (forWhom !== String(req.user.id) || (rewardFor || userType) !== 'Executive') {
        return res.status(403).json({ success: false, message: 'You can only redeem your own points.' });
      }
    }
    // App users (driver / service centre staff) can only redeem their own points
    if (['Driver', 'driver', 'ShowroomStaff'].includes(tokenRole) && rewardFor !== 'Showroom' && forWhom !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'You can only redeem your own points.' });
    }

    let redemption

    if (rewardFor === 'Showroom') {
      redemption = await manageRewardRedeemForShowroom(userId, bookingId);
    } else {
      redemption = await manageRewardRedeem(rewardId, userId || staffId, rewardFor || userType, address, req);
    }

    return res.status(201).json({
      success: true,
      data: redemption,
      message: 'Redemption request sent. We will courier your reward after approval.',
    });
  } catch (error) {
    console.error('[REDEEM ERROR]', error);
    const userFacing = /address|PIN|mobile|name|required|Insufficient|stock|not available|not found|Invalid/i.test(error.message || '');
    return res.status(userFacing ? 400 : 500).json({
      success: false,
      message: error.message || 'Internal server error',
      ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
    });
  }
};


const manageRewardRedeem = async (rewardId, userId, rewardFor, address, req) => {
  // reward items are couriered: when an address is sent it must be complete before any points move
  const addressDoc = await checkedAddress(address);
  const session = await mongoose.startSession();
  let historyRedeem = null;

  try {
    await session.withTransaction(async () => {
      if (!mongoose.Types.ObjectId.isValid(rewardId) || !mongoose.Types.ObjectId.isValid(userId)) {
        throw new Error('Invalid reward or staff ID');
      }

      let userModel;
      switch (rewardFor) {
        case 'ShowroomStaff':
          userModel = ShowroomStaff;
          break;
        case 'Staff':
          userModel = Staff;
          break;
        case 'Driver':
          userModel = Driver;
          break;
        case 'Executive':
          userModel = require('../Model/executive');
          break;
        default:
          throw new Error('Invalid user type');
      }

      const [reward, user] = await Promise.all([
        Reward.findById(rewardId).session(session),
        userModel.findById(userId).session(session)
      ]);

      if (!reward) throw new Error('Reward not found');
      if (!user) throw new Error('Staff member not found');
      if (reward.rewardFor !== rewardFor) throw new Error(`This reward is not available for ${rewardFor}`);
      if (reward.stock <= 0) throw new Error('This reward is out of stock');

      let useAblePoints = user.rewardPoints

      if (reward.pointsRequired > useAblePoints) {
        throw new Error(`Insufficient points. Available points (${useAblePoints})`);
      }

      if (addressDoc) await addressDoc.save({ session });

      historyRedeem = new Redemption({
        reward: reward._id,
        user: user._id,
        redeemByModel: rewardFor,
        ...(addressDoc ? { address: addressDoc._id } : {}),
        status: 'pending',
        pointsUsed: reward.pointsRequired,
      });

      reward.stock -= 1;
      user.rewardPoints -= reward.pointsRequired;
      reward.TotalRedeem = (reward.TotalRedeem || 0) + 1;

      await Promise.all([
        historyRedeem.save({ session }),
        reward.save({ session }),
        user.save({ session })
      ]);
    });

    await recordPoints({
      userModel: rewardFor, user: historyRedeem.user, points: -Number(historyRedeem.pointsUsed || 0),
      kind: 'redeem', redemption: historyRedeem._id, note: 'Redeemed a reward item', ...actorOf(req),
    });
    return historyRedeem;
  } catch (err) {
    console.error('[TRANSACTION FAILED]', err);
    throw err;
  } finally {
    session.endSession();
  }
};

const manageRewardRedeemForShowroom = async (showroomId, bookingId) => {
  if (!mongoose.Types.ObjectId.isValid(showroomId) || !mongoose.Types.ObjectId.isValid(bookingId)) {
    throw new Error('Invalid showroom or booking ID.');
  }
  const showroom = await Showroom.findById(showroomId);
  const booking = await Booking.findById(bookingId);

  if (!showroom || !booking) {
    throw new Error('Invalid showroom or booking ID.');
  }
  if (booking.rewardAmount) {
    throw new Error('Rewards have already been redeemed for this booking.');
  }
  if (!(showroom.rewardPoints > 0)) {
    throw new Error(`Insufficient points. Available points (${showroom.rewardPoints || 0})`);
  }

  // A showroom can use up to half of its points on one booking
  const usablePoints = Math.floor(showroom.rewardPoints / 2);
  const pointsToUse = Math.max(0, Math.min(usablePoints, Number(booking.totalAmount) || 0));
  if (pointsToUse <= 0) {
    throw new Error('Nothing to redeem for this booking.');
  }

  booking.rewardAmount = pointsToUse;
  booking.totalAmount -= pointsToUse;
  showroom.rewardPoints -= pointsToUse;

  await Promise.all([booking.save(), showroom.save()]);
  await recordPoints({
    userModel: 'Showroom', user: showroom._id, points: -pointsToUse, kind: 'discount',
    booking: booking._id, fileNumber: booking.fileNumber, note: 'Used as discount on a booking',
  });

  return {
    message: 'Reward applied successfully',
    rewardUsed: pointsToUse,
    updatedBooking: booking,
    updatedShowroom: showroom,
  };
};


// Function for get the redemptions base ont he userId userType
exports.getRedemptions = async (userId, userType) => {
  return Redemption.find({ user: userId })
    .populate('reward')
    .sort({ createdAt: -1 });
};

// Controller for get all redemtions for user
exports.getAllredemationsBaseUserType = async (req, res) => {
  const { userType, userId } = req.query
  try {
    const tokenRole = req.user?.role || req.user?.user?.role;
    if ((tokenRole === 'executive' || tokenRole === 'Executive') && String(userId) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Not allowed' });
    }

    const redemptions = await this.getRedemptions(userId, userType)

    if (!redemptions) {
      return res.status(404).json({
        success: false,
        message: "Not redeems done yet",
      });
    }
    // Sort redemptions by points from lowest to highest
    const sortedRedemptions = redemptions.sort((a, b) => a.points - b.points);


    return res.status(200).json({
      message: "Redemtions fetched success",
      success: true,
      data: sortedRedemptions
    })
  } catch (error) {
    console.log(error.message)
    res.status(500).json({
      success: false,
      message: error.message,
      ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
    });
  }
}

// Controller for get the possible redemable rewards base on userType and reward points
exports.getAllRedeemableRewards = async (req, res) => {
  const { userType, points } = req.query;

  try {
    // Validate required query parameters
    if (!userType || !points) {
      return res.status(400).json({
        success: false,
        message: 'Both userType and points are required query parameters'
      });
    }

    // Validate points is a number
    const numericPoints = Number(points);
    if (isNaN(numericPoints)) {
      return res.status(400).json({
        success: false,
        message: 'Points must be a valid number'
      });
    }

    // Calculate usable points (half of available points)
    const usablePoints = numericPoints / 2;

    // Find rewards that match the user type and are affordable
    const redeemableRewards = await Reward.find({
      rewardFor: userType,
      pointsRequired: { $lte: usablePoints }, // Changed from $gte to $lte (less than or equal)
      stock: { $gt: 0 } // Only include rewards with available stock
    }).sort({ pointsRequired: -1 }); // Sort by points descending

    return res.status(200).json({
      success: true,
      count: redeemableRewards.length,
      usablePoints: usablePoints,
      rewards: redeemableRewards
    });

  } catch (error) {
    console.error('[GET REDEEMABLE REWARDS ERROR]', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to fetch redeemable rewards',
      ...(process.env.NODE_ENV === 'development' && { stack: error.stack })
    });
  }
};

exports.redeemShowroomPoint = async (req, res) => {
  const { showroomId } = req.params;
  const amount = Number(req.body?.rewardAmount);

  try {
    if (!mongoose.Types.ObjectId.isValid(showroomId)) {
      return res.status(400).json({ success: false, message: 'Invalid showroom.' });
    }
    if (!Number.isFinite(amount) || amount === 0) {
      return res.status(400).json({ success: false, message: 'rewardAmount must be a non-zero number.' });
    }

    let showroom;
    if (amount > 0) {
      // Deduct only if enough points (atomic, so two tabs can't overspend)
      showroom = await Showroom.findOneAndUpdate(
        { _id: showroomId, rewardPoints: { $gte: amount } },
        { $inc: { rewardPoints: -amount } },
        { new: true }
      );
      if (!showroom) {
        const s = await Showroom.findById(showroomId).select('rewardPoints');
        if (!s) return res.status(404).json({ success: false, message: 'Showroom not found.' });
        return res.status(400).json({ success: false, message: `Insufficient points. Available points (${s.rewardPoints || 0})` });
      }
    } else {
      // A negative amount returns points (reward reduced when a booking was edited)
      showroom = await Showroom.findByIdAndUpdate(showroomId, { $inc: { rewardPoints: -amount } }, { new: true });
      if (!showroom) return res.status(404).json({ success: false, message: 'Showroom not found.' });
    }

    await recordPoints({
      userModel: 'Showroom', user: showroom._id, points: -amount, kind: 'discount',
      note: amount > 0 ? 'Used as discount on a booking' : 'Discount returned (booking edited)', ...actorOf(req),
    });

    return res.status(200).json({
      success: true,
      message: amount > 0 ? 'Reward point redeemed successfully' : 'Reward points returned',
      rewardUsed: amount,
      updatedShowroom: showroom,
      data: showroom,
    });
  } catch (error) {
    console.error('[REDEEM ERROR]', error);
    return res.status(500).json({ success: false, message: error.message || 'Internal server error' });
  }
};

// Get All redemptions
exports.getAllRedeems = asyncErrorHandler(async (req, res) => {
  const redeems = await Redemption.find()
    .populate('reward')
    .populate('address')
    .sort({ createdAt: -1 })
    .lean();

  // load the people in one query per type (was one query per redemption)
  const idsByModel = {};
  redeems.forEach((r) => {
    if (r.user && r.redeemByModel && mongoose.Types.ObjectId.isValid(String(r.user))) {
      (idsByModel[r.redeemByModel] = idsByModel[r.redeemByModel] || new Set()).add(String(r.user));
    }
  });
  const people = {};
  await Promise.all(Object.entries(idsByModel).map(async ([model, ids]) => {
    if (!mongoose.modelNames().includes(model)) return;
    const list = await mongoose.model(model).find({ _id: { $in: [...ids] } })
      .select('name phone phoneNumber mobile rewardPoints showroomId notListedShowroomName')
      .populate(model === 'ShowroomStaff' ? { path: 'showroomId', select: 'name' } : '')
      .lean();
    list.forEach((u) => { people[`${model}:${u._id}`] = u; });
  }));

  const statusOf = (r) => r.status || (r.rejected ? 'rejected' : r.approval ? 'approved' : 'pending');
  const data = redeems.map((r) => ({
    ...r,
    status: statusOf(r),
    user: people[`${r.redeemByModel}:${r.user}`] || r.user,
  }));

  return res.status(StatusCodes.OK).json({
    success: true,
    message: "All redeems fetched successfully",
    data,
  });
});

// Approve redeem by id
exports.approveRedeemById = asyncErrorHandler(async (req, res) => {
  const { id } = req.params;

  if (!id) {
    throw new BadRequestError('Redemption id is missing.');
  }

  const redemption = await Redemption.findById(id);
  if (!redemption) {
    throw new NotFoundError('Redemption not found');
  }

  if (redemption.approval) {
    throw new BadRequestError('Redemption is already approved');
  }
  if (redemption.rejected) {
    throw new BadRequestError('This redemption was rejected and its points were returned. Ask the user to redeem again.');
  }

  const updatedRedemption = await Redemption.findByIdAndUpdate(
    id,
    {
      approval: true,
      rejected: false,
      status: 'approved',
      approvedAt: new Date(),
      ...(req.body?.adminNote ? { adminNote: String(req.body.adminNote).trim() } : {}),
    },
    { new: true, runValidators: true }
  );

  return res.status(StatusCodes.OK).json({
    success: true,
    message: "Redemption approved successfully",
    data: updatedRedemption,
  });
});

exports.rejectRedeemById = asyncErrorHandler(async (req, res) => {
  const { id } = req.params;

  if (!id || !mongoose.Types.ObjectId.isValid(id)) {
    throw new BadRequestError('Redemption id is missing.');
  }

  // Flip to rejected only once (atomic) so points are never returned twice
  const redemption = await Redemption.findOneAndUpdate(
    { _id: id, rejected: { $ne: true }, status: { $nin: ['dispatched', 'delivered'] } },
    {
      approval: false, rejected: true, status: 'rejected', rejectedAt: new Date(),
      ...(req.body?.adminNote ? { adminNote: String(req.body.adminNote).trim() } : {}),
    },
    { new: true }
  );
  if (!redemption) {
    const exists = await Redemption.exists({ _id: id });
    if (!exists) throw new NotFoundError('Redemption not found');
    throw new BadRequestError('This redemption is already rejected, or the reward has already been sent.');
  }

  // Return the points to the user and the item to stock
  let refunded = 0;
  const reward = await Reward.findById(redemption.reward);
  if (reward) {
    refunded = Number(redemption.pointsUsed) || Number(reward.pointsRequired) || 0;
    await Reward.updateOne({ _id: reward._id }, { $inc: { stock: 1, TotalRedeem: -1 } });
    const modelName = redemption.redeemByModel;
    if (refunded > 0 && modelName && mongoose.modelNames().includes(modelName)) {
      await mongoose.model(modelName).updateOne({ _id: redemption.user }, { $inc: { rewardPoints: refunded } });
      await recordPoints({
        userModel: modelName, user: redemption.user, points: refunded, kind: 'refund',
        redemption: redemption._id, note: `Redemption rejected${redemption.adminNote ? ': ' + redemption.adminNote : ''}`, ...actorOf(req),
      });
    }
  }

  return res.status(StatusCodes.OK).json({
    success: true,
    message: refunded ? `Redemption rejected — ${refunded} points returned` : "Redemption rejected successfully",
    data: redemption,
  });
});

// POST /reward/redeems/delete  { ids: [...] }   (main admin only)
// Deletes reward requests. Requests not yet sent (new / approved) give the points back and
// return the item to stock first; rejected ones were already refunded; sent / delivered ones
// are deleted without a refund (the reward was given).
exports.deleteRedeems = asyncErrorHandler(async (req, res) => {
  const role = req.user?.user?.role || req.user?.role;
  if (role !== 'Admin') return res.status(403).json({ success: false, message: 'Only the admin can delete reward requests.' });
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [req.body?.id]).map(String).filter((x) => mongoose.Types.ObjectId.isValid(x));
  if (!ids.length) throw new BadRequestError('Select the requests to delete.');
  if (ids.length > 500) throw new BadRequestError('Delete at most 500 at a time.');

  let deleted = 0, refundedPoints = 0, refundedPeople = 0;
  for (const id of ids) {
    // delete first (atomic), then refund from the deleted copy: a request can never be refunded twice
    const r = await Redemption.findOneAndDelete({ _id: id });
    if (!r) continue;
    deleted++;
    const status = r.status || (r.rejected ? 'rejected' : r.approval ? 'approved' : 'pending');
    if (r.rejected || ['rejected', 'dispatched', 'delivered'].includes(status)) continue;
    const reward = await Reward.findById(r.reward).select('pointsRequired').lean();
    const points = Number(r.pointsUsed) || Number(reward?.pointsRequired) || 0;
    if (reward) {
      await Reward.updateOne({ _id: reward._id }, { $inc: { stock: 1 } });
      await Reward.updateOne({ _id: reward._id, TotalRedeem: { $gt: 0 } }, { $inc: { TotalRedeem: -1 } });
    }
    const modelName = r.redeemByModel;
    if (points > 0 && modelName && mongoose.modelNames().includes(modelName)) {
      const done = await mongoose.model(modelName).updateOne({ _id: r.user }, { $inc: { rewardPoints: points } });
      if (done.matchedCount) {
        refundedPoints += points;
        refundedPeople++;
        await recordPoints({
          userModel: modelName, user: r.user, points, kind: 'refund',
          note: 'Reward request deleted by RSA office - points returned', ...actorOf(req),
        });
      }
    }
  }
  return res.status(StatusCodes.OK).json({
    success: true,
    deleted, refundedPoints, refundedPeople,
    message: `${deleted} request${deleted === 1 ? '' : 's'} deleted${refundedPoints ? `, ${refundedPoints} points returned` : ''}.`,
  });
});

// ---------------------------------------------------------------------------
// Delivery workflow, history, admin grant
// ---------------------------------------------------------------------------

// PATCH /reward/dispatch-redeem/:id  { courierName, trackingNumber, adminNote }
exports.dispatchRedeemById = asyncErrorHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) throw new BadRequestError('Redemption id is missing.');
  const courierName = String(req.body?.courierName || '').trim();
  const trackingNumber = String(req.body?.trackingNumber || '').trim();
  if (!courierName) throw new BadRequestError('Courier name is not filled.');

  const updated = await Redemption.findOneAndUpdate(
    { _id: id, status: { $in: ['approved', 'pending'] }, rejected: { $ne: true } },
    {
      status: 'dispatched', approval: true, dispatchedAt: new Date(), courierName, trackingNumber,
      ...(req.body?.adminNote ? { adminNote: String(req.body.adminNote).trim() } : {}),
    },
    { new: true }
  );
  if (!updated) throw new BadRequestError('Only pending or approved redemptions can be marked as sent.');
  return res.status(StatusCodes.OK).json({ success: true, message: 'Marked as sent by courier', data: updated });
});

// PATCH /reward/deliver-redeem/:id
exports.deliverRedeemById = asyncErrorHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) throw new BadRequestError('Redemption id is missing.');
  const updated = await Redemption.findOneAndUpdate(
    { _id: id, status: { $in: ['approved', 'dispatched'] }, rejected: { $ne: true } },
    { status: 'delivered', approval: true, deliveredAt: new Date(), ...(req.body?.adminNote ? { adminNote: String(req.body.adminNote).trim() } : {}) },
    { new: true }
  );
  if (!updated) throw new BadRequestError('Only approved or sent redemptions can be marked as delivered.');
  return res.status(StatusCodes.OK).json({ success: true, message: 'Marked as delivered', data: updated });
});

// GET /reward/pending-count — for the dashboard alert
exports.getPendingRedeemCount = asyncErrorHandler(async (req, res) => {
  const [pending, approved, dispatched] = await Promise.all([
    Redemption.countDocuments({ rejected: { $ne: true }, approval: { $ne: true }, status: { $in: ['pending', null] } }),
    Redemption.countDocuments({ status: 'approved' }),
    Redemption.countDocuments({ status: 'dispatched' }),
  ]);
  const latest = await Redemption.findOne({ rejected: { $ne: true }, approval: { $ne: true } })
    .sort({ createdAt: -1 }).select('createdAt').lean();
  return res.status(StatusCodes.OK).json({ success: true, pending, toSend: approved, onTheWay: dispatched, latestAt: latest?.createdAt || null });
});

// GET /reward/history?userType=Driver&userId=...  (admin site: anyone; apps: only their own)
exports.getPointsHistory = asyncErrorHandler(async (req, res) => {
  const tokenRole = req.user?.role || req.user?.user?.role;
  const adminSite = ['Admin', 'Staff'].includes(tokenRole);
  const userType = String(req.query.userType || '');
  const userId = String(req.query.userId || (adminSite ? '' : req.user?.id || ''));
  if (!USER_MODELS.includes(userType) || !mongoose.Types.ObjectId.isValid(userId)) {
    throw new BadRequestError('userType and userId are required.');
  }
  if (!adminSite && String(userId) !== String(req.user?.id) && !(tokenRole === 'Showroom' && userType === 'Showroom')) {
    return res.status(403).json({ success: false, message: 'You can only see your own points.' });
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const [rows, user] = await Promise.all([
    RewardLedger.find({ userModel: userType, user: userId }).sort({ createdAt: -1 }).limit(limit).lean(),
    userModelFor(userType).findById(userId).select('name rewardPoints').lean(),
  ]);
  const totals = await RewardLedger.aggregate([
    { $match: { userModel: userType, user: new mongoose.Types.ObjectId(userId) } },
    { $group: { _id: null, earned: { $sum: { $cond: [{ $gt: ['$points', 0] }, '$points', 0] } }, used: { $sum: { $cond: [{ $lt: ['$points', 0] }, '$points', 0] } } } },
  ]);
  return res.status(StatusCodes.OK).json({
    success: true,
    balance: Number(user?.rewardPoints || 0),
    name: user?.name || '',
    earned: totals[0]?.earned || 0,
    used: Math.abs(totals[0]?.used || 0),
    data: rows,
  });
});

// GET /reward/my-points — app users: current points + last 30 changes
exports.getMyPoints = asyncErrorHandler(async (req, res) => {
  const role = req.user?.role || req.user?.user?.role;
  const map = { ShowroomStaff: 'ShowroomStaff', Driver: 'Driver', driver: 'Driver', executive: 'Executive', Executive: 'Executive', Showroom: 'Showroom' };
  const userType = map[role];
  if (!userType) throw new BadRequestError('Points are not available for this login.');
  const userId = req.user.id || req.user._id;
  const [user, rows, redemptions] = await Promise.all([
    userModelFor(userType).findById(userId).select('name rewardPoints').lean(),
    RewardLedger.find({ userModel: userType, user: userId }).sort({ createdAt: -1 }).limit(30).lean(),
    Redemption.find({ user: String(userId) }).populate('reward', 'name image pointsRequired').sort({ createdAt: -1 }).limit(30).lean(),
  ]);
  return res.status(StatusCodes.OK).json({
    success: true,
    userType,
    rewardPoints: Number(user?.rewardPoints || 0),
    history: rows,
    redemptions,
  });
});

// POST /reward/grant  { userType, userId, points, reason, password }
// Admin only, and only after re-entering the admin login password. Points can be + or -.
exports.grantPoints = asyncErrorHandler(async (req, res) => {
  const bcrypt = require('bcrypt');
  const Admin = require('../Model/admin');
  const role = req.user?.user?.role || req.user?.role;
  if (role !== 'Admin') return res.status(403).json({ success: false, message: 'Only the admin can give points directly.' });

  const { userType, userId, password } = req.body || {};
  const points = Math.trunc(Number(req.body?.points));
  const reason = String(req.body?.reason || '').trim();
  if (!USER_MODELS.includes(userType) || !mongoose.Types.ObjectId.isValid(userId)) throw new BadRequestError('Select who should get the points.');
  if (!Number.isFinite(points) || points === 0) throw new BadRequestError('Points is not filled (use a minus sign to take points away).');
  if (Math.abs(points) > 100000) throw new BadRequestError('Points must be under 1,00,000 in one go.');
  if (reason.length < 3) throw new BadRequestError('Reason is not filled.');
  if (!password) throw new BadRequestError('Password is not filled.');

  const admin = await Admin.findById(req.user.id || req.user._id).select('password email').lean();
  if (!admin || !admin.password || !(await bcrypt.compare(String(password), admin.password))) {
    return res.status(401).json({ success: false, message: 'Wrong password. Points were not changed.' });
  }

  const Model = userModelFor(userType);
  const filter = { _id: userId };
  if (points < 0) filter.rewardPoints = { $gte: Math.abs(points) }; // never below zero
  const updated = await Model.findOneAndUpdate(filter, { $inc: { rewardPoints: points } }, { new: true }).select('name rewardPoints').lean();
  if (!updated) {
    const exists = await Model.findById(userId).select('rewardPoints').lean();
    if (!exists) throw new NotFoundError('That person was not found.');
    throw new BadRequestError(`Cannot take away more than they have (${exists.rewardPoints || 0} points).`);
  }

  await recordPoints({
    userModel: userType, user: userId, points, kind: 'admin',
    note: reason, by: String(admin._id), byName: admin.email || 'Admin',
  });
  try {
    require('../services/audit').recordAction?.(req, { action: 'reward.grant', target: `${userType}:${userId}`, detail: `${points} pts — ${reason}` });
  } catch (e) { /* audit is optional */ }

  return res.status(StatusCodes.OK).json({
    success: true,
    message: `${points > 0 ? 'Added' : 'Took away'} ${Math.abs(points)} points ${points > 0 ? 'to' : 'from'} ${updated.name || 'the account'}. New balance: ${updated.rewardPoints}.`,
    data: updated,
  });
});
