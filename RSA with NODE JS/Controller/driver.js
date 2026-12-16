const { emitOps } = require('../config/socket');
// controllers/driver.controller.js
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { phoneVariants } = require('../utils/phone');
const Driver = require('../Model/driver');
const Leaves = require('../Model/leaves');
const Booking = require('../Model/booking');
const { sendOtp, verifyOtp } = require('../services/otpService');
const { updateDriverFinancials, updateScheduledBookingsForDriver, updateScheduledBookingsForDrivers } = require('../services/driverService');
const Expense = require('../Model/expense'); // Adjust path as needed
const Advance = require('../Model/advance'); // If you use advances
const { default: mongoose } = require('mongoose');
const ReceivedDetails = require('../Model/ReceivedDetails'); // If you use advances
const SettlementTransaction = require('../Model/settlementTransaction');


exports.createDriver = async (req, res) => {
  try {
    const { name, idNumber, phone, personalPhoneNumber, password, vehicle } = req.body;

    const parsedVehicleDetails = typeof vehicle === 'string' ? JSON.parse(vehicle) : vehicle

    const nameIsExist = await Driver.findOne({ $or: [{ phone }, { personalPhoneNumber }] });

    if (nameIsExist) {
      return res.status(400).json({
        message: "Driver already exists in the database.",
        success: false,
      });
    }

    const vehicleData = Array.isArray(parsedVehicleDetails)
      ? parsedVehicleDetails.map(v => ({
        serviceType: v.id, // Map 'id' to 'serviceType'
        basicAmount: v.basicAmount,
        kmForBasicAmount: v.kmForBasicAmount,
        overRideCharge: v.overRideCharge,
        vehicleNumber: v.vehicleNumber,
      }))
      : [];

    const driver = new Driver({
      name,
      idNumber,
      phone,
      personalPhoneNumber,
      password,
      image: req.file ? req.file.filename : null,
      vehicle: vehicleData,
    });

    await driver.save();
    res.status(201).json(driver);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.getDrivers = async (req, res) => {
  try {
    const { serviceTypeId } = req.query;
    
    let query = {};
    if (serviceTypeId) {
      query = {
        'vehicle.serviceType': serviceTypeId
      };
    }

    const drivers = await Driver.find(query).populate('vehicle.serviceType').lean();
    const driverIds = drivers.map(driver => driver._id);

    // one update for all drivers (was one full scan per driver)
    await updateScheduledBookingsForDrivers(driverIds);

    // Update financials as before
    await Promise.all(
      drivers.map(driver =>
        updateDriverFinancials(
          driver._id,
          drivers.filter(d => String(d._id) === String(driver._id))[0].advance || 0
        )
      )
    );

    const today = new Date();
    const startOfDay = new Date(today.setHours(0, 0, 0, 0));
    const endOfDay = new Date(today.setHours(23, 59, 59, 999));

    // Fetch leaves for today
    const leaves = await Leaves.find({
      driver: { $in: driverIds },
      leaveDate: { $gte: startOfDay, $lt: endOfDay }
    }).lean();

    // Fetch the last booking data with service name only
    const lastBookings = await Booking.aggregate([
      { $match: { driver: { $in: driverIds } } },
      { $project: { driver: 1, status: 1, vehicleNumber: 1, serviceType: 1, updatedAt: 1 } },
      { $sort: { updatedAt: -1 } },
      {
        $group: {
          _id: "$driver",
          status: { $first: "$status" },
          vehicleNumber: { $first: "$vehicleNumber" },
          serviceType: { $first: "$serviceType" }
        }
      },
      {
        $lookup: {
          from: "servicetypes",
          localField: "serviceType",
          foreignField: "_id",
          as: "serviceTypeDetails",
          pipeline: [
            {
              $project: {
                serviceName: 1 // Only fetch serviceName field
              }
            }
          ]
        }
      },
      {
        $unwind: {
          path: "$serviceTypeDetails",
          preserveNullAndEmptyArrays: true
        }
      },
      {
        $addFields: {
          serviceTypeName: "$serviceTypeDetails.serviceName"
        }
      }
    ]);

    // Convert to lookup maps for fast access
    const leaveSet = new Set(leaves.map(leave => leave.driver.toString()));
    const bookingMap = new Map();
    
    lastBookings.forEach(booking => {
      bookingMap.set(booking._id.toString(), {
        status: booking.status,
        vehicleNumber: booking.vehicleNumber,
        serviceTypeName: booking.serviceTypeName || null
      });
    });

    // Update driver collection with the last booking information
    await Promise.all(
      drivers.map(async (driver) => {
        const bookingInfo = bookingMap.get(driver._id.toString());
        if (bookingInfo) {
          // Update driver document with last booking info
          await Driver.findByIdAndUpdate(driver._id, {
            $set: {
              lastBookingStatus: bookingInfo.status,
              lastVehicleNumber: bookingInfo.vehicleNumber,
              lastServiceType: bookingInfo.serviceTypeName // Store only service name string
            }
          });
        }
      })
    );

    // Merge data into driver objects for response
    const updatedDrivers = drivers.map(driver => {
      const bookingInfo = bookingMap.get(driver._id.toString());
      return {
        ...driver,
        isLeave: leaveSet.has(driver._id.toString()),
        status: bookingInfo?.status || "Unknown",
        lastVehicleNumber: bookingInfo?.vehicleNumber || null,
        lastServiceType: bookingInfo?.serviceTypeName || null,
                lastBookingStatus: bookingInfo?.status || null

      };
    });

    res.json(updatedDrivers);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
exports.getDriversBooking = async (req, res) => {
  try {
    const { serviceTypeId } = req.query;
    
    let query = {};
    if (serviceTypeId) {
      query = {
        'vehicle.serviceType': serviceTypeId
      };
    }

    const drivers = await Driver.find(query).populate('vehicle.serviceType').lean();
    const driverIds = drivers.map(driver => driver._id);

    // one update for all drivers (was one full scan per driver)
    await updateScheduledBookingsForDrivers(driverIds);

    const today = new Date();
    const startOfDay = new Date(today.setHours(0, 0, 0, 0));
    const endOfDay = new Date(today.setHours(23, 59, 59, 999));

    // Fetch leaves for today
    const leaves = await Leaves.find({
      driver: { $in: driverIds },
      leaveDate: { $gte: startOfDay, $lt: endOfDay }
    }).lean();

    // Fetch the last booking data with service name only
    const lastBookings = await Booking.aggregate([
      { $match: { driver: { $in: driverIds } } },
      { $project: { driver: 1, status: 1, vehicleNumber: 1, serviceType: 1, updatedAt: 1 } },
      { $sort: { updatedAt: -1 } },
      {
        $group: {
          _id: "$driver",
          status: { $first: "$status" },
          vehicleNumber: { $first: "$vehicleNumber" },
          serviceType: { $first: "$serviceType" }
        }
      },
      {
        $lookup: {
          from: "servicetypes",
          localField: "serviceType",
          foreignField: "_id",
          as: "serviceTypeDetails",
          pipeline: [
            {
              $project: {
                serviceName: 1 // Only fetch serviceName field
              }
            }
          ]
        }
      },
      {
        $unwind: {
          path: "$serviceTypeDetails",
          preserveNullAndEmptyArrays: true
        }
      },
      {
        $addFields: {
          serviceTypeName: "$serviceTypeDetails.serviceName"
        }
      }
    ]);

    // Convert to lookup maps for fast access
    const leaveSet = new Set(leaves.map(leave => leave.driver.toString()));
    const bookingMap = new Map();
    
    lastBookings.forEach(booking => {
      bookingMap.set(booking._id.toString(), {
        status: booking.status,
        vehicleNumber: booking.vehicleNumber,
        serviceTypeName: booking.serviceTypeName || null
      });
    });

   // ✅ Better approach: Bulk update
const bulkOps = drivers
  .filter(driver => {
    const bookingInfo = bookingMap.get(driver._id.toString());
    return bookingInfo;
  })
  .map(driver => {
    const bookingInfo = bookingMap.get(driver._id.toString());
    return {
      updateOne: {
        filter: { _id: driver._id },
        update: {
          $set: {
            lastBookingStatus: bookingInfo.status,
            lastVehicleNumber: bookingInfo.vehicleNumber,
            lastServiceType: bookingInfo.serviceTypeName
          }
        }
      }
    };
  });

if (bulkOps.length > 0) {
  await Driver.bulkWrite(bulkOps);
}
    // Merge data into driver objects for response
    const updatedDrivers = drivers.map(driver => {
      const bookingInfo = bookingMap.get(driver._id.toString());
      return {
        ...driver,
        isLeave: leaveSet.has(driver._id.toString()),
        status: bookingInfo?.status || "Unknown",
        lastVehicleNumber: bookingInfo?.vehicleNumber || null,
        lastServiceType: bookingInfo?.serviceTypeName || null,
                lastBookingStatus: bookingInfo?.status || null

      };
    });

    res.json(updatedDrivers);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

exports.filtergetDrivers = async (req, res) => {
  try {
    const { search } = req.query; // Get search query from request

    let filter = {};
    if (search) {
      // Case-insensitive search for both name and idNumber
      filter = {
        $or: [
          { name: { $regex: search, $options: "i" } },
          { idNumber: { $regex: search, $options: "i" } }
        ]
      };
    }

    const drivers = await Driver.find(filter).populate('vehicle.serviceType');
      // FIRST: Check and update scheduled bookings for filtered drivers
    await updateScheduledBookingsForDrivers(drivers.map(driver => driver._id));
    // Update all drivers' financials and get the updated documents
    const updatedDrivers = await Promise.all(
      drivers.map(async (driver) => {
        const advance = driver.advance || 0;
        // Wait for each update to complete and return the updated driver
        return await updateDriverFinancials(driver._id, advance);
      })
    );

    // Only send response after all updates are complete
    res.json(updatedDrivers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};


exports.getDriverById = async (req, res) => {
  try {
    // driver + overdue scheduled cases at the same time (each database trip costs ~0.25 s)
    const [driver] = await Promise.all([
      Driver.findById(req.params.id).populate('vehicle.serviceType'),
      updateScheduledBookingsForDriver(req.params.id),
    ]);
    if (!driver) return res.status(404).json({ error: 'Driver not found' });

    // cash in hand / salary totals are refreshed in the background, as before
    updateDriverFinancials(driver._id, driver.advance).catch((e) => console.error('updateDriverFinancials:', e.message));

    res.json(driver);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.updateDriver = async (req, res) => {
  try {
    const { name, idNumber, phone, personalPhoneNumber, password, vehicle, currentLocation, fcmToken } = req.body;

    // Fast path for the driver app's frequent location / notification-token pings:
    // one database trip instead of read + save.
    const keys = Object.keys(req.body || {}).filter((k) => req.body[k] !== undefined && req.body[k] !== '');
    if (!req.file && keys.length && keys.every((k) => k === 'currentLocation' || k === 'fcmToken')) {
      const set = {};
      if (currentLocation) { set.currentLocation = currentLocation; set.locationUpdatedAt = new Date(); }
      if (fcmToken) set.fcmToken = fcmToken;
      const updated = await Driver.findByIdAndUpdate(req.params.id, { $set: set }, { new: true, runValidators: true });
      if (!updated) return res.status(404).json({ error: 'Driver not found' });
      if (currentLocation) emitOps('ops:location', { type: 'driver', id: String(updated._id), name: updated.name, location: updated.currentLocation, at: updated.locationUpdatedAt });
      return res.status(200).json(updated);
    }

    const driver = await Driver.findById(req.params.id);
    if (!driver) return res.status(404).json({ error: 'Driver not found' });

    // Parse vehicle if it's a string
    const parsedVehicle = typeof vehicle === 'string' ? JSON.parse(vehicle) : vehicle;

    const vehicleData = Array.isArray(parsedVehicle)
      ? parsedVehicle.map(v => ({
        serviceType: v.id || v.serviceType, // Handle both creation and update cases
        basicAmount: v.basicAmount,
        kmForBasicAmount: v.kmForBasicAmount,
        overRideCharge: v.overRideCharge,
        vehicleNumber: v.vehicleNumber,
      }))
      : driver.vehicle; // Retain the existing vehicle data if none provided

    // Update driver fields
    driver.name = name || driver.name;
    driver.idNumber = idNumber || driver.idNumber;
    driver.phone = phone || driver.phone;
    driver.personalPhoneNumber = personalPhoneNumber || driver.personalPhoneNumber;
    driver.password = password || driver.password;
    driver.image = req.file ? req.file.filename : driver.image;
    driver.vehicle = vehicleData;
    driver.currentLocation = currentLocation || driver.currentLocation;
    if (currentLocation) driver.locationUpdatedAt = new Date(); // live tracking: when the app last reported
    driver.fcmToken = fcmToken || driver.fcmToken;

    await driver.save();
    if (currentLocation) emitOps('ops:location', { type: 'driver', id: String(driver._id), name: driver.name, location: driver.currentLocation, at: driver.locationUpdatedAt });
    res.status(200).json(driver);
  } catch (error) {
    console.error('Error updating driver:', error);
    res.status(500).json({ error: error.message });
  }
};


exports.deleteDriver = async (req, res) => {
  try {
    const driver = await Driver.findByIdAndDelete(req.params.id);
    if (!driver) return res.status(404).json({ error: 'Driver not found' });
    res.json({ message: 'Driver deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Driver log-in 

exports.sendOtp = async (req, res) => {
  try {
    const { phone } = req.body;
    const digits = String(phone ?? '').replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      return res.status(400).json({ message: "Enter a valid 10-digit mobile number", success: false });
    }

    // Check if driver exists (numbers may be saved with or without +91)
    const driver = await Driver.findOne({ phone: { $in: phoneVariants(phone) } }).select('_id');
    if (!driver) {
      return res.status(400).json({ message: "This number is not registered as a driver", success: false });
    }

    // generate OTP
    const otpRespose = await sendOtp('+91', digits)
    if (!otpRespose.success) {
      return res.status(400).json({
        success: false,
        message: otpRespose.message
      })
    }
    // Generate JWT token
    // Keep the old "tokens" field up to date without re-validating the whole driver record
    const token = jwt.sign({ id: driver._id }, process.env.JWT_SECRET);
    await Driver.updateOne({ _id: driver._id }, { $set: { tokens: token } }).catch((e) => console.error('[driver login] token save', e.message));

    res.status(200).json({
      message: otpRespose.message || "OTP sended successfully",
      success: true
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server error", success: false, });
  }
};
//verify otp
exports.verifyOTP = async (req, res) => {
  try {
    const { phone, otp } = req.body;

    // Check if driver exists
    const driver = await Driver.findOne({ phone: { $in: phoneVariants(phone) } });
    if (!driver) {
      return res.status(400).json({ message: "Invalid credentials", success: false, });
    }

    // Verify OTP
    const otpRespose = await verifyOtp('+91', phone, otp)
    if (!otpRespose.success) {
      return res.status(400).json({
        success: false,
        message: otpRespose.message
      })
    }

    // Generate JWT token
    const token = jwt.sign({ id: driver._id, role: 'Driver', name: `${driver.name}` }, process.env.JWT_SECRET);

    res.status(200).json({
      token,
      driverId: driver._id,
      message: "login successfully",
      success: true
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ message: "Server error", success: false, });
  }
}

exports.getDriversForDropdown = async (req, res) => {
  try {

    const drivers = await Driver.find().select('_id name').lean();

    const dropdownData = drivers.map(driver => ({
      _id: driver._id,
      label: driver.name,
    }));

    res.json({
      success: true,
      data: dropdownData
    });
  } catch (error) {
    console.error('Driver dropdown fetch error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch driver dropdown data'
    });
  }
};
// ----------------------------------
exports.completeSettlement = async (req, res) => {
    try {
        const { driverId } = req.params;
        const { isFullSettlement = true } = req.body;

        // 1. Validate inputs
          if (!mongoose.Types.ObjectId.isValid(driverId)) {
            return res.status(400).json({ 
                success: false,
                message: "Invalid driver ID"
            });
        }

        // 2. Verify driver exists
  const driver = await Driver.findById(driverId);
        if (!driver) {
            return res.status(404).json({ 
                success: false,
                message: "Driver not found"
            });
        }

        // Store current date for settlement
           const currentSettlementDate = new Date();
        const settlementDatesUpdate = {
            previousSettlementCompletedDate: driver.settlementCompletedDate || null,
            settlementCompletedDate: currentSettlementDate
        };

        // 3. Update bookings with pending payments
       const bookingsToUpdate = await Booking.find({
            driver: driverId,
            status: "Order Completed",
            cashPending: false,
            $or: [
                { receivedUser: { $ne: 'Staff' } },
                { 
                    receivedUser: 'Staff',
                    partialReceivedAmountStaff: true
                }
            ],
            $expr: { $lt: ["$receivedAmount", "$totalAmount"] }
        });

        if (bookingsToUpdate.length > 0) {
            const bulkOps = bookingsToUpdate.map(booking => ({
                updateOne: {
                    filter: { _id: booking._id },
                    update: {
                        $set: {
                            receivedAmount: booking.totalAmount,
                            ...(booking.receivedUser === 'Staff' && {
                                receivedAmountStaff: booking.totalAmount,
                                partialReceivedAmountStaff: false
                            })
                        }
                    }
                }
            }));
            await Booking.bulkWrite(bulkOps);
        }

        // 4. Calculate total transferable salary
        const verifiedBookings = await Booking.find({
            driver: driverId,
            verified: true,
            status: "Order Completed",
            driverSalary: { $exists: true, $gt: 0 }
        });
        let totalTransferableSalary = 0;
        const bookingUpdates = [];

        verifiedBookings.forEach(booking => {
            const currentTransferred = booking.transferedSalary || 0;
            const balanceSalary = booking.driverSalary - currentTransferred;
            
            if (balanceSalary > 0) {
                totalTransferableSalary += balanceSalary;
                bookingUpdates.push({
                    updateOne: {
                        filter: { _id: booking._id },
                        update: {
                            $set: {
                                transferedSalary: booking.driverSalary
                            }
                        }
                    }
                });
            }
        });

          if (bookingUpdates.length > 0) {
            await Booking.bulkWrite(bookingUpdates);
        }

        // 5. Calculate remaining amount and handle advance
         const remainingAmount = Math.max(0, driver.cashInHand - totalTransferableSalary);
        let advanceDeduction = 0;
        let newAdvanceBalance = 0;

        if (remainingAmount > 0 && driver.advance > 0) {
            advanceDeduction = Math.min(remainingAmount, driver.advance);
        }

        // 6. Find and update the last advance record to zero
        const lastAdvance = await Advance.findOne({ driver: driverId })
            .sort({ createdAt: -1 })
            .exec();
      if (lastAdvance) {
            lastAdvance.advance = 0;
            lastAdvance.status = 'settled';
            lastAdvance.settledAt = new Date();
            await lastAdvance.save();
        }
        // 6. Create received details record
        await ReceivedDetails.create({
            remark: 'Advance deduction from settlement',
            balance: 0,
            fileNumber: 'Advance Deduction',
            currentNetAmount: 0,
            amount: `Advance: ${driver.advance || 0}`,
            driver: driverId,
            receivedAmount: advanceDeduction,
            totalAmount: remainingAmount,
            receivedUser: req.user?.role || 'Admin',
            receivedUserId: req.user?._id,
        });

      // Replace it with this if you need to call updateDriverFinancials:
 await updateDriverFinancials(
            driver._id,
            driver.advance || 0
        );


        // 7. Update driver
        const updateData = {
            $inc: {
                transferedSalary: totalTransferableSalary
            },
            $set: {
                driverSalary: 0,
                cashInHand: 0,
                balanceAmount: 0,
                advance: newAdvanceBalance,
                ...settlementDatesUpdate
            }
        };

        const updatedDriver = await Driver.findByIdAndUpdate(
            driverId,
            updateData,
            { new: true }
        ).lean();

        // 8. Handle pending expenses
        const pendingExpenses = await Expense.find({
            driver: driverId,
            $or: [
                { approve: { $exists: false } },
                { approve: false }
            ]
        });

        if (pendingExpenses.length > 0) {
            await Expense.updateMany(
                { _id: { $in: pendingExpenses.map(e => e._id) } },
                { 
                    $set: { 
                        approve: true,
                        approvedDate: new Date(),
                        status: 'approved',
                        approvedBy: req.user._id
                    }
                }
            );
        }
      // Then mark all approved expenses as settled
const approvedExpenses = await Expense.find({
    driver: driverId,
    approve: true,
    status: 'approved',
    settled: { $ne: true }
});

if (approvedExpenses.length > 0) {
    await Expense.updateMany(
        { _id: { $in: approvedExpenses.map(e => e._id) } },
        { 
            $set: { 
                settled: true,
                settledAt: new Date()
            }
        }
    );
}
        res.status(200).json({
            success: true,
            message: 'Settlement completed successfully',
            data: {
                totalTransferredSalary: totalTransferableSalary,
                remainingAmount: remainingAmount,
                advanceDeduction: advanceDeduction,
                newAdvanceBalance: newAdvanceBalance,
                currentSettlementDate: currentSettlementDate,
                previousSettlementDate: settlementDatesUpdate.previousSettlementCompletedDate,
                driver: updatedDriver
            }
        });
 // In your driver controller - update the settlement function

// After settlement is completed, create transaction record
const settlementTransactionData = {
  driver: driverId,
  userType: 'driver',
  settlementDate: currentSettlementDate,
  totalSalary: totalTransferableSalary,
  cashInHand: driver.cashInHand,
  balanceAmount: driver.balanceAmount,
  advance: driver.advance,
  cashCollection: driver.cashInHand,
  pendingExpenses: pendingExpenses.reduce((sum, exp) => sum + (exp.amount || 0), 0),
  settlementAmount: totalTransferableSalary - advanceDeduction,
  createdBy: req.user?._id
};

console.log('Creating settlement transaction with data:', settlementTransactionData);

try {
  const settlementTransaction = await SettlementTransaction.create(settlementTransactionData);
  console.log('Settlement transaction created successfully:', settlementTransaction._id);
} catch (error) {
  console.error('Error creating settlement transaction:', error);
  // Don't throw error here, just log it so settlement still completes
}
    } catch (error) {     
        console.error('Settlement error:', error);
        res.status(500).json({
            success: false,
            message: 'Error completing settlement',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};