// Controller/showroom.js
const Showroom = require('../Model/showroom');
const Booking = require('../Model/booking');
const ShowroomStaff = require('../Model/showroomStaff');
const bcrypt = require('bcrypt');
const { generateShowRoomLink } = require('../utils/generateLink');
const { sendOtp, verifyOtp } = require('../services/otpService');
const { default: mongoose } = require('mongoose');
const jwt = require('jsonwebtoken');
const asyncErrorHandler = require('../Middileware/asyncErrorHandler');
const { StatusCodes } = require('http-status-codes');
const LoggerFactory = require('../utils/logger/LoggerFactory');
const { setVerifiedShowroomsThisMonth } = require('../services/showroomService');
const { updateShowroomFinancials, withFreshCashInHand, refreshShowroomCashInBackground } = require('../services/serviceCenterService');

// Add this helper function at the top
function generateUniqueShowroomId(name, district) {
    const timestamp = Date.now();
    const randomNum = Math.floor(Math.random() * 1000);
    const nameCode = name.substring(0, 3).toUpperCase();
    const districtCode = district ? district.substring(0, 3).toUpperCase() : 'GEN';
    
    return `SR-${districtCode}-${nameCode}-${timestamp}-${randomNum}`;
}

exports.createShowroom = async (req, res) => {
  const routeLogger = LoggerFactory.createChildLogger({
    route: '/showroom',
    handler: 'createShowroom',
  });
  try {
    const {
      name,
      showroomId,
      description,
      location,
      latitudeAndLongitude,
      username,
      password,
      helpline,
      phone,
      mobile,
      state,
      district,
      services,
      addedBy
    } = req.body;

    // Validate showroomId - generate one if not provided
    let finalShowroomId = showroomId;
    if (!showroomId || showroomId.trim() === '') {
      finalShowroomId = generateUniqueShowroomId(name, district);
    }

    // Check if showroomId already exists
    const existingShowroom = await Showroom.findOne({ showroomId: finalShowroomId });
    if (existingShowroom) {
      return res.status(400).json({ 
        message: `Showroom ID "${finalShowroomId}" already exists. Please use a different ID.` 
      });
    }

    // Parse services...
    let parsedServices = {};
    if (services) {
      if (typeof services === 'string') {
        try {
          parsedServices = JSON.parse(services);
        } catch (parseError) {
          return res.status(400).json({ message: 'Invalid services format. Must be a JSON string.' });
        }
      } else if (typeof services === 'object') {
        parsedServices = services;
      }
    }

    const imagePath = req.file ? req.file.filename : null;

    // Generate links first
    // Use the SAME id for the links and the saved showroom (links used to point to a random id)
    const newShowroomId = new mongoose.Types.ObjectId();
    const showroomLinks = generateShowRoomLink({
        _id: newShowroomId.toString(),
        showroomId: finalShowroomId,
        name,
        location,
        image: imagePath,
        helpline,
        phone,
        state,
        district
    });

    // Create showroom with all links
    const showroom = new Showroom({
      _id: newShowroomId,
      name,
      showroomId: finalShowroomId,
      description,
      location,
      latitudeAndLongitude,
      username,
      password,
      helpline,
      phone,
      mobile,
      state,
      district,
      image: imagePath,
      services: {
        serviceCenter: {
          selected: parsedServices.serviceCenter?.selected || false,
          amount: parsedServices.serviceCenter?.amount || null,
        },
        bodyShop: {
          selected: parsedServices.bodyShop?.selected || false,
          amount: parsedServices.bodyShop?.amount || null,
        },
        showroom: {
          selected: parsedServices.showroom?.selected || false,
        },
      },
      // a marketing executive's own showrooms are linked to them automatically
      addedBy: req.user?.role === 'executive' ? req.user.id : (addedBy || null),
      // Set individual link fields
      showroomLink: showroomLinks.webLink,
      mobileDeepLink: showroomLinks.mobileDeepLink,
      universalLink: showroomLinks.universalLink,
      qrData: showroomLinks.qrData,
      // Set links as an object
      links: {
        webLink: showroomLinks.webLink,
        mobileDeepLink: showroomLinks.mobileDeepLink,
        universalLink: showroomLinks.universalLink,
        qrData: showroomLinks.qrData,
        downloadFlowUrl: showroomLinks.downloadFlowUrl,
        downloadLinks: showroomLinks.downloadLinks
      }
    });

    const savedShowroom = await showroom.save();
    require('../services/execWork').onShowroomAdded(savedShowroom); // counts towards "add showrooms" tasks

    routeLogger.info({
      showroomName: savedShowroom.name,
      showroomId: savedShowroom.showroomId,
      mongoId: savedShowroom._id,
      doneBy: req.user || 'unknown'
    }, 'New Showroom added in database successfully.');

    res.status(201).json(savedShowroom);
  } catch (error) {
    console.error('Error creating showroom:', error);
    
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern)[0];
      return res.status(400).json({ 
        message: `Duplicate value error. A showroom with this ${field} already exists.`,
        field: field 
      });
    }
    
    res.status(500).json({ message: error.message });
  }
};
// API to generate staff login link
exports.generateStaffLink = async (req, res) => {
    try {
        const { staffId, showroomId } = req.body;
        const { generateStaffLoginLink } = require('../utils/generateLink');
        const links = await generateStaffLoginLink(staffId, showroomId);
        
        res.json({
            success: true,
            data: links
        });
    } catch (error) {
        console.error('Error generating staff link:', error);
        res.status(500).json({ message: error.message });
    }
};

// Get all showrooms
// Fields the pages that use the full list need (booking form, rewards, showroom payment report).
// Big or private fields (description, image, links, QR data, login details) are left out, so
// the list stays small and fast however many showrooms there are.
const SHOWROOM_LIST_FIELDS =
  'name showroomId location district state latitudeAndLongitude phone mobile helpline ' +
  'rewardPoints bookingPoints bookingPointsForStaff cashInHand services addedBy assignedExecutive createdAt updatedAt';

exports.getShowrooms = async (req, res) => {
  const routeLogger = LoggerFactory.createChildLogger({
    route: '/showroom',
    handler: 'getShowrooms',
  });
  try {
    // Send the list straight away; cash-in-hand totals are refreshed in the background
    // (at most every 2 minutes).
    const showrooms = await Showroom.find().select(SHOWROOM_LIST_FIELDS).maxTimeMS(20000);
    refreshShowroomCashInBackground(showrooms);
    routeLogger.info({ ShowroomCount: showrooms.length }, 'Showrooms fetched.');
    return res.status(200).json(showrooms);
  } catch (error) {
    routeLogger.error({ err: error.message }, 'Error fetching showrooms');
    return res.status(500).json({ message: error.message });
  }
};

exports.getShowroomById = async (req, res) => {
  try {
    const showroom = await Showroom.findById(req.params.id);
    if (!showroom) return res.status(404).json({ message: 'showroom not found' });
    
    // Update financials for this specific showroom
    await updateShowroomFinancials(showroom._id);
    
    res.status(200).json(showroom);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// In your showroom controller
exports.getPaginatedShowrooms = async (req, res) => {
  try {
    let { search, page = 1, limit = 25, addedBy, executive } = req.query;

    page = parseInt(page, 10);
    limit = parseInt(limit, 10);
    const skip = (page - 1) * limit;

    const query = {};

    if (search) {
      const searchQuery = search.trim()
      const regex = require('../utils/bookingSearch').plainRegex(searchQuery); // literal match: symbols like ( + * no longer break the search

      query.$or = [
        { name: regex },
        { phone: regex },
        { email: regex },
        { position: regex },
        { state: regex },
        { district: regex },
        { 'showroomId.name': regex },
      ];
    }

    // Executive showrooms: one executive's (assigned to them, or added by them and not given to someone else),
    // or every showroom that has an executive at all
    if (executive && mongoose.isValidObjectId(executive)) {
      query.$and = [require('../services/execWork').ownerFilter(executive)];
    } else if (addedBy) {
      query.$and = [{ $or: [{ addedBy: { $ne: null } }, { assignedExecutive: { $ne: null } }] }];
    }

    const [totalCount, showrooms] = await Promise.all([
      Showroom.countDocuments(query),
      Showroom.find(query).populate('showroomId').skip(skip).limit(limit),
    ]);

    // bookings count for the whole page in one query (was one query per showroom)
    const ids = showrooms.map((s) => s._id);
    const [countRows, verified, fresh] = await Promise.all([
      Booking.aggregate([{ $match: { showroom: { $in: ids } } }, { $group: { _id: '$showroom', n: { $sum: 1 } } }]),
      setVerifiedShowroomsThisMonth(showrooms),
      withFreshCashInHand(showrooms),
    ]);
    const counts = new Map(countRows.map((r) => [String(r._id), r.n]));
    const cash = new Map(fresh.map((s) => [String(s._id), s.cashInHand]));
    const developedShowrooms = verified.map((s) => ({
      ...s,
      bookingsCount: counts.get(String(s._id)) || 0,
      cashInHand: cash.get(String(s._id)) ?? s.cashInHand,
    }));

    return res.status(200).json({
      success: true,
      message: "Showroom retrieved successfully.",
      data: developedShowrooms,
      page,
      totalPages: Math.ceil(totalCount / limit),
      totalCount
    });

  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
// Get showroom booking statistics with vehicle numbers
exports.getShowroomBookingStats = async (req, res) => {
  try {
    let { search, page = 1, limit = 10 } = req.query;
    
    page = parseInt(page, 10);
    limit = parseInt(limit, 10);
    const skip = (page - 1) * limit;

    const query = {};
    if (search) {
      const searchQuery = search.trim();
      const regex = require('../utils/bookingSearch').plainRegex(searchQuery); // literal match: symbols like ( + * no longer break the search
      query.$or = [
        { name: regex },
        { showroomId: regex },
        { location: regex }
      ];
    }

    // Calculate date for last 2 months
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);

    const totalCountQ = Showroom.countDocuments(query);

    const showroomsQ = Showroom.find(query)
          .select('name showroomId image phone') // Add phone here

      .skip(skip)
      .limit(limit);
    const [totalCount, showrooms] = await Promise.all([totalCountQ, showroomsQ]); // count + page together

    const showroomsWithStats = await Promise.all(
      showrooms.map(async (showroom) => {
        // Total bookings count
        const totalBookings = await Booking.countDocuments({ 
          showroom: showroom._id 
        });

        // Last 2 months bookings count
        const lastTwoMonthsBookingsQ = Booking.countDocuments({
          showroom: showroom._id,
          createdAt: { $gte: twoMonthsAgo }
        });

        // Get vehicle numbers (limited to 50 for performance)
        const recentBookingsQ = Booking.find(
          { showroom: showroom._id },
          { customerVehicleNumber: 1, _id: 0 }
        )
        .sort({ createdAt: -1 })
        .limit(50);
        const [lastTwoMonthsBookings, recentBookings] = await Promise.all([lastTwoMonthsBookingsQ, recentBookingsQ]); // count + page together

        const vehicleNumbers = recentBookings
          .map(booking => booking.customerVehicleNumber)
          .filter(vehicleNum => vehicleNum && vehicleNum.trim() !== '')
          .filter((vehicleNum, index, self) => self.indexOf(vehicleNum) === index); // Remove duplicates

        return {
          _id: showroom._id,
          name: showroom.name,
          showroomId: showroom.showroomId,
          image: showroom.image,
                    phone: showroom.phone, // Add phone here

          totalBookings,
          lastTwoMonthsBookings,
          vehicleNumbers
        };
      })
    );

    res.status(200).json({
      success: true,
      message: "Showroom booking stats retrieved successfully",
      data: showroomsWithStats,
      page,
      totalPages: Math.ceil(totalCount / limit),
      totalCount
    });

  } catch (error) {
    console.error('Error fetching showroom booking stats:', error);
    res.status(500).json({ 
      success: false,
      message: error.message 
    });
  }
};
// Filtered get showrooms endpoint
exports.filterGetShowrooms = async (req, res) => {
  try {
    const { search } = req.query;
    let filter = {};

    if (search) {
      // Case-insensitive search on name, showroomId, or location
      filter = {
        $or: [
          { name: { $regex: search, $options: 'i' } },
          { showroomId: { $regex: search, $options: 'i' } },
          { location: { $regex: search, $options: 'i' } }
        ]
      };
    }
    const showrooms = await withFreshCashInHand(await Showroom.find(filter));
    res.json(showrooms);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.updateShowroom = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name,
      showroomId,
      description,
      location,
      latitudeAndLongitude,
      username,
      password,
      helpline,
      phone,
      mobile,
      state,
      district,
    } = req.body;

    // Parse services if it's a string
    let services = req.body.services;
    if (typeof services === 'string') {
      services = JSON.parse(services);
    }

    const imagePath = req.file ? req.file.filename : null;

    // Get existing showroom first
    const existingShowroom = await Showroom.findById(id);
    if (!existingShowroom) {
      return res.status(404).json({ message: 'Showroom not found' });
    }

    // Generate updated links
    const showroomLinks = generateShowRoomLink({
        _id: existingShowroom._id.toString(),
        showroomId: showroomId || existingShowroom.showroomId,
        name,
        location,
        image: imagePath || existingShowroom.image,
        helpline,
        phone,
        state,
        district
    });

    // Prepare update object
    const updatedFields = {
      name,
      showroomId,
      description,
      location,
      latitudeAndLongitude,
      username,
      phone,
      image: imagePath,
      mobile,
      state,
      district,
      helpline,
      password,
      // Update individual link fields
      showroomLink: showroomLinks.webLink,
      mobileDeepLink: showroomLinks.mobileDeepLink,
      universalLink: showroomLinks.universalLink,
      qrData: showroomLinks.qrData,
      // Update links object
      links: {
        webLink: showroomLinks.webLink,
        mobileDeepLink: showroomLinks.mobileDeepLink,
        universalLink: showroomLinks.universalLink,
        qrData: showroomLinks.qrData,
        downloadFlowUrl: showroomLinks.downloadFlowUrl,
        downloadLinks: showroomLinks.downloadLinks
      },
      services: {
        serviceCenter: {
          selected: services.serviceCenter.selected,
          amount: services.serviceCenter.amount || null,
        },
        bodyShop: {
          selected: services.bodyShop.selected,
          amount: services.bodyShop.amount || null,
        },
        showroom: {
          selected: services.showroom.selected,
        },
      },
    };

    // Remove undefined fields
    Object.keys(updatedFields).forEach(key => {
      if (updatedFields[key] === undefined) {
        delete updatedFields[key];
      }
    });

    const updatedShowroom = await Showroom.findByIdAndUpdate(
      id, 
      updatedFields, 
      { new: true, runValidators: true }
    );

    if (!updatedShowroom) {
      return res.status(404).json({ message: 'Showroom not found' });
    }

    res.json(updatedShowroom);
  } catch (error) {
    console.error('Error updating showroom:', error);
    res.status(500).json({ 
      message: error.message,
      errorDetails: error.errors 
    });
  }
};
// Delete a showroom
exports.deleteShowroom = async (req, res) => {
  try {
    const { id } = req.params;
    const deletedShowroom = await Showroom.findByIdAndDelete(id);
    if (!deletedShowroom) {
      return res.status(404).json({ message: 'Showroom not found' });
    }
    res.json({ message: 'Showroom deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get  Staff
exports.getStaffProfile = async (req, res) => {
  try {
    const staffId = new mongoose.Types.ObjectId(req.user.id)
    const showroomStaff = await ShowroomStaff.findById(staffId).populate('showroomId'); // Populating showroom details

    return res.status(200).json({
      success: true,
      message: "Showroom staff retrieved successfully.",
      data: showroomStaff
    });

  } catch (error) {
    console.log("Error fetching showroom staff:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve showroom staff.",
      error: error.message
    });
  }
};
// Get All Showroom Staff
exports.getAllShowroomStaff = async (req, res) => {
  try {
    // Fetch all showroom staff from the database
    const showroomStaff = await ShowroomStaff.find().populate('showroomId'); // Populating showroom details

    return res.status(200).json({
      success: true,
      message: "Showroom staff retrieved successfully.",
      data: showroomStaff
    });

  } catch (error) {
    console.error("Error fetching showroom staff:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve showroom staff.",
      error: error.message
    });
  }
};

// Get All Showroom Staff
exports.getShowroomStaffs = async (req, res) => {
  const { id } = req.params
  try {
    const pipline = [
      {
        $match: { _id: new mongoose.Types.ObjectId(id) }
      },
      {
        $lookup: {
          from: 'showroomstaffs',
          localField: '_id',
          foreignField: 'showroomId',
          as: 'showroomStaff'
        }
      }
    ]

    const showroomStaff = await Showroom.aggregate(pipline)

    return res.status(200).json({
      success: true,
      message: "Showroom staff retrieved successfully.",
      data: showroomStaff[0].showroomStaff,
      showroomName: showroomStaff[0].name || ""
    });

  } catch (error) {
    console.error("Error fetching showroom staff:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to retrieve showroom staff.",
      error: error.message
    });
  }
};
// DELETE Showroom Staff by ID or phoneNumber
exports.deleteShowroomStaff = async (req, res) => {
  try {
    const { showroomId, staffId } = req.params;

    // Attempt to delete the staff member using the ID and showroomId
    const deletedStaff = await ShowroomStaff.findOneAndDelete({
      _id: staffId,
      showroomId: showroomId,  // Ensure that the staff is associated with the correct showroom
    });

    if (!deletedStaff) {
      return res.status(404).json({
        success: false,
        message: 'Staff member not found',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Staff member deleted successfully',
    });
  } catch (error) {
    console.error('Error deleting staff:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete staff member',
      error: error.message,
    });
  }
};

// send otp for staff 
exports.sendOtpForShowroomStaff = async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    // Check if staff exists
    const showroomStaff = await ShowroomStaff.findOne({ phoneNumber });
    if (!showroomStaff) {
      return res.status(400).json({ message: "Invalid credentials", success: false });
    }

    // Generate JWT token
    // const token = jwt.sign({ id: staff._id }, process.env.JWT_SECRET);

    // generate OTP
    const otpRespose = await sendOtp('+91', phone)
    if (!otpRespose.success) {
      return res.status(400).json({
        success: false,
        message: otpRespose.message
      })
    }

    // Include role and name in the response
    res.status(200).json({
      // token,
      // role: "Staff",
      // name: staff.name,
      success: true,
      message: "OTP sended successfully"
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server error", success: false });
  }
};

// verify otp and login 
// Find the staff record for a phone and the showroom they log in to.
// Returns { error: [status, message] } or { staff, showroom }.
async function findStaffForLogin(phoneInput, showroomAsked) {
  const digits = String(phoneInput || '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return { error: [400, "Enter a valid 10-digit mobile number"] };

  // Staff numbers are stored as numbers; one person may be staff at more than one showroom
  const staffList = await ShowroomStaff.find({ phoneNumber: Number(digits) }).lean();
  if (!staffList.length) {
    return { error: [400, "This number is not registered. Please sign up first."] };
  }

  // Use the showroom the app asked for when this person belongs to it, otherwise the staff member's own showroom.
  // (Older app builds always send one fixed showroom id, so it must not decide the showroom on its own.)
  const asked = mongoose.isValidObjectId(showroomAsked) ? String(showroomAsked) : '';
  const staff = staffList.find((st) => String(st.showroomId) === asked) || staffList.find((st) => st.showroomId) || staffList[0];
  if (!staff.showroomId) {
    // signed up with "not in the list": no showroom yet, can still log in and book
    return { staff, showroom: { _id: null, name: staff.notListedShowroomName || '' }, digits };
  }
  const showroom = await Showroom.findById(staff.showroomId).select('_id name').lean();
  if (!showroom) return { error: [404, "Your service centre was not found. Please contact RSA Kerala."] };
  return { staff, showroom, digits };
}

function staffLoginReply(res, staff, showroom) {
  // Generate JWT token with staff ID included
  const token = jwt.sign({
    id: staff._id,
    staffId: staff._id,  // Explicitly include staffId
    role: "ShowroomStaff",
    name: `${staff.name}`,
    showroomId: showroom._id || null
  }, process.env.JWT_SECRET, { expiresIn: '24h' });

  return res.status(200).json({
    token,
    staffId: staff._id.toString(),
    role: "Staff",
    name: staff.name,
    showroomId: showroom._id ? String(showroom._id) : '',
    showroomName: showroom.name || '',
    notListed: !showroom._id,
    success: true,
    message: "Successfully logged in"
  });
}

// Old one-step login (phone only). Kept so older app builds keep working until
// SHOWROOM_STAFF_OTP_ONLY=true is set on the server; new builds use send-otp + verify.
exports.staffLogin = async (req, res) => {
  try {
    if (String(process.env.SHOWROOM_STAFF_OTP_ONLY || '').toLowerCase() === 'true') {
      return res.status(426).json({ success: false, message: "Please update the RSA Showroom app. Sign in now needs an OTP." });
    }
    const { phoneNumber, phone, showroom } = req.body;
    const found = await findStaffForLogin(phoneNumber || phone, showroom);
    if (found.error) return res.status(found.error[0]).json({ success: false, message: found.error[1] });
    return staffLoginReply(res, found.staff, found.showroom);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({
      message: "Server error",
      success: false
    });
  }
};

// POST /showroom/staff-signin/send-otp { phoneNumber }
exports.staffSendOtp = async (req, res) => {
  try {
    const { phoneNumber, phone, showroom } = req.body || {};
    const found = await findStaffForLogin(phoneNumber || phone, showroom);
    if (found.error) return res.status(found.error[0]).json({ success: false, message: found.error[1] });
    const sent = await sendOtp('+91', found.digits);
    if (!sent.success) return res.status(400).json({ success: false, message: sent.message });
    res.json({ success: true, message: sent.message || 'OTP sent' });
  } catch (err) {
    console.error('[staff otp]', err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// POST /showroom/staff-signin/verify { phoneNumber, otp, showroom? }
exports.staffVerifyOtp = async (req, res) => {
  try {
    const { phoneNumber, phone, showroom, otp } = req.body || {};
    if (!String(otp || '').trim()) return res.status(400).json({ success: false, message: "OTP is not filled" });
    const found = await findStaffForLogin(phoneNumber || phone, showroom);
    if (found.error) return res.status(found.error[0]).json({ success: false, message: found.error[1] });
    const ok = await verifyOtp('+91', found.digits, otp);
    if (!ok.success) return res.status(400).json({ success: false, message: ok.message });
    return staffLoginReply(res, found.staff, found.showroom);
  } catch (err) {
    console.error('[staff otp verify]', err.message);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

exports.showroomStaffSignup = async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const designation = String(req.body.designation || '').trim() || 'Staff';
    const showroomId = String(req.body.showroomId || '').trim();
    const notListed = req.body.notListed === true || req.body.notListed === 'true' || !showroomId;
    const notListedShowroomName = String(req.body.notListedShowroomName || req.body.showroomName || '').trim();
    const notListedPlace = String(req.body.place || req.body.notListedPlace || '').trim();
    const phoneNumber = String(req.body.phone || req.body.phoneNumber || '').replace(/\D/g, '').slice(-10);
    const whatsappNumber = String(req.body.whatsappNumber || '').replace(/\D/g, '').slice(-10) || phoneNumber;

    if (!name) return res.status(400).json({ message: "Name is not filled." });
    if (phoneNumber.length !== 10) return res.status(400).json({ message: "Enter a valid 10-digit mobile number." });

    let linkedShowroom = null;
    if (!notListed) {
      if (!mongoose.isValidObjectId(showroomId) || !(linkedShowroom = await Showroom.findById(showroomId).select('_id name').lean())) {
        return res.status(400).json({ message: "Selected showroom / service centre was not found. Pick it again from the list." });
      }
    } else if (notListedShowroomName.length < 2) {
      return res.status(400).json({ message: "Service centre name is not filled." });
    }

    // Same number already signed up for the same place: ask them to sign in
    const existingUser = await ShowroomStaff.findOne(
      linkedShowroom
        ? { phoneNumber: Number(phoneNumber), showroomId: linkedShowroom._id }
        : { phoneNumber: Number(phoneNumber), showroomId: null }
    ).lean();
    if (existingUser) {
      return res.status(400).json({ message: "This number is already registered. Please sign in." });
    }

    const newUser = await ShowroomStaff.create({
      name,
      phoneNumber,
      whatsappNumber,
      designation,
      ...(linkedShowroom
        ? { showroomId: linkedShowroom._id }
        : { notListedShowroomName, notListedPlace }),
      signupSource: req.body.fromLink ? 'link' : 'app',
    });

    return res.status(201).json({ message: "Signup successful", data: newUser });
  } catch (error) {
    console.error("Error in service centre signup:", error);
    if (error.name === "ValidationError") {
      const first = Object.values(error.errors || {})[0];
      return res.status(400).json({ message: first?.message || error.message });
    }
    return res.status(500).json({ message: "Internal Server Error. Please try again later." });
  }
}

// GET /showroom/public-list — names and places for the sign-up screen (no login needed, no phone numbers)
exports.publicShowroomList = async (req, res) => {
  try {
    // only the small fields are read, then sorted here (the database refuses to sort the
    // full records in memory once they add up to more than 32 MB)
    const list = await Showroom.find({})
      .select('name location district state')
      .limit(3000)
      .lean()
      .maxTimeMS(20000);
    list.sort((x, y) => String(x.name || '').localeCompare(String(y.name || '')));
    res.set('Cache-Control', 'public, max-age=600');
    return res.status(200).json({
      success: true,
      data: list.map((s) => ({ _id: s._id, name: s.name, place: s.district || s.location || '', location: s.location || '' })),
    });
  } catch (error) {
    console.error('publicShowroomList error:', error);
    return res.status(500).json({ success: false, message: 'Could not load the list.' });
  }
};

// Add new staff member
exports.addStaffMember = async (req, res) => {
  try {
    const { name, phoneNumber, whatsappNumber, designation, showroomId } = req.body;

    if (!name || !phoneNumber || !whatsappNumber || !designation || !showroomId) {
      return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    const newStaff = new ShowroomStaff({
      name,
      phoneNumber: phoneNumber,
      whatsappNumber,
      designation,
      showroomId,
    });

    await newStaff.save();

    res.status(201).json({ success: true, data: newStaff, message: 'Staff added successfully' });
  } catch (error) {
    console.error('Error adding staff:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
};
// PUT /showroom/update-staff/:staffId
exports.updateStaffMember = async (req, res) => {
  try {
    const { staffId } = req.params;
    const { name, phoneNumber, whatsappNumber, designation } = req.body;

    // Validate required fields
    if (!name || !phoneNumber || !whatsappNumber || !designation) {
      return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    // Find and update the staff member
    const updatedStaff = await ShowroomStaff.findByIdAndUpdate(
      staffId,
      { name, phoneNumber, whatsappNumber, designation },
      { new: true, runValidators: true }
    );

    if (!updatedStaff) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }

    res.status(200).json({ success: true, data: updatedStaff, message: 'Staff updated successfully' });
  } catch (error) {
    console.error('Error updating staff:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
};

// Login showroom
exports.loginShowroom = async (req, res) => {
  try {
    const { username, password } = req.body;

    if ([username, password].some(field => !field?.trim())) {
      return res.status(400).json({ message: 'All fields are required!', success: false });
    }

    const isShowroomExist = await Showroom.findOne({
      username,
    })

    if (!isShowroomExist) {
      return res.status(404).json({ message: 'Showroom not found!', success: false });
    }

    if (password !== isShowroomExist.password) {
      return res.status(400).json({ message: 'Invalid credentials, invalid password!', success: false });
    }

    const token = jwt.sign({ id: isShowroomExist._id, role: "Showroom", name: isShowroomExist?.name }, process.env.JWT_SECRET);

    const safe = isShowroomExist.toObject();
    delete safe.password; // never send the password back to the browser
    return res.status(200).json({ message: 'Login sucessfull', success: true, data: safe, token });
  } catch (error) {
    console.error("Error in showroom login:", error);

    if (error.name === "ValidationError") {
      return res.status(400).json({ message: error.message });
    }

    return res.status(500).json({ message: "Internal Server Error. Please try again later." });
  }
};
// Universal link handler
exports.redirectToUniversalLink = async (req, res) => {
    try {
        const { id } = req.params;
        const showroom = await Showroom.findById(id);
        
        if (!showroom) {
            return res.status(404).send('Showroom not found');
        }
        
        // Detect user agent
        const userAgent = req.headers['user-agent'] || '';
        const isMobile = /mobile|android|ios/i.test(userAgent);
        
        if (isMobile) {
            // Redirect to Flutter app deep link
            res.redirect(`rsastaff://signIn?showroomId=${id}`);
        } else {
            // Redirect to web dashboard
            const webBaseUrl = process.env.STAFF_DASHBOARD_URL || 'https://showroomstaff.rsakerala.com';
            res.redirect(`${webBaseUrl}/auth/cover-register?showroomId=${id}`);
        }
    } catch (error) {
        console.error('Universal link error:', error);
        res.status(500).send('Internal server error');
    }
};
exports.showroomDashBoardReport = async (req, res) => {
  const { month, year, serviceCategory, showroomId } = req.query;

  try {
    // Validate showroomId first
    if (!showroomId) {
      return res.status(400).json({
        success: false,
        message: "Showroom ID is required"
      });
    }

    if (!mongoose.Types.ObjectId.isValid(showroomId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Showroom ID format"
      });
    }

    const showroomObjectId = new mongoose.Types.ObjectId(showroomId);

    // Initialize query object with showroom filter
    let query = {
      showroom: showroomObjectId
    };

    // Date filtering logic
    if (year) {
      const yearNum = parseInt(year);
      if (month) {
        // Specific month and year provided
        const monthNum = parseInt(month);
        const startDate = new Date(Date.UTC(yearNum, monthNum - 1, 1));
        const endDate = new Date(Date.UTC(yearNum, monthNum, 0, 23, 59, 59, 999));
        query.createdAt = { $gte: startDate, $lte: endDate };
      } else {
        // Only year provided - get whole year
        const startDate = new Date(Date.UTC(yearNum, 0, 1));
        const endDate = new Date(Date.UTC(yearNum, 11, 31, 23, 59, 59, 999));
        query.createdAt = { $gte: startDate, $lte: endDate };
      }
    }

    // Service category filter
    if (serviceCategory) {
      query.serviceCategory = serviceCategory;
    }

    // Get raw booking data
    const bookings = await Booking.find(query)
      .sort({ createdAt: 1 })
      .lean();

    // Aggregation pipelines
    const monthlyTotalsPipeline = [
      { $match: query },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" }
          },
          monthName: { $first: { $dateToString: { format: "%B", date: "$createdAt" } } },
          monthlyTotal: { $sum: "$totalAmount" },
          monthlyBalance: { $sum: "$receivedAmount" },
          count: { $sum: 1 }
        }
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } }
    ];

    const overallTotalsPipeline = [
      { $match: query },
      {
        $group: {
          _id: null,
          wholeTotal: { $sum: "$totalAmount" },
          wholeBalance: { $sum: "$receivedAmount" },
          totalCount: { $sum: 1 }
        }
      }
    ];

    const lifetimeTotalsPipeline = [
      { $match: { showroom: showroomObjectId, serviceCategory } },
      {
        $group: {
          _id: null,
          lifetimeTotal: { $sum: "$totalAmount" },
          lifetimeBalance: { $sum: "$receivedAmount" },
          lifetimeCount: { $sum: 1 }
        }
      }
    ];

    // Execute all aggregations in parallel
    const [monthlyTotals, overallTotals, lifetimeTotals] = await Promise.all([
      Booking.aggregate(monthlyTotalsPipeline),
      Booking.aggregate(overallTotalsPipeline),
      Booking.aggregate(lifetimeTotalsPipeline)
    ]);

    return res.status(200).json({
      success: true,
      filter: {
        showroom: showroomId,
        serviceCategory: serviceCategory || 'All',
        timePeriod: month
          ? `${month}/${year}`
          : year
            ? `Year ${year}`
            : 'All time'
      },
      bookings,
      monthlyTotals,
      overallTotals: overallTotals[0] || { wholeTotal: 0, wholeBalance: 0, totalCount: 0 },
      lifetimeTotals: lifetimeTotals[0] || { lifetimeTotal: 0, lifetimeBalance: 0, lifetimeCount: 0 }
    });

  } catch (error) {
    console.error("Error in showroom dashboard report:", error);

    if (error.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid ID format provided"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Internal Server Error. Please try again later."
    });
  }
};

// get showroomStaff by id 
exports.getShowroomStaffById = async (req, res) => {
  try {
    const showroom = await ShowroomStaff.findById(req.params.id);
    if (!showroom) return res.status(404).json({ message: 'showroom not found' });
    res.status(200).json(showroom);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};