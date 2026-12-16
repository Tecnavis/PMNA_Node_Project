const { plainRegex, isIdentifierSearch, bookingFieldConditions } = require('../utils/bookingSearch');
const Booking = require('../Model/booking');
const Driver = require('../Model/driver');
const Provider = require('../Model/provider');
const Company = require('../Model/company');
const Showroom = require('../Model/showroom');
const ShowroomStaff = require('../Model/showroomStaff');
const mongoose = require('mongoose');
const Vehicle = require('../Model/vehicle');
const { io } = require('../config/socket');
const { capitalizeFirstLetter, convertTo12HourFormat } = require('../utils/dateUtils');
const Staff = require('../Model/staff');
const agenda = require('../config/Agenda.config')()
const LoggerFactory = require('../utils/logger/LoggerFactory');
const NotificationService = require('../services/notification.service');
const SalaryTransaction = require('../Model/salaryTransaction')
const asyncErrorHandler = require('../Middileware/asyncErrorHandler');
const { StatusCodes } = require('http-status-codes');
const { NotFoundError, BadRequestError } = require('../Middileware/errorHandler');
const { chekcAndUpdatebookingIsEnable } = require('../services/bookingService');
const externalApiService = require('../services/externalApiService');

async function updateExternalApiStatusIfNeeded(booking, newStatus, user) {
    try {
        // Only update if it's a WhatsApp booking
        if (booking.isWhatsappBooking && booking.fileNumber) {
            const result = await externalApiService.updateBookingStatus(booking._id, newStatus);
            
            if (!result.success && !result.skipped) {
                // Log the error but don't block the main operation
                console.warn(`Failed to update external API for booking ${booking.fileNumber}:`, result.error);
            }
            
            return result;
        }
        return { success: true, skipped: true, message: 'Not a WhatsApp booking' };
    } catch (error) {
        // Log error but don't throw - don't break the main operation
        console.error('Error in external API update:', error);
        return { success: false, error: error.message };
    }
}
// Controller to create a booking
exports.createBooking = async (req, res) => {
    let bookingData = req.body;

    try {

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/booking',
            handler: 'createBooking',
        });

        routeLogger.info({
            fileNumber: bookingData.fileNumber,
            doneBy: req.user || 'unknown'
        }, 'New Booking creation process started...');

        const isFileNumberExisint = await Booking.findOne({ fileNumber: bookingData.fileNumber })

        if (isFileNumberExisint) {

            routeLogger.error({
                fileNumber: bookingData.fileNumber,
                doneBy: req.user || 'unknown'
            }, 'New Booking creation process failed, Enter a unique file Number');

            return res.status(400).json({ message: "Enter a unique file Number", success: false });
        }

        // Handle the case where 'company' is an empty string
        if (!bookingData.company || bookingData.company === "") {
            bookingData.company = null; // Or you can delete the field entirely if required
        }

        let source = null;

        if (bookingData.dummyEntity.id === 'dummy') {
            if (bookingData.dummyEntity.name === 'Dummy Driver') {
                bookingData.dummyDriverName = bookingData.dummyEntity.name
            } else {
                bookingData.dummyProviderName = bookingData.dummyEntity.name
            }
        } else {

            const getVehicleForService = (vehicles, serviceType) => {
                return vehicles.find(
                    (item) => item.serviceType.toString() === serviceType.toString()
                );
            };

            if (bookingData.driver) {
                source = await Driver.findById(bookingData.driver);
                routeLogger.error({
                    fileNumber: bookingData.fileNumber,
                    doneBy: req.user || 'unknown'
                }, 'New Booking creation process failed, Driver not found');
                if (!source) return res.status(404).json({ message: "Driver not found" });

            } else {
                source = await Provider.findById(bookingData.provider);
                routeLogger.error({
                    fileNumber: bookingData.fileNumber,
                    doneBy: req.user || 'unknown'
                }, 'New Booking creation process failed, Provider not found');
                if (!source) return res.status(404).json({ message: "Provider not found" });
            }

            const selectedVehicle = getVehicleForService(bookingData.driver ? source.vehicle : source.serviceDetails, bookingData.serviceType);
            if (!selectedVehicle) {
                routeLogger.error({
                    fileNumber: bookingData.fileNumber,
                    doneBy: req.user || 'unknown'
                }, 'New Booking creation process failed, Vehicle not found for the selected service type.');
                return res.status(404).json({ message: "Vehicle not found for the selected service type" });
            }

            bookingData.vehicleNumber = selectedVehicle.vehicleNumber || "";
            bookingData.createdBy = req.user._id || req.user.id;
            bookingData.bookedByModel = "Admin";

        }

        if (
            bookingData.totalAmount &&
            bookingData.rewardAmount
        ) {
            bookingData.totalAmount -= bookingData.rewardAmount;
        }

      // CRITICAL FIX: Set createdAt based on pickupDate if it exists
        if (bookingData.pickupDate) {
            bookingData.createdAt = new Date(bookingData.pickupDate);
            bookingData.status = 'Scheduled'; // Different status for future bookings
        } else {
            bookingData.status = 'Booking Added'; // Immediate booking status
        }

        const newBooking = new Booking(bookingData);
        await newBooking.save();
if (newBooking.isWhatsappBooking) {
    updateExternalApiStatusIfNeeded(newBooking, newBooking.status, req.user).catch(console.error);
}
        routeLogger.info({
            fileNumber: bookingData.fileNumber,
            doneBy: req.user || 'unknown'
        }, 'New Booking created successfully.');

        const agendaInstance = await agenda;
        if (bookingData.pickupDate) {
            const pickupTime = new Date(bookingData.pickupDate);
            const now = new Date();

            if (pickupTime > now) {
                console.log('Scheduling future job for pickupDate:', pickupTime);
                await agendaInstance.schedule(pickupTime, 'activate booking', {
                    bookingId: newBooking._id
                });
            } else {
                console.log('Running job immediately - pickupDate is in the past');
                await agendaInstance.now('activate booking', {
                    bookingId: newBooking._id
                });
            }
        } else {
            console.log('Running job immediately - no pickupDate');
            await agendaInstance.now('activate booking', {
                bookingId: newBooking._id
            });
        }


        res.status(201).json({ message: 'Booking created successfully', booking: newBooking });

        // Populate and emit separately to improve response time
        process.nextTick(async () => {
            try {
                const populatedBooking = await Booking.findById(newBooking._id)
                    .populate('baselocation company driver provider')
                    .lean();

                if (populatedBooking) {
                    io.emit("newChanges", {
                        type: 'newBooking',
                        bookingId: newBooking._id,
                        newBooking: populatedBooking,
                    });
                }
            } catch (err) {
                console.error("Failed to populate and emit:", err.message);
            }
        });
    } catch (error) {

        routeLogger.error({
            fileNumber: bookingData.fileNumber,
            doneBy: req.user || 'unknown'
        }, 'New Booking created failed.');

        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: error.errors,
            });
        }

        res.status(500).json({
            success: false,
            message: "An internal server error occurred",
            error: error.message,
        });
    }
};

// Controller/booking.js - Updated version
exports.addBookingForShowroom = async (req, res) => {
    let bookingData = req.body;
    // (declared outside try so the error handler below can use it too)
    const routeLogger = LoggerFactory.createChildLogger({
        route: '/booking/showroom/add-booking',
        handler: 'addBookingForShowroom',
    });
    try {
        // Customer phone is the only required field
        const mob1 = String(bookingData.mob1 || '').replace(/\D/g, '').slice(-10);
        if (mob1.length !== 10) {
            return res.status(400).json({ success: false, message: 'Customer phone number is not filled (10 digits).' });
        }
        bookingData = {
            ...bookingData,
            mob1,
            customerName: String(bookingData.customerName || '').trim(),
            customerVehicleNumber: String(bookingData.customerVehicleNumber || '').trim().toUpperCase(),
            fileNumber: String(bookingData.fileNumber || '').trim() || `SC-${Date.now().toString().slice(-8)}`,
        };

        // Showroom staff always book for their own showroom (older app builds send one fixed showroom id)
        let staffDoc = null;
        if (req.user?.role === 'ShowroomStaff') {
            staffDoc = await ShowroomStaff.findById(req.user.id).select('name showroomId notListedShowroomName notListedPlace').lean();
            const own = staffDoc?.showroomId || req.user.showroomId;
            if (own) bookingData = { ...bookingData, showroom: own };
            else delete bookingData.showroom;
        }

        // Service centre that signed up as "not in the list": book without a linked showroom
        if (staffDoc && !staffDoc.showroomId) {
            const placeNote = [staffDoc.notListedShowroomName, staffDoc.notListedPlace].filter(Boolean).join(', ');
            const newBooking = await Booking.create({
                ...bookingData,
                comments: [bookingData.comments, placeNote ? `Service centre (not in list): ${placeNote}` : ''].filter(Boolean).join(' — '),
                bookedBy: `Service centre: ${staffDoc.name}${placeNote ? ` (${placeNote})` : ''}`,
                bookedByModel: 'ShowroomStaff',
                createdBy: req.user._id || req.user.id,
                showroomStaff: staffDoc._id,
            });
            routeLogger.info({ fileNumber: newBooking.fileNumber, doneBy: req.user || 'unknown' }, 'Booking from a service centre not in the list');
            res.status(201).json({ message: 'Booking created successfully', booking: newBooking });
            process.nextTick(async () => {
                try {
                    const populatedBooking = await Booking.findById(newBooking._id).populate('baselocation company driver provider showroom showroomStaff').lean();
                    if (populatedBooking) io.emit("newChanges", { type: 'newBooking', bookingId: newBooking._id, newBooking: populatedBooking });
                } catch (err) { console.error("Failed to populate and emit:", err.message); }
            });
            return;
        }

        const showroomData = await Showroom.findById(bookingData.showroom).lean();

        if (!showroomData) {
            routeLogger.error({
                fileNumber: bookingData.fileNumber,
                doneBy: req.user || 'unknown'
            }, 'New Booking created failed.Showroom not found. Please try another showroom');
            return res.status(404).json({
                message: 'Showroom not found. Please try another showroom.',
                success: false,
            })
        }

        // Check if the user is a showroom staff
        let showroomStaff = null;
        let bookedByModel = 'Showroom';
        
        if (req.user && req.user.role === 'ShowroomStaff') {
            showroomStaff = await ShowroomStaff.findById(req.user.id);
            if (showroomStaff) {
                bookedByModel = 'ShowroomStaff';
            }
        }

        const enrichedBookingData = {
            ...bookingData,
            dropoffLocation: showroomData.location,
            dropoffLatitudeAndLongitude: showroomData.latitudeAndLongitude,
            bookedBy: bookedByModel === 'ShowroomStaff' ? `Service centre: ${showroomStaff?.name}` : "Showroom",
            bookedByModel: bookedByModel,
            createdBy: req.user._id || req.user.id,
            // Add showroom staff reference if it's a staff member
            ...(showroomStaff && { showroomStaff: showroomStaff._id })
        };

        const newBooking = await Booking.create(enrichedBookingData);

        routeLogger.info({
            fileNumber: bookingData.fileNumber,
            doneBy: req.user || 'unknown',
            bookedBy: bookedByModel,
            showroomStaff: showroomStaff?._id
        }, 'New Showroom Booking created successfully.');

        res.status(201).json({
            message: 'Booking created successfully',
            booking: newBooking
        });

        // Populate and emit separately to improve response time
        process.nextTick(async () => {
            try {
                const populatedBooking = await Booking.findById(newBooking._id)
                    .populate('baselocation company driver provider showroom showroomStaff')
                    .lean();

                if (populatedBooking) {
                    io.emit("newChanges", {
                        type: 'newBooking',
                        bookingId: newBooking._id,
                        newBooking: populatedBooking,
                    });
                }
            } catch (err) {
                console.error("Failed to populate and emit:", err.message);
            }
        });
    } catch (error) {

        routeLogger.error({
            fileNumber: bookingData.fileNumber,
            doneBy: req.user || 'unknown'
        }, 'New Booking created failed.');

        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: error.errors,
            });
        }

        res.status(500).json({
            success: false,
            message: "An internal server error occurred",
            error: error.message,
        });
    }
}
// Controller/booking.js - Add this new controller
exports.addBookingForShowroomStaff = async (req, res) => {
    let bookingData = req.body;
    try {

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/booking/showroom-staff/add-booking',
            handler: 'addBookingForShowroomStaff',
        });

        // Verify the user is a showroom staff
        if (req.user.role !== 'ShowroomStaff') {
            return res.status(403).json({
                message: 'Access denied. Only showroom staff can create bookings.',
                success: false,
            });
        }

        const showroomStaff = await ShowroomStaff.findById(req.user.id);
        if (!showroomStaff) {
            return res.status(404).json({
                message: 'Showroom staff not found.',
                success: false,
            });
        }

        // Get showroom data from staff's showroomId
        const showroomData = await Showroom.findById(showroomStaff.showroomId).lean();
        if (!showroomData) {
            routeLogger.error({
                fileNumber: bookingData.fileNumber,
                staffId: req.user.id
            }, 'Showroom not found for staff.');
            return res.status(404).json({
                message: 'Showroom not found for this staff member.',
                success: false,
            });
        }

        const enrichedBookingData = {
            ...bookingData,
            showroom: showroomStaff.showroomId, // Auto-assign staff's showroom
            showroomStaff: showroomStaff._id,
            dropoffLocation: showroomData.location,
            dropoffLatitudeAndLongitude: showroomData.latitudeAndLongitude,
            bookedBy: `Staff: ${showroomStaff.name}`,
            bookedByModel: 'ShowroomStaff',
            createdBy: req.user._id || req.user.id
        };

        const newBooking = await Booking.create(enrichedBookingData);

        routeLogger.info({
            fileNumber: bookingData.fileNumber,
            staffName: showroomStaff.name,
            staffId: showroomStaff._id,
            showroom: showroomData.name
        }, 'New Showroom Staff Booking created successfully.');

        res.status(201).json({
            message: 'Booking created successfully by showroom staff',
            booking: newBooking,
            staffInfo: {
                name: showroomStaff.name,
                designation: showroomStaff.designation
            }
        });

        // Emit socket event
        process.nextTick(async () => {
            try {
                const populatedBooking = await Booking.findById(newBooking._id)
                    .populate('showroom showroomStaff')
                    .lean();

                if (populatedBooking) {
                    io.emit("newChanges", {
                        type: 'newStaffBooking',
                        bookingId: newBooking._id,
                        newBooking: populatedBooking,
                    });
                }
            } catch (err) {
                console.error("Failed to populate and emit:", err.message);
            }
        });
    } catch (error) {
        console.error("Error creating booking:", error);

        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: error.errors,
            });
        }

        res.status(500).json({
            success: false,
            message: "An internal server error occurred",
            error: error.message,
        });
    }
}
// Controller to create a booking
exports.createBookingNoAuth = async (req, res) => {
    try {
        const bookingData = req.body;
        const routeLogger = LoggerFactory.createChildLogger({
            route: '/new-booking',
            handler: 'createBookingNoAuth',
        });

        routeLogger.info({
            doneBy: req?.user || 'unknown'
        }, 'New Booking(Whatsapp API) creation process started...');

        // Handle company field
        if (!bookingData.company || bookingData.company === "") {
            bookingData.company = null;
        }

        // Handle fileNumber field - ensure it's never null
        if (!bookingData.fileNumber || bookingData.fileNumber === "") {
            // Generate a unique fileNumber or use a default value
            bookingData.fileNumber = `WB-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        }
        bookingData.whatsappId = bookingData.fileNumber;

        // Validate ObjectIds
        if (!mongoose.Types.ObjectId.isValid(bookingData.baselocation)) bookingData.baselocation = null;
        if (!mongoose.Types.ObjectId.isValid(bookingData.showroom)) bookingData.showroom = null;
        if (!mongoose.Types.ObjectId.isValid(bookingData.serviceType)) bookingData.serviceType = null;
        
        bookingData.isWhatsappBooking = true;
        const newBooking = new Booking(bookingData);

        await newBooking.save();

        routeLogger.info({
            fileNumber: newBooking.fileNumber,
              whatsappId: newBooking.whatsappId,
            doneBy: req.user || 'unknown'
        }, 'New Booking(Whatsapp API) created successfully.');

        res.status(201).json({ message: 'Booking created successfully', booking: newBooking });
    } catch (error) {
        console.log(error);
        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: "Validation failed",
                errors: error.errors,
            });
        }

        // Handle duplicate key error specifically
        if (error.code === 11000) {
            return res.status(400).json({
                success: false,
                message: "Duplicate booking detected",
                error: "A booking with this file number already exists",
            });
        }

        res.status(500).json({
            success: false,
            message: "An internal server error occurred",
            error: error.message,
        });
    }
};

//Helper function for check and udpate the vehicle serviceKM 
const checkVehicleServiceStatus = async (booking) => {
    try {
        // Step 1: Find the vehicle associated with the booking
        const driver = await Driver.findById(booking.driver);
        if (!driver) {
            throw new Error("Driver not found");
        }

        // Find the selected vehicle for the driver
        const selectedVehicle = driver.vehicle.find(
            (item) => item.serviceType.toString() === booking.serviceType.toString()
        );

        if (!selectedVehicle) {
            throw new Error("Vehicle not found for the selected service type");
        }

        const vehicle = await Vehicle.findOne({ serviceVehicle: selectedVehicle.vehicleNumber });
        if (!vehicle) {
            throw new Error("Vehicle details not found");
        }

          // Step 2: Calculate new odometer value by summing all completed bookings' distances
        const completedBookings = await Booking.aggregate([
            {
                $match: {
                    driver: booking.driver,
                    status: "Order Completed",
                    serviceType: booking.serviceType,
                    $or: [
                        { serviceDue: { $exists: false } },
                        { serviceDue: { $ne: false } }
                    ]
                }
            },
            {
                $group: {
                    _id: null,
                    totalDistance: { $sum: "$totalDriverDistence" }
                }
            }
        ]);

        const totalCompletedDistance = completedBookings.length > 0 
            ? completedBookings[0].totalDistance 
            : 0;

        // Use either the sum of completed bookings or the current odometer + current booking distance
        const newOdometerValue = vehicle.totalOdometer  + totalCompletedDistance;
        
        const update = {}


        // Step 3: Check if the vehicle has reached its service KM limit then set default value
        if ((newOdometerValue - vehicle.totalOdometer) >= vehicle.serviceKM) {
            update.vehicleServiceDismissed = false
            update.DismissedBy = null
            update.vehicleServiceDue = false
            update.valid = false
        }

        // Step 4: Update the vehicle's odometer
        await Vehicle.findByIdAndUpdate(vehicle._id, {
            totalOdometer: newOdometerValue,
            previousOdometer: vehicle.totalOdometer,
            ...update
        });

        return {
            success: true,
            message: "Vehicle odometer updated successfully.",
            vehicleId: vehicle._id,
            newOdometerValue,
        };
    } catch (error) {
        console.error("Error checking vehicle service status:", error);
        return { success: false, message: "Error processing request", error: error.message };
    }
};
// ------------------------
// Controller to get Order completed booking  by search query
exports.getOrderCompletedBookings = async (req, res) => {
    try {
        let { search, startDate, endDate, page = 1, limit = 10, all = false, tab, includeArchived = false} = req.query;

        // Convert page and limit based on 'all' flag
        page = all ? 1 : parseInt(page, 10);
        limit = all ? Number.MAX_SAFE_INTEGER : parseInt(limit, 10);

        const query = {
            status: "Order Completed", // Filter only bookings with this status
            accountantVerified: { $ne: true } // Exclude bookings where accountantVerified is true
        };
         // ADD THIS: Exclude archived by default
        if (!includeArchived || includeArchived === 'false') {
            query.archived = { $ne: true };
        }
        // Add tab-specific filters
        if (tab === 'feedback') {
            query.verified = true;
            query.feedbackCheck = true;
        } else if (tab === 'verify') {
            query.$or = [
                {
                    verified: true,
                    feedbackCheck: { $ne: true, $exists: true }
                },
                {
                    verified: false
                },
                {
                    verified: { $exists: false }
                }
            ];
        }
        // Handle search
        if (search) {

            query._includeHidden = true;

            search = search.trim();

            const dateRegex = /^\d{2}\/\d{2}\/\d{4}$/;
            if (dateRegex.test(search)) {
                const [day, month, year] = search.split('/');
                const startOfDay = new Date(`${year}-${month}-${day}T00:00:00Z`);
                const endOfDay = new Date(`${year}-${month}-${day}T23:59:59Z`);

                query.createdAt = {
                    $gte: startOfDay,
                    $lte: endOfDay,
                };
            } else {
                const searchRegex = plainRegex(search);
                const matchingDrivers = await Driver.find({ name: searchRegex }).select('_id');
                const matchingProviders = await Provider.find({ name: searchRegex }).select('_id');
                const matchingCompanies = await Company.find({ name: searchRegex }).select('_id'); // Add this line
                query.$and = [...(query.$and || []), { $or: [
                    ...bookingFieldConditions(search),
                    { bookedByModel: searchRegex },
                    { driver: { $in: matchingDrivers.map(d => d._id) } },
                    { provider: { $in: matchingProviders.map(p => p._id) } },
                    { company: { $in: matchingCompanies.map(c => c._id) } },
                ] }];
            }
        }

        // Handle date range filter
        if ((startDate || endDate) && !(search && isIdentifierSearch(search))) {
            query.createdAt = query.createdAt || {};
            if (startDate) {
                query.createdAt.$gte = new Date(startDate);
            }
            if (endDate) {
                query.createdAt.$lte = new Date(endDate);
            }
        }

        // Pagination and sorting by createdAt in descending order
        const total = await Booking.countDocuments(query);
        const bookings = await Booking.find(query)
            .populate('baselocation')
            .populate('showroom')
            .populate('serviceType')
            .populate('company')
            .populate('driver')
            .populate('provider')
            .populate('verifiedBy', 'name email') // Add this line to populate staff details

            .skip((page - 1) * limit) // Now this will work correctly with search
            .limit(limit)
            .sort({ createdAt: -1 });  // Sorting by createdAt in descending order

        res.status(200).json({
            total,
            page: all ? 1 : page,
            limit: all ? total : limit,
            totalPages: all ? 1 : Math.ceil(total / limit),
            bookings,
        });
    } catch (error) {
        console.error('Error fetching bookings:', error);
        res.status(500).json({ message: 'Server error while fetching bookings' });
    }
};


// Controller to get Booking Completed by search query
exports.getAllBookings = async (req, res) => {
    const routeLogger = LoggerFactory.createChildLogger({
        route: '/booking',
        handler: 'getAllBookings',
    });
    try {
        let {
            search,
            startDate,
            endDate,
            endingDate,
            forDriverReport,
            forCompanyReport,
            forStaffReport,
            forShowroomReport,
            page = 1,
            limit = 10,
            status = '',
            driverId,
            showroomId,
            providerId,
            companyId,
            verified,
            staffId,
            all = false,
            hasPickupDate, // Add this parameter to filter by pickupDate
            scheduledToday,
                        includeArchived = false
        } = req.query;

        // Convert page and limit to integers
        page = all ? 1 : parseInt(page, 10);
        limit = all ? Number.MAX_SAFE_INTEGER : parseInt(limit, 10);
        
        const query = {};
         // ADD THIS: Exclude archived bookings by default
        if (!includeArchived || includeArchived === 'false') {
            query.archived = { $ne: true };
        }
        query._includeHidden = true;
        // CRITICAL: Check and update bookings where pickupDate has been reached
        await updateScheduledBookingsThrottled();

        // Handle pickupDate filter
        if (hasPickupDate === 'true') {
            query.pickupDate = { $exists: true, $ne: null };
            // Optionally filter by status for scheduled bookings
            if (!status) {
                query.status = 'Scheduled';
            }
            // Enable hidden for scheduled bookings if needed
            query._includeHidden = true;
        } else if (hasPickupDate === 'false') {
            query.pickupDate = { $exists: false };
            query._includeHidden = false; // Explicitly disable for non-scheduled
        }

        // Only include hidden if specifically needed for scheduled bookings
        if (!query._includeHidden) {
            // For financial calculations, we typically don't want hidden/deleted documents
            query.isDeleted = { $ne: true }; // Assuming soft delete field
            query.isHidden = { $ne: true };  // Assuming hidden field
        }

       // In your getAllBookings function, modify the status handling:
        if (req.query.onlyScheduled === 'true') {
            query.status = 'Scheduled';
            query._includeHidden = true; // Include hidden for scheduled
        } else if (status) {
            if (Array.isArray(status)) {
                query.status = { $nin: status }
            } else {
                query.status = { $ne: status }
            }
        }

        // If driverId as query then fetch drivers bookings
        if (driverId) {
            query.driver = new mongoose.Types.ObjectId(driverId);
        }

        // If driverId as query then fetch drivers bookings
        if (verified) {
            query.verified = verified
        }

        // If providerId as query then fetch provider bookings
        if (providerId) {
            query.provider = new mongoose.Types.ObjectId(providerId);
        }

        // Add this to your backend controller
        if (showroomId) {
            query.showroom = new mongoose.Types.ObjectId(showroomId);
        }

        // If providerId as query then fetch company bookings
        if (companyId) {
            query.company = new mongoose.Types.ObjectId(companyId);
            query.workType = 'RSAWork'
        }

        //----------------------------------------
        if (staffId) {
            query.$and = [
                {
                    $or: [
                        {
                            $and: [
                                { receivedUserId: new mongoose.Types.ObjectId(staffId) },
                                { receivedUser: 'Staff' }
                            ]
                        },
                        {
                            $and: [
                                { previousReceivedUserId: new mongoose.Types.ObjectId(staffId) },
                                { previousReceivedUser: 'Staff' }
                            ]
                        }
                    ]
                }
            ];
        }

        // Handle search
        if (search) {
            // Overridinf the custom plugin
            query._includeHidden = true;

            const searchQuery = search.trim();
            const dateRegex = /^\d{2}\/\d{2}\/\d{4}$/;

            // Handle date search separately
            if (dateRegex.test(searchQuery)) {
                const [day, month, year] = searchQuery.split('/');
                const startOfDay = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
                const endOfDay = new Date(`${year}-${month}-${day}T23:59:59.999Z`);
                query.createdAt = { $gte: startOfDay, $lte: endOfDay };
            } else {
                const regex = plainRegex(searchQuery);

                // Search conditions array
                const searchConditions = bookingFieldConditions(searchQuery);

                const [matchingDrivers, matchingProviders, matchingCompanies, matchingShowrooms] = await Promise.all([
                    Driver.find({ name: regex }).select('_id').lean(),
                    Provider.find({ name: regex }).select('_id').lean(),
                    Company.find({ name: regex }).select('_id').lean(),
                    Showroom.find({ name: regex }).select('_id').lean()
                ]);

                if (matchingDrivers.length > 0) {
                    searchConditions.push({ driver: { $in: matchingDrivers.map(d => d._id) } });
                }
                if (matchingProviders.length > 0) {
                    searchConditions.push({ provider: { $in: matchingProviders.map(p => p._id) } });
                }
                if (matchingCompanies.length > 0) {
                    searchConditions.push({ company: { $in: matchingCompanies.map(c => c._id) } });
                }
                if (matchingShowrooms.length > 0) {
                    searchConditions.push({ showroom: { $in: matchingShowrooms.map(c => c._id) } });
                }

                query.$and = [...(query.$and || []), { $or: searchConditions }];
            }
        }

        if (scheduledToday === 'true') {
            const today = new Date();
            const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
            const endOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999);

            if(query.$or){
                query.$or.push({ status: 'Scheduled' }, { pickupDate: { $gte: startOfToday, $lte: endOfToday } })
            } else {
                query.$or = [ { status: 'Scheduled' }, { pickupDate: { $gte: startOfToday, $lte: endOfToday } } ]
            }
        }

        if (startDate && endingDate && !(search && isIdentifierSearch(search))) {
            const startOfDay = new Date(`${startDate}T00:00:00.000Z`);
            const endOfDay = new Date(`${endingDate}T23:59:59.999Z`);

            query.createdAt = {
                $gte: startOfDay,
                $lte: endOfDay
            };
        }
  const financialQuery = { ...query };
        
        // For financial calculations, always exclude hidden/deleted documents
        delete financialQuery._includeHidden;
        financialQuery.isDeleted = { $ne: true };
        financialQuery.isHidden = { $ne: true };

        // Pagination and sorting by createdAt in descending order
        // Company report quick filters (list only; the totals above stay for the whole period)
        const { companyPaid, invoiceMissing, companyOnly } = req.query;
        const extraFilters = [];
        // Unpaid company cases page: company (RSAWork) bookings of every company
        if (companyOnly === 'true') {
            query.workType = 'RSAWork';
            if (!query.company) extraFilters.push({ company: { $ne: null } });
        }
        if (companyPaid === 'zero') {
            extraFilters.push({ receivedAmountByCompany: { $in: [0, null] } });
        } else if (companyPaid === 'partial') {
            // something received, but less than the payable amount
            extraFilters.push({ receivedAmountByCompany: { $gt: 0 } });
            extraFilters.push({ $expr: { $lt: [{ $ifNull: ['$receivedAmountByCompany', 0] }, { $ifNull: ['$totalAmount', 0] }] } });
        } else if (companyPaid === 'received') {
            extraFilters.push({ receivedAmountByCompany: { $gt: 0 } });
        }
        if (invoiceMissing === 'true') {
            extraFilters.push({ $or: [{ invoiceNumber: { $in: [null, ''] } }, { invoiceNumber: { $regex: '^\\s*$' } }] });
        }
        if (extraFilters.length) {
            query.$and = [...(query.$and || []), ...extraFilters];
        }

        const totalQ = Booking.countDocuments(query);
        const bookingsQ = Booking.find(query)
            .populate('baselocation')
            .populate('showroom')
            .populate('serviceType')
            .populate('company')
            .populate('driver')
            .populate('provider')
            .populate('receivedUserId')
            .populate('previousReceivedUserId')
            .skip(all ? 0 : (page - 1) * limit)
            .limit(limit)
            .sort({ createdAt: -1 })
            .lean();


        financialQuery.workType = { $ne: 'RSAWork' };

        // (removed a debug-only query that printed every matching booking to the log on each request)

        // Now run your original aggregation with the corrected totalOverall
        const aggregationResultQ = Booking.aggregate([
            {
                $match: {
                    ...financialQuery, // Use financialQuery here
                    ...((forDriverReport !== undefined || forStaffReport !== undefined || forCompanyReport !== undefined || forShowroomReport !== undefined) && { cashPending: false }),
                    ...((forCompanyReport !== undefined) && { workType: 'RSAWork' }),
                    ...(forDriverReport && {
                        $or: [
                            { receivedUser: { $ne: 'Staff' } },
                            { receivedUser: 'Staff', partialReceivedAmountStaff: true },
                            { receivedUser: "Driver" },
                            { receivedUser: { $exists: false } },
                            {
                                $and: [
                                    { receivedUser: "Staff" },
                                    { multipleReceivedUser: true },
                                    { previousReceivedUser: "Driver" }
                                ]
                            }
                        ]
                    }),
                    ...(forStaffReport && {
                        $or: [
                            { receivedUser: 'Staff' },
                            { previousReceivedUser: 'Staff' }
                        ]
                    }),
                    ...(forShowroomReport && {
                        showroom: showroomId ? new mongoose.Types.ObjectId(showroomId) : { $exists: true }
                    })
                }
            },
            {
                $group: {
                    _id: null,
                    totalCollected: {
                        $sum: forStaffReport
                            ? "$givenAmountByStaff"
                            : forDriverReport
                                ? {
                                    $cond: [
                                        {
                                            $or: [
                                                {
                                                    $and: [
                                                        { $eq: ["$receivedUser", "Staff"] },
                                                        { $eq: ["$partialReceivedAmountStaff", true] }
                                                    ]
                                                },
                                                {
                                                    $and: [
                                                        { $eq: ["$previousReceivedUser", "Staff"] },
                                                        { $eq: ["$partialReceivedAmountStaff", true] }
                                                    ]
                                                },
                                                {
                                                    $and: [
                                                        { $eq: ["$receivedUser", "Staff"] },
                                                        { $eq: ["$multipleReceivedUser", true] },
                                                        { $eq: ["$previousReceivedUser", "Driver"] }
                                                    ]
                                                }
                                            ]
                                        },
                                        {
                                            $cond: [
                                                {
                                                    $and: [
                                                        { $eq: ["$receivedUser", "Staff"] },
                                                        { $eq: ["$multipleReceivedUser", true] },
                                                        { $eq: ["$previousReceivedUser", "Driver"] },
                                                        { $eq: ["$receivedAmountDriver", "$receivedAmount"] },
                                                        { $ne: ["$receivedAmountStaff", "$givenAmountByStaff"] }
                                                    ]
                                                },
                                                '$totalAmount',
                                                {
                                                    $cond: [
                                                        {
                                                            $and: [
                                                                { $eq: ["$receivedAmount", "$totalAmount"] },
                                                                { $eq: ["$receivedUser", "Staff"] },
                                                                { $eq: ["$multipleReceivedUser", true] },
                                                                { $eq: ["$previousReceivedUser", "Driver"] }
                                                            ]
                                                        },
                                                        "$receivedAmount",
                                                        {
                                                            $cond: [
                                                                {
                                                                    $and: [
                                                                        { $eq: ["$receivedUser", "Staff"] },
                                                                        { $eq: ["$multipleReceivedUser", true] },
                                                                        { $eq: ["$previousReceivedUser", "Driver"] }
                                                                    ]
                                                                },
                                                                "$receivedAmountDriver",
                                                                "$receivedAmountStaff"
                                                            ]
                                                        }
                                                    ]
                                                }
                                            ]
                                        },
                                        "$receivedAmount"
                                    ]
                                }
                                : forCompanyReport
                                    ? "$receivedAmountByCompany"
                                    : forShowroomReport
                                        ? "$receivedAmountShowroom"
                                        : "$receivedAmount"
                    },
                    totalOverall: {
                        $sum: forStaffReport
                            ? "$receivedAmountStaff"
                            : forDriverReport
                                ? {
                                    $cond: [
                                        {
                                            $or: [
                                                {
                                                    $and: [
                                                        { $eq: ["$receivedUser", "Staff"] },
                                                        { $eq: ["$partialReceivedAmountStaff", true] }
                                                    ]
                                                },
                                                {
                                                    $and: [
                                                        { $eq: ["$receivedUser", "Staff"] },
                                                        { $eq: ["$partialReceivedAmountStaff", true] }
                                                    ]
                                                }
                                            ]
                                        },
                                        "$totalAmount",
                                        {
                                            $cond: [
                                                {
                                                    $or: [
                                                        { $ne: ["$receivedUser", "Staff"] },
                                                        { $ne: ["$previousReceivedUser", "Staff"] }
                                                    ]
                                                },
                                                "$totalAmount",
                                                0
                                            ]
                                        }
                                    ]
                                }
                                : forCompanyReport
                                    ? "$totalAmount"
                                    : forShowroomReport
                                        ? "$showroomAmount"
                                        : "$totalAmount"
                    },
                    advanceData: {
                        $push: {
                            $cond: [
                                {
                                    $or: [
                                        {
                                            $and: [
                                                { $eq: ["$receivedUser", "Staff"] },
                                                { $eq: ["$fileNumber", "Advance Deduction"] },
                                                staffId ? { $eq: ["$receivedUserId", new mongoose.Types.ObjectId(staffId)] } : true
                                            ]
                                        },
                                        {
                                            $and: [
                                                { $eq: ["$previousReceivedUser", "Staff"] },
                                                { $eq: ["$fileNumber", "Advance Deduction"] },
                                                staffId ? { $eq: ["$previousReceivedUserId", new mongoose.Types.ObjectId(staffId)] } : true
                                            ]
                                        }
                                    ]
                                },
                                {
                                    receivedAmount: { $toDouble: "$receivedAmount" },
                                    givenAmountByStaff: { $toDouble: "$givenAmountByStaff" }
                                },
                                null
                            ]
                        }
                    }
                }
            },
            {
                $project: {
                    totalCollected: 1,
                    totalOverall: 1,
                    advanceToCollectFromStaff: {
                        $let: {
                            vars: {
                                advanceItems: {
                                    $filter: {
                                        input: "$advanceData",
                                        as: "item",
                                        cond: { $ne: ["$$item", null] }
                                    }
                                }
                            },
                            in: {
                                $subtract: [
                                    { $sum: "$$advanceItems.receivedAmount" },
                                    { $sum: "$$advanceItems.givenAmountByStaff" }
                                ]
                            }
                        }
                    }
                }
            }
        ]);

        const aggregationResult2Q = Booking.aggregate([
            {
                $match: {
                    ...financialQuery, // Use financialQuery here
                    ...((forDriverReport !== undefined || forStaffReport !== undefined || forCompanyReport !== undefined || forShowroomReport !== undefined) && { partialPayment: true }),
                    ...((forCompanyReport !== undefined) && { workType: 'RSAWork' }),
                    ...(forDriverReport && { receivedUser: { $ne: 'Staff' } })
                }
            },
            {
                $group: {
                    _id: null,
                    totalPartialAmount: { $sum: "$partialAmount" }
                }
            }
        ]);

        // the page, the count and both totals are independent: one wait instead of four
        const [total, bookings, aggregationResult, aggregationResult2] = await Promise.all([totalQ, bookingsQ, aggregationResultQ, aggregationResult2Q]);

        //---------------------------
        const balanceAmount = bookings.reduce((total, booking) => {
            if (forStaffReport) {
                const isStaffInvolved = booking.receivedUser === 'Staff' || booking.previousReceivedUser === 'Staff';
                return isStaffInvolved ? total + (booking.givenAmountByStaff || 0) : total;
            }

            if (forDriverReport &&
                (booking.receivedUser === 'Staff' || booking.previousReceivedUser === 'Staff') &&
                booking.partialReceivedAmountStaff === true) {
                return total + (booking.receivedAmountStaff || 0);
            }
            if (forShowroomReport) {
                // Calculate showroom-specific balance
                return total + (booking.receivedAmountShowroom || 0);
            }
            return total + (booking.receivedAmount || 0);
        }, 0);
        // Add enable field to scheduled bookings
        chekcAndUpdatebookingIsEnable(bookings)

        // Extract financial data from aggregation result
        const totalCollectedAmount = aggregationResult[0]?.totalCollected || 0;
        const overallAmount = aggregationResult[0]?.totalOverall || 0;
        const advanceToCollectFromStaff = aggregationResult[0]?.advanceToCollectFromStaff || 0;
        let balanceAmountToCollect = overallAmount - totalCollectedAmount;
        balanceAmountToCollect += aggregationResult2[0]?.totalPartialAmount || 0


        routeLogger.info({
            doneBy: req.user || 'unknown',
            reportType: forStaffReport ? 'staff' : forDriverReport ? 'driver' : forCompanyReport ? 'company' : 'general'
        }, 'Booking fetch success.');

        return res.status(200).json({
            total,
            page: all ? 1 : page,
            limit: all ? total : limit,
            totalPages: all ? 1 : Math.ceil(total / limit),
            bookings,
            balanceAmount,
            financials: {
                totalCollectedAmount,
                overallAmount,
                balanceAmountToCollect: balanceAmountToCollect,
                advanceToCollectFromStaff
            }
        });
    } catch (error) {
        console.error('Error fetching bookings:', error);
        res.status(500).json({ message: 'Server error while fetching bookings' });
    }
};
exports.pendingPaymentBooking = async (req, res) => {
  try {
    const { 
      companyId, 
      search, 
      page = 1, 
      limit = 10
    } = req.query;
    
    console.log('✅ Pending payments route called with:', { 
      companyId, 
      search, 
      page, 
      limit
    });

    // Validate companyId
    if (!companyId) {
      return res.status(400).json({
        success: false,
        message: 'Company ID is required'
      });
    }

    // STRICT QUERY with $nor - More efficient
    const query = { 
      company: new mongoose.Types.ObjectId(companyId),
      workType: 'RSAWork',
      status: 'Order Completed', // Hardcoded
      $nor: [
        { invoiceNumber: { $exists: true, $ne: null, $ne: "" } }
      ]
    };

    console.log('STRICT Base query with $nor:', JSON.stringify(query));

    // Add search if provided - but don't modify the core conditions
    if (search && search.trim() !== '') {
      const searchQuery = search.trim();
      const dateRegex = /^\d{2}\/\d{2}\/\d{4}$/;

      // Handle date search separately
      if (dateRegex.test(searchQuery)) {
        const [day, month, year] = searchQuery.split('/');
        const startOfDay = new Date(`${year}-${month}-${day}T00:00:00.000Z`);
        const endOfDay = new Date(`${year}-${month}-${day}T23:59:59.999Z`);
        query.createdAt = { $gte: startOfDay, $lte: endOfDay };
      } else {
        const regex = plainRegex(searchQuery);
        
        const searchConditions = bookingFieldConditions(searchQuery);

        // Search in related collections
        const [matchingDrivers, matchingProviders, matchingCompanies, matchingShowrooms] = await Promise.all([
          Driver.find({ name: regex }).select('_id').lean(),
          Provider.find({ name: regex }).select('_id').lean(),
          Company.find({ name: regex }).select('_id').lean(),
          Showroom.find({ name: regex }).select('_id').lean()
        ]);

        if (matchingDrivers.length > 0) {
          searchConditions.push({ driver: { $in: matchingDrivers.map(d => d._id) } });
        }
        if (matchingProviders.length > 0) {
          searchConditions.push({ provider: { $in: matchingProviders.map(p => p._id) } });
        }
        if (matchingCompanies.length > 0) {
          searchConditions.push({ company: { $in: matchingCompanies.map(c => c._id) } });
        }
        if (matchingShowrooms.length > 0) {
          searchConditions.push({ showroom: { $in: matchingShowrooms.map(c => c._id) } });
        }

        // Add search conditions without affecting core query
        query.$and = query.$and || [];
        query.$and.push({ $or: searchConditions });
      }
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    
    console.log('Final query to execute:', JSON.stringify(query, null, 2));
    
    // Fetch bookings with pagination
    const [bookings, total] = await Promise.all([
      Booking.find(query)
        .populate('baselocation')
        .populate('showroom')
        .populate('serviceType')
        .populate('company')
        .populate('driver')
        .populate('provider')
        .populate('receivedUserId')
        .populate('previousReceivedUserId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Booking.countDocuments(query)
    ]);

    // Calculate financial data
    const totalOverall = bookings.reduce((sum, booking) => sum + (booking.totalAmount || 0), 0);
    const totalCollected = bookings.reduce((sum, booking) => sum + (booking.receivedAmountByCompany || 0), 0);
    const balanceAmountToCollect = totalOverall - totalCollected;

    console.log(`✅ Found ${bookings.length} pending RSAWork out of ${total} total`);
    console.log('Strict filters applied:');
    console.log('- Company:', companyId);
    console.log('- Work Type: RSAWork');
    console.log('- Status: Order Completed');
    console.log('- Invoice Number: Must NOT exist or be empty');

    res.json({
      success: true,
      bookings,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / parseInt(limit)),
      financials: {
        totalCollectedAmount: totalCollected,
        overallAmount: totalOverall,
        balanceAmountToCollect: balanceAmountToCollect
      },
      filters: {
        status: 'Order Completed',
        workType: 'RSAWork',
        invoiceStatus: 'pending'
      }
    });

  } catch (error) {
    console.error('❌ Error in pendingPaymentBooking:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching pending payments: ' + error.message
    });
  }
};
// Helper function to update scheduled bookings when pickupDate is reached
// Booking lists are opened many times a minute; moving due "Scheduled" cases to
// "Booking Added" once every 15 s is enough and saves a database trip on most requests.
let lastScheduledSweep = 0;
let scheduledSweep = null;
function updateScheduledBookingsThrottled() {
    const now = Date.now();
    if (scheduledSweep) return scheduledSweep;
    if (now - lastScheduledSweep < 15000) return Promise.resolve();
    lastScheduledSweep = now;
    scheduledSweep = updateScheduledBookings().finally(() => { scheduledSweep = null; });
    return scheduledSweep;
}

async function updateScheduledBookings() {
    try {
        const now = new Date();
        const result = await Booking.updateMany(
            {
                status: 'Scheduled',
                pickupDate: { $lte: now }
            },
            {
                $set: {
                    status: 'Booking Added',
                    activatedAt: now
                }
            }
        );

        if (result.modifiedCount > 0) {
            console.log(`Updated ${result.modifiedCount} bookings from Scheduled to Booking Added`);
            
            // Emit socket event for real-time updates
            const updatedBookings = await Booking.find({
                status: 'Booking Added',
                activatedAt: { $gte: new Date(now.getTime() - 1000) } // Bookings updated in the last second
            }).populate('baselocation company driver provider').lean();

            updatedBookings.forEach(booking => {
                io.emit("bookingActivated", {
                    type: 'bookingActivated',
                    bookingId: booking._id,
                    booking: booking
                });
            });
        }
    } catch (error) {
        console.error('Error updating scheduled bookings:', error);
    }
}
// ------------------------------------------------------------------------------------
// Add this to your backend controller file
// Add this to your booking controller
// Add this to your booking controller
exports.getScheduledBookings = async (req, res) => {
    const routeLogger = LoggerFactory.createChildLogger({
        route: '/booking/scheduled',
        handler: 'getScheduledBookings',
    });
    
    try {
        let {
            search,
            page = 1,
            limit = 10,
            all = false
        } = req.query;

        // Convert page and limit to integers
        page = all ? 1 : parseInt(page, 10);
        limit = all ? Number.MAX_SAFE_INTEGER : parseInt(limit, 10);

        // CRITICAL: Check and update bookings where pickupDate has been reached
        await updateScheduledBookings();

        // Query specifically for Scheduled bookings
        const query = { status: 'Scheduled' };

        // Handle search
        if (search) {
            query._includeHidden = true;
            const searchQuery = search.trim();
            const regex = plainRegex(searchQuery);
            
            const searchConditions = bookingFieldConditions(searchQuery);

            const [matchingDrivers, matchingProviders, matchingCompanies, matchingShowrooms] = await Promise.all([
                Driver.find({ name: regex }).select('_id').lean(),
                Provider.find({ name: regex }).select('_id').lean(),
                Company.find({ name: regex }).select('_id').lean(),
                Showroom.find({ name: regex }).select('_id').lean()
            ]);

            if (matchingDrivers.length > 0) {
                searchConditions.push({ driver: { $in: matchingDrivers.map(d => d._id) } });
            }
            if (matchingProviders.length > 0) {
                searchConditions.push({ provider: { $in: matchingProviders.map(p => p._id) } });
            }
            if (matchingCompanies.length > 0) {
                searchConditions.push({ company: { $in: matchingCompanies.map(c => c._id) } });
            }
            if (matchingShowrooms.length > 0) {
                searchConditions.push({ showroom: { $in: matchingShowrooms.map(c => c._id) } });
            }

            query.$and = [...(query.$and || []), { $or: searchConditions }];
        }

        // Pagination and sorting
        const total = await Booking.countDocuments(query);
        let bookings = await Booking.find(query)
            .populate('baselocation')
            .populate('showroom')
            .populate('serviceType')
            .populate('company')
            .populate('driver')
            .populate('provider')
            .populate('receivedUserId')
            .populate('previousReceivedUserId')
            .skip(all ? 0 : (page - 1) * limit)
            .limit(limit)
            .sort({ createdAt: -1 })
            .lean();

        routeLogger.info({
            doneBy: req.user || 'unknown',
            count: bookings.length
        }, 'Scheduled bookings fetch success.');

        return res.status(200).json({
            total,
            page: all ? 1 : page,
            limit: all ? total : limit,
            totalPages: all ? 1 : Math.ceil(total / limit),
            bookings
        });
    } catch (error) {
        console.error('Error fetching scheduled bookings:', error);
        res.status(500).json({ message: 'Server error while fetching scheduled bookings' });
    }
};
exports.getBookingStats = async (req, res) => {
  const routeLogger = LoggerFactory.createChildLogger({
    route: '/booking/stats',
    handler: 'getBookingStats',
  });
  
  try {
    const { date } = req.query;
    
    if (!date) {
      return res.status(400).json({ message: 'Date parameter is required' });
    }
    
    const selectedDate = new Date(date);
    const yesterday = new Date(selectedDate);
    yesterday.setDate(yesterday.getDate() - 1);
    
    const dayBeforeYesterday = new Date(selectedDate);
    dayBeforeYesterday.setDate(dayBeforeYesterday.getDate() - 1);
    
    const formatDate = (date) => date.toISOString().split('T')[0];
    
    // Create date ranges
    const todayStart = new Date(`${formatDate(selectedDate)}T00:00:00.000Z`);
    const todayEnd = new Date(`${formatDate(selectedDate)}T23:59:59.999Z`);
    
    const yesterdayStart = new Date(`${formatDate(yesterday)}T00:00:00.000Z`);
    const yesterdayEnd = new Date(`${formatDate(yesterday)}T23:59:59.999Z`);
    
    const historicalEnd = new Date(`${formatDate(dayBeforeYesterday)}T00:00:00.000Z`);
    
    // Build aggregation pipelines
    const buildPipeline = (startDate, endDate = null) => {
      const matchStage = {};
      
      if (endDate) {
        matchStage.createdAt = { $gte: startDate, $lte: endDate };
      } else {
        matchStage.createdAt = { $lt: startDate };
      }
      
      return [
        { $match: matchStage },
        {
          $group: {
            _id: null,
            newBookings: { $sum: { $cond: [{ $eq: ['$status', 'Booking Added'] }, 1, 0] } },
            completedBookings: { $sum: { $cond: [{ $eq: ['$status', 'Order Completed'] }, 1, 0] } },
            verifiedBookings: { $sum: { $cond: ['$verified', 1, 0] } },
            feedbackBookings: { $sum: { $cond: ['$feedbackCheck', 1, 0] } },
            accountantVerifiedBookings: { $sum: { $cond: ['$accountantVerified', 1, 0] } },
            cashPendingBookings: { $sum: { $cond: ['$cashPending', 1, 0] } },
            totalBookings: { $sum: 1 }
          }
        }
      ];
    };
    
    // Execute all queries in parallel
    const [todayStats, yesterdayStats, historicalStats] = await Promise.all([
      Booking.aggregate(buildPipeline(todayStart, todayEnd)),
      Booking.aggregate(buildPipeline(yesterdayStart, yesterdayEnd)),
      Booking.aggregate(buildPipeline(historicalEnd)) // Historical data
    ]);
    
    // Default empty stats
    const defaultStats = {
      newBookings: 0,
      completedBookings: 0,
      verifiedBookings: 0,
      feedbackBookings: 0,
      accountantVerifiedBookings: 0,
      cashPendingBookings: 0,
      totalBookings: 0
    };
    
    const stats = {
      today: todayStats[0] || defaultStats,
      yesterday: yesterdayStats[0] || defaultStats,
      historical: historicalStats[0] || defaultStats
    };
    
    routeLogger.info({ selectedDate }, 'Booking stats fetched successfully');
    
    res.status(200).json(stats);
  } catch (error) {
    console.error('Error fetching booking stats:', error);
    routeLogger.error({ error }, 'Error fetching booking stats');
    res.status(500).json({ message: 'Server error while fetching booking stats' });
  }
};
// Controller to get a booking by ID
exports.getBookingById = async (req, res) => {
    const { id } = req.params;

    try {
        const booking = await Booking.findById(id)
            .populate('baselocation') // Populate related documents
            .populate('showroom')
            .populate('serviceType')
            .populate('company')
            .populate('driver')
            .populate('provider');

        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        res.status(200).json(booking);
    } catch (error) {
        console.error('Error fetching booking by ID:', error);
        res.status(500).json({ message: 'Server error while fetching the booking' });
    }
};

// Controller to get a booking by ID
exports.getBookingByIdNew = async (req, res) => {
    const { id } = req.params;
try {
        // Bypass the visibleFilter plugin by using findOne with _includeHidden
        const booking = await Booking.findOne({ 
            _id: id,
            _includeHidden: true  // This will bypass the filter
        })
        .populate('baselocation')
        .populate('showroom')
        .populate('serviceType')
        .populate('company')
        .populate('driver')
        .populate('provider');
  
        if (!booking) {
            return res.status(404).json({ 
                success: false,
                message: 'Booking not found'
            });
        }

        res.status(200).json({
            success: true,
            booking
        });
    } catch (error) {
        console.error('Error fetching booking by ID:', error);
        
        if (error.name === 'CastError') {
            return res.status(400).json({ 
                success: false,
                message: 'Invalid booking ID format' 
            });
        }

        res.status(500).json({ 
            success: false,
            message: 'Server error while fetching the booking',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

// Controller to update a booking by ID
exports.updateBooking = async (req, res) => {
    const { id } = req.params;
    const updatedData = req.body;

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/booking',
        handler: 'updateBooking',
    });

    try {
        // Bypass the visibleFilter plugin when finding by ID
        const booking = await Booking.findOne({ 
            _id: id,
            _includeHidden: true  // This will bypass the filter
        });
        
        if (!booking) {
            routeLogger.error({
                bookingId: id
            }, 'Booking not found for update');
            return res.status(404).json({ 
                success: false,
                message: 'Booking not found'
            });
        }
        // Handle payment settlement updates
        if (updatedData.paymentSettlement) {
            // Set receivedUser and receivedUserId when payment is settled
            if (booking.driver) {
                updatedData.receivedUser = 'Driver';
                updatedData.receivedUserId = booking.driver._id;
            } else if (booking.provider) {
                updatedData.receivedUser = 'Provider';
                updatedData.receivedUserId = booking.provider._id;
            }
            
            routeLogger.info({
                bookingId: id,
                receivedUser: updatedData.receivedUser,
                receivedUserId: updatedData.receivedUserId
            }, 'Payment settlement updated with receiver info');
        }


        if (updatedData.workType === 'PaymentWork') {
            updatedData.company = null
        }

        if (booking.status === "Rejected") {
            updatedData.status = 'Booking Added'
        }

        // Check if the body contains 'driver' and handle 'provider' if it exists
        if (updatedData.driver) {
            // Remove the provider (when a driver is being set) and fetch the driver at the same time;
            // the booking was already loaded above, no need to read it again.
            const [, driver] = await Promise.all([
                booking.provider ? Booking.updateOne({ _id: id }, { $unset: { provider: "" } }) : null,
                Driver.findById(updatedData.driver).select('vehicle').lean(),
            ]);
            if (!driver) {

                routeLogger.info({
                    doneBy: req.user || 'unknown'
                }, 'Driver not found...');

                return res.status(404).json({ message: "Driver not found" });
            }

            // Find the selected vehicle for the driver
            const selectedVehicle = driver.vehicle.find(
                (item) => item.serviceType.toString() === updatedData.serviceType.toString()
            );

            if (!selectedVehicle) {

                routeLogger.info({
                    doneBy: req.user || 'unknown'
                }, 'Vehicle not found for the selected service type...');

                return res.status(404).json({ message: "Vehicle not found for the selected service type" });
            }

            updatedData.vehicleNumber = selectedVehicle.vehicleNumber
        }

        // Check if the body contains 'provider' and handle 'driver' if it exists
        if (updatedData.provider && booking.driver) {
            // A provider is being set: remove the driver (booking already loaded above)
            await Booking.updateOne({ _id: id }, { $unset: { driver: "" } });
        }
        // Handle uploaded images
        if (req.files && req.files.length > 0) {
            if (updatedData.dropoffTime) {
                updatedData.dropoffImages = req.files.map(file => file.filename);
            } else {
                updatedData.pickupImages = req.files.map(file => file.filename);
            }
        }

        // update driver transfer amount
        if (updatedData.transferedSalary) {
            const newTransferedSalary = (booking.transferedSalary || 0) + updatedData.transferedSalary;
            if (newTransferedSalary !== booking.driverSalary) {
                return res.status(400).json({
                    message: 'Driver Transfer amount should be equal to Driver Salary'
                });
            }
            updatedData.transferedSalary = newTransferedSalary
        }

        if (updatedData.invoiceNumber) {
            booking.invoiceNumber = updatedData.invoiceNumber
            // booking.invoiceStatus = 
        }

        // If the total ammount changed then check with redeemed if redeem for this booking
        if (
            booking.rewardAmount !== updatedData.rewardAmount && updatedData.totalAmount
        ) {
            updatedData.totalAmount -= Number(updatedData.rewardAmount) || 0;
            updatedData.rewardAmount = Number(updatedData.rewardAmount) || 0;
        }

  const updatedBooking = await Booking.findOneAndUpdate(
            { _id: id, _includeHidden: true },
            updatedData,
            { 
                new: true,
                runValidators: true
            }
        )
            .populate('baselocation') // Populate related documents
            .populate('showroom')
            .populate('serviceType')
            .populate('company')
            .populate('driver')
            .populate('provider')
                .exec(); // Add .exec() to properly handle the promise


        if (!updatedBooking) {
            return res.status(404).json({ message: 'Booking not found' });
        }
        // Notify booking update for realtime udpate 
        // emit an event to socket connection for realtime changes
        io.emit("newChanges", {
            type: 'update',
            bookingId: updatedBooking._id,
            status: updatedBooking.status,
            updatedBooking

        });

       let receiver = updatedBooking.driver || updatedBooking.provider;
let receiverOld = (booking.driver ? booking.driver._id : null) || (booking.provider ? booking.provider._id : null);

const isDifferentReceiver = receiver?._id?.toString() !== receiverOld?.toString();
        if (receiver?.fcmToken && isDifferentReceiver) {
            // A case was (re)assigned to this driver/provider → push with the alert sound.
            // Never let a push failure turn a saved update into an error for the office.
            try {
                const notificationResult = await NotificationService.sendNotification({
                    token: receiver.fcmToken,
                    title: 'New Booking Notification',
                    body: `New case ${updatedBooking.fileNumber || ''} assigned to you${updatedBooking.location ? ` · Pickup: ${String(updatedBooking.location).slice(0, 80)}` : ''}`,
                    sound: 'alert'
                });
                console.log('notificationResult', notificationResult?.success);
            } catch (e) {
                routeLogger.warn({ bookingId: id, error: e.message }, 'Push to driver failed');
            }
        }

        routeLogger.info({
            fileNumber: updatedBooking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Booking updated successfully...');

        res.status(200).json({ message: 'Booking updated successfully', booking: updatedBooking });
    }  catch (error) {
  routeLogger.error({
    error: error.message,
    stack: error.stack,
    bookingId: id
  }, 'Error updating booking');
  res.status(500).json({ message: 'Error updating booking', error: error.message });
}
};

// Controller for updatatin pickup details from admin side 
exports.updatePickupByAdmin = async (req, res) => {
    try {
        const { id } = req.params;

        const {
            totalDistence,
            totalAmount,
            pickupTime,
            dropoffTime,
            serviceVehicleNumber,
            driverSalaryCheck,
            compnayAmountCheck,
            remark,
        } = req.body;

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/booking',
            handler: 'updateBooking',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'Update Booking pickup details process started...');

        // Update the booking details
        const updatedBooking = await Booking.findByIdAndUpdate(
            id,
            {
                totalDistence,
                totalAmount,
                pickupTime,
                dropoffTime,
                driverSalaryCheck,
                compnayAmountCheck,
                remark,
                serviceVehicleNumber,
                status: 'Order Completed',
            },
            { new: true } // Return the updated document
        );

        await checkVehicleServiceStatus(updatedBooking)

        if (!updatedBooking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }
        // emit an event to socket connection for realtime changes
        io.emit("newChanges", {
            type: 'update',
            bookingId: updatedBooking._id,
            status: updatedBooking.status
        })

        routeLogger.info({
            fileNumber: updatedBooking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Pickup Details updated successfully...');

        res.status(200).json({
            message: 'Booking updated successfully.',
            booking: updatedBooking,
        });
    } catch (error) {
        console.error('Error updating booking:', error);
        res.status(500).json({ message: 'Internal server error.', error: error.message });
    }
};
exports.uploadImage = async (req, res) => {
    if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
    }

    const filename = req.file.filename;
    res.status(200).json({ filename });
};

// remove the pickup image 
exports.changePickupImages = async (req, res) => {
    const { id, index } = req.params;

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/booking',
        handler: 'updateBooking',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to update the pickup image for the booking has started....');

    if (!id) {
        return res.status(400).json({ message: "ID is required" });
    }

    try {
        // Find the booking by ID
        let booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        // Check if the index is valid
        if (index < 0 || index >= booking.pickupImages.length) {
            return res.status(400).json({ message: "Invalid index" });
        }

        // Save the updated booking
        booking.pickupImages[index] = req?.file?.filename || booking.pickupImages[index];

        if (booking.pickupImages.length < 3) {
            booking.pickupImagePending = true
        } else {
            booking.pickupImagePending = false
        }

        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Pickup image changes updated successfully...');

        res.status(200).json({
            message: "Image removed successfully",
            pickupImagePending: booking.pickupImagePending,
        });
    } catch (error) {
        console.error("Error removing pickup image:", error);
        res.status(500).json({ error: error.message });
    }
};

// add pickup images
exports.addPickupImages = async (req, res) => {
    const { id } = req.params;

    try {
        const routeLogger = LoggerFactory.createChildLogger({
            route: '/add-pickup-image',
            handler: 'addPickupImages',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to add the pickup image for the booking has started....');

        // Find the booking document by ID
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        // Validate files were uploaded
        if (!req.files || !req.files.length) {
            return res.status(400).json({ message: 'No images were uploaded.' });
        }

        // Get new image paths with validation
        const newImages = req.files.map(file => {
            if (!file.filename) {
                routeLogger.warn('File missing filename property', { file });
                throw new Error('Invalid file upload');
            }
            return file.filename;
        });

        routeLogger.info(`Processing ${newImages.length} new images`);

        // Calculate the total number of images
        const totalImages = booking.pickupImages.length + newImages.length;

        if (totalImages > 6) {
            return res.status(400).json({
                message: `Limit exceeded. You can upload a maximum of 6 images for pickup images. You already have ${booking.pickupImages.length} images.`,
            });
        }

        // Add retry mechanism for database save
        const maxRetries = 3;
        let retryCount = 0;
        let savedSuccessfully = false;

        while (retryCount < maxRetries && !savedSuccessfully) {
            try {
                // Use atomic update to prevent race conditions
                const updatedBooking = await Booking.findByIdAndUpdate(
                    id,
                    {
                        $push: { 
                            pickupImages: { 
                                $each: newImages 
                            } 
                        },
                        $set: { 
                            pickupImagePending: booking.pickupImages.length + newImages.length < 3 
                        }
                    },
                    { 
                        new: true,
                        runValidators: true 
                    }
                );

                if (!updatedBooking) {
                    throw new Error('Booking update failed');
                }

                savedSuccessfully = true;
                booking.pickupImages = updatedBooking.pickupImages;
                booking.pickupImagePending = updatedBooking.pickupImagePending;

                routeLogger.info({
                    fileNumber: booking.fileNumber || 'unknown',
                    doneBy: req.user || 'unknown',
                    imagesAdded: newImages.length,
                    totalImages: updatedBooking.pickupImages.length
                }, 'Pickup images added successfully....');

            } catch (dbError) {
                retryCount++;
                routeLogger.warn(`Database save attempt ${retryCount} failed`, {
                    error: dbError.message,
                    retryCount
                });

                if (retryCount === maxRetries) {
                    throw new Error(`Failed to save after ${maxRetries} attempts: ${dbError.message}`);
                }

                // Wait before retrying (exponential backoff)
                await new Promise(resolve => setTimeout(resolve, 1000 * retryCount));
            }
        }

        res.status(200).json({
            message: 'Pickup images added successfully',
            pickupImages: booking.pickupImages,
            pickupImagePending: booking.pickupImagePending,
            imagesAdded: newImages.length,
            totalImages: booking.pickupImages.length
        });

    } catch (error) {
        console.error('Error in addPickupImages:', error);
        
        // Log detailed error information
        routeLogger.error({
            error: error.message,
            stack: error.stack,
            bookingId: id,
            filesCount: req.files ? req.files.length : 0
        }, 'Failed to add pickup images');

        res.status(500).json({ 
            message: 'Error updating booking', 
            error: error.message,
            suggestion: 'Please try uploading the images again'
        });
    }
};

// remove the dropoff image 
exports.changeDropoffImages = async (req, res) => {
    const { id, index } = req.params;

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/change-pickup-image',
        handler: 'changeDropoffImages',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to change the pickup image for the booking has started....');

    if (!id) {
        return res.status(400).json({ message: "ID is required" });
    }

    try {
        // Find the booking by ID
        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        const dropoffImages = booking.dropoffImages;

        // Check if the index is valid
        if (index < 0 || index >= dropoffImages.length) {
            return res.status(400).json({ message: "Invalid index" });
        }

        // Check after removal
        booking.dropoffImagePending = dropoffImages.length < 3;

        // Save the updated booking
        booking.dropoffImages[index] = req?.file?.filename || booking.dropoffImages[index];
        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'DropOf Image removed successfully....');

        res.status(200).json({
            message: "Image removed successfully",
            dropoffImagePending: booking.dropoffImagePending,

        });
    } catch (error) {
        console.error("Error removing dropoff image:", error);
        res.status(500).json({ error: error.message });
    }
};
// Add these new endpoints to your backend

// Remove pickup image
exports.removePickupImage = async (req, res) => {
    const { id, index } = req.params;

    try {
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        if (index < 0 || index >= booking.pickupImages.length) {
            return res.status(400).json({ message: "Invalid index" });
        }

        // Remove the image from the array
        booking.pickupImages.splice(index, 1);
        
        // Update pending status
        booking.pickupImagePending = booking.pickupImages.length < 3;
        
        await booking.save();

        res.status(200).json({
            message: "Image removed successfully",
            pickupImagePending: booking.pickupImagePending,
        });
    } catch (error) {
        console.error("Error removing pickup image:", error);
        res.status(500).json({ error: error.message });
    }
};

// Remove dropoff image
exports.removeDropoffImage = async (req, res) => {
    const { id, index } = req.params;

    try {
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        if (index < 0 || index >= booking.dropoffImages.length) {
            return res.status(400).json({ message: "Invalid index" });
        }

        // Remove the image from the array
        booking.dropoffImages.splice(index, 1);
        
        // Update pending status
        booking.dropoffImagePending = booking.dropoffImages.length < 3;
        
        await booking.save();

        res.status(200).json({
            message: "Image removed successfully",
            dropoffImagePending: booking.dropoffImagePending,
        });
    } catch (error) {
        console.error("Error removing dropoff image:", error);
        res.status(500).json({ error: error.message });
    }
};
// Remove all dropoff images at once
exports.removeAllDropoffImages = async (req, res) => {
    const { id } = req.params;

    try {
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        // Remove all dropoff images by setting the array to empty
        booking.dropoffImages = [];
        
        // Set pending status to true since all images are removed
        booking.dropoffImagePending = true;
        
        await booking.save();

        res.status(200).json({
            message: "All dropoff images removed successfully",
            dropoffImages: booking.dropoffImages,
            dropoffImagePending: booking.dropoffImagePending,
        });
    } catch (error) {
        console.error("Error removing all dropoff images:", error);
        res.status(500).json({ error: error.message });
    }
};
// add dropoff images
exports.addDropoffImages = async (req, res) => {
    const { id } = req.params;
    const routeLogger = LoggerFactory.createChildLogger({
        route: '/change-pickup-image',
        handler: 'changeDropoffImages',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to add the dropOf image for the booking has started....');

    try {
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        // Validate uploaded files
        if (!req.files || !req.files.length) {
            return res.status(400).json({ message: 'No images were uploaded.' });
        }

        const newImages = req.files.map(file => {
            if (!file.filename) {
                routeLogger.warn('File missing filename property', { file });
                throw new Error('Invalid file upload');
            }
            return file.filename;
        });

        routeLogger.info(`Processing ${newImages.length} new dropoff images`);

        // Check image limit (uncomment if needed)
        // const totalImages = booking.dropoffImages.length + newImages.length;
        // if (totalImages > 6) {
        //     return res.status(400).json({ message: `Limit exceeded. Max 6 images allowed. Current: ${booking.dropoffImages.length}` });
        // }

        // Retry mechanism for database save
        const maxRetries = 3;
        let retryCount = 0;
        let savedSuccessfully = false;

        while (retryCount < maxRetries && !savedSuccessfully) {
            try {
                const updatedBooking = await Booking.findByIdAndUpdate(
                    id,
                    {
                        $push: { 
                            dropoffImages: { 
                                $each: newImages 
                            } 
                        },
                        $set: { 
                            dropoffImagePending: booking.dropoffImages.length + newImages.length < 3 
                        }
                    },
                    { 
                        new: true,
                        runValidators: true 
                    }
                );

                if (!updatedBooking) {
                    throw new Error('Booking update failed');
                }

                savedSuccessfully = true;
                booking.dropoffImages = updatedBooking.dropoffImages;
                booking.dropoffImagePending = updatedBooking.dropoffImagePending;

                routeLogger.info({
                    fileNumber: booking.fileNumber || 'unknown',
                    doneBy: req.user || 'unknown',
                    imagesAdded: newImages.length,
                    totalImages: updatedBooking.dropoffImages.length
                }, 'Dropoff images added successfully....');

            } catch (dbError) {
                retryCount++;
                routeLogger.warn(`Database save attempt ${retryCount} failed`, {
                    error: dbError.message,
                    retryCount
                });

                if (retryCount === maxRetries) {
                    throw new Error(`Failed to save after ${maxRetries} attempts: ${dbError.message}`);
                }

                // Exponential backoff before retry
                await new Promise(resolve => setTimeout(resolve, 1000 * retryCount));
            }
        }

        res.status(200).json({
            message: 'Dropoff images added successfully',
            dropoffImages: booking.dropoffImages,
            dropoffImagePending: booking.dropoffImagePending,
            imagesAdded: newImages.length,
            totalImages: booking.dropoffImages.length
        });

    } catch (error) {
        console.error('Error in addDropoffImages:', error);
        routeLogger.error({
            error: error.message,
            stack: error.stack,
            bookingId: id,
            filesCount: req.files ? req.files.length : 0
        }, 'Failed to add dropoff images');

        res.status(500).json({ 
            message: 'Error updating booking', 
            error: error.message,
            suggestion: 'Please try uploading the images again'
        });
    }
};

//Editing filenumber 
exports.updateFilenumber = async (req, res) => {
    const { fileNumber } = req.body;
    const { id } = req.params;

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/change-pickup-image',
        handler: 'changeDropoffImages',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to add the fileNumber for the booking has started....');

    try {
        // Find the booking by ID and update the fileNumber
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        booking.fileNumber = fileNumber; // Update the fileNumber
        await booking.save(); // Save the updated booking

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Filenumber updated successfully....');

        res.status(200).json({ message: "Filenumber updated successfully" });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Error updating booking", error: error.message });
    }
};

//   Booking verify 
/**
 * Gives the configured points for a booking made by a showroom (and its staff member) — once per booking.
 * Points come from the Points settings (Rewards page): showRoomBookingPoint / showRoomStaffBookingPoint.
 */
async function awardShowroomBookingPoints(booking) {
    if (!booking) return;
    if (!['Showroom', 'ShowroomStaff'].includes(booking.bookedByModel)) return;
    if (!booking.showroom && booking.bookedByModel !== 'ShowroomStaff') return;
    const Points = require('../Model/points');
    const settings = await Points.findOne().lean();
    const showroomPts = Number(settings?.showRoomBookingPoint) || 0;
    const staffPts = Number(settings?.showRoomStaffBookingPoint) || 0;
    if (!showroomPts && !staffPts) return;

    // Claim the booking first so points can never be given twice
    const claimed = await Booking.findOneAndUpdate(
        { _id: booking._id, showroomPointsAwarded: { $ne: true } },
        { $set: { showroomPointsAwarded: true } },
        { new: true }
    ).setOptions({ _includeHidden: true });
    if (!claimed) return;

    const { recordPoints } = require('../services/rewardLedger');
    const showroomId = booking.showroom?._id || booking.showroom;
    if (showroomPts && showroomId) {
        await Showroom.updateOne({ _id: showroomId }, { $inc: { rewardPoints: showroomPts } });
        await recordPoints({ userModel: 'Showroom', user: showroomId, points: showroomPts, kind: 'booking', booking: booking._id, fileNumber: booking.fileNumber, note: 'Booking verified' });
    }
    const staffId = booking.bookedByModel === 'ShowroomStaff' ? (booking.showroomStaff?._id || booking.showroomStaff || booking.createdBy) : null;
    if (staffPts && staffId && mongoose.Types.ObjectId.isValid(String(staffId))) {
        await ShowroomStaff.updateOne({ _id: staffId }, { $inc: { rewardPoints: staffPts } });
        await recordPoints({ userModel: 'ShowroomStaff', user: staffId, points: staffPts, kind: 'booking', booking: booking._id, fileNumber: booking.fileNumber, note: 'Booking verified' });
    }
}
exports.awardShowroomBookingPoints = awardShowroomBookingPoints;

/**
 * Driver + marketing executive booking points (Rewards page settings) — once per booking, on verify.
 * Driver: the driver who did the case. Executive: the one who added the booking's showroom.
 */
async function awardDriverAndExecutivePoints(booking) {
    if (!booking) return;
    const Points = require('../Model/points');
    const settings = await Points.findOne().lean();
    const driverPts = Number(settings?.driverBookingPoint) || 0;
    const execPts = Number(settings?.executiveBookingPoint) || 0;

    const driverId = booking.driver?._id || booking.driver;
    if (driverPts && driverId && mongoose.Types.ObjectId.isValid(String(driverId))) {
        const claimed = await Booking.findOneAndUpdate({ _id: booking._id, driverPointsAwarded: { $ne: true } }, { $set: { driverPointsAwarded: true } })
            .setOptions({ _includeHidden: true });
        if (claimed) {
            await Driver.updateOne({ _id: driverId }, { $inc: { rewardPoints: driverPts } });
            await require('../services/rewardLedger').recordPoints({ userModel: 'Driver', user: driverId, points: driverPts, kind: 'booking', booking: booking._id, fileNumber: booking.fileNumber, note: 'Case verified' });
        }
    }

    const showroomId = booking.showroom?._id || booking.showroom;
    if (execPts && showroomId && mongoose.Types.ObjectId.isValid(String(showroomId))) {
        const sr = await Showroom.findById(showroomId).select('addedBy').lean();
        if (sr?.addedBy && mongoose.Types.ObjectId.isValid(String(sr.addedBy))) {
            const claimed = await Booking.findOneAndUpdate({ _id: booking._id, executivePointsAwarded: { $ne: true } }, { $set: { executivePointsAwarded: true } })
                .setOptions({ _includeHidden: true });
            if (claimed) {
                await require('../Model/executive').updateOne({ _id: sr.addedBy }, { $inc: { rewardPoints: execPts } });
                await require('../services/rewardLedger').recordPoints({ userModel: 'Executive', user: sr.addedBy, points: execPts, kind: 'booking', booking: booking._id, fileNumber: booking.fileNumber, note: 'Booking from your showroom verified' });
            }
        }
    }
}
exports.awardDriverAndExecutivePoints = awardDriverAndExecutivePoints;

exports.verifyBooking = async (req, res) => {
    try {
        const { id } = req.params;
        const { password } = req.body; // Get password from request body
        const verifiedBy = req.user.id || req.user._id;// Get the user ID from the authenticated request

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/verifyBooking',
            handler: 'verifyBooking',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to verify  the booking has started....');

        // Fetch the booking details
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }

        if (booking.verified) {
            return res.status(400).json({ message: 'This booking is already verified.' });
        }

        // Check driverSalary condition and validate password if needed
        if (booking.driverSalary > 1000) {
            if (!password) {
                return res.status(400).json({ 
                    message: 'Password required for verification. Driver salary exceeds 1000.' 
                });
            }
            
            // Set SALARY_VERIFY_PASSWORD on the server to change it (default kept for compatibility)
            if (password !== (process.env.SALARY_VERIFY_PASSWORD || 'SALARY@RSA')) {
                return res.status(401).json({ 
                    message: 'Invalid password. Please provide correct password to verify booking with driver salary > 1000.' 
                });
            }
        }

        // Check image counts and update pending flags
        const pickupImageCount = booking.pickupImages ? booking.pickupImages.length : 0;
        const dropoffImageCount = booking.dropoffImages ? booking.dropoffImages.length : 0;
        
        // Update pending flags based on image counts
        booking.pickupImagePending = pickupImageCount < 3;
        booking.dropoffImagePending = dropoffImageCount < 3;
        
        // Save the updated pending flags
        await booking.save();
        
        if (booking.cashPending) {
            return res.status(400).json({ message: 'Cannot verify. Cash is pending.' });
        }
        if (booking.pickupImagePending) {
            return res.status(400).json({ message: 'Pickup images are pending. Minimum 3 images required.' });
        }
        if (booking.dropoffImagePending) {
            return res.status(400).json({ message: 'Dropoff images are pending. Minimum 3 images required.' });
        }
        if (booking.inventoryImagePending && !booking.inventoryImage) {
            return res.status(400).json({ message: 'Inventory Image is pending.' });
        }

        // Adjust cash in hand and salary similar to updatePickupByAdmin
        if (booking.workType === "RSAWork") {
            const selectedCompany = booking.company;
            if (!selectedCompany) {
                console.error('The company is not selected');
            } else {
                const company = await Company.findById(selectedCompany);
                if (company) {
                    company.cashInHand = company.cashInHand || 0;
                    company.cashInHand += booking.totalAmount;
                    await company.save();
                } else {
                    console.error('Company not found');
                }
            }
        } else if (booking.workType === 'PaymentWork') {
            if (booking.provider) {
                const selectedProvider = await Provider.findById(booking.provider);
                if (!selectedProvider) {
                    console.error('The selected provider is not available');
                } else {
                    console.log('Total Amount:', booking.totalAmount, 'Driver Salary:', booking.driverSalary);

                    selectedProvider.cashInHand = selectedProvider.cashInHand || 0;
                    selectedProvider.driverSalary = selectedProvider.driverSalary || 0;

                    if (!isNaN(booking.totalAmount) && !isNaN(booking.driverSalary)) {
                        selectedProvider.cashInHand += booking.totalAmount;
                        selectedProvider.driverSalary += booking.driverSalary;
                        await selectedProvider.save();
                    } else {
                        console.error('Invalid cashInHand or driverSalary before saving:', selectedProvider.cashInHand, selectedProvider.driverSalary);
                    }
                }
            } else if (booking.driver) {
                const selectedDriver = await Driver.findById(booking.driver);
                if (!selectedDriver) {
                    console.error('The selected driver is not available');
                } else {
                    console.log('Total Amount:', booking.totalAmount, 'Driver Salary:', booking.driverSalary);

                    selectedDriver.cashInHand = selectedDriver.cashInHand || 0;
                    selectedDriver.driverSalary = selectedDriver.driverSalary || 0;

                    if (!isNaN(booking.totalAmount) && !isNaN(booking.driverSalary)) {
                        selectedDriver.cashInHand += booking.totalAmount;
                        // selectedDriver.driverSalary += booking.driverSalary; // Uncomment if needed
                        await selectedDriver.save();
                    } else {
                        console.error('Invalid cashInHand or driverSalary before saving:', selectedDriver.cashInHand, selectedDriver.driverSalary);
                    }
                }
            }
        }

        const updateData = {
            verified: true,
            verifiedBy: new mongoose.Types.ObjectId(verifiedBy), // Add the user who verified the booking
            verifiedAt: new Date(), // Add timestamp of verification
            pickupImagePending: booking.pickupImagePending,
            dropoffImagePending: booking.dropoffImagePending
        };
        
        if (booking.provider) {
            updateData.feedbackCheck = true;
        }
        
        const updatedBooking = await Booking.findByIdAndUpdate(
            id,
            updateData,
            { new: true }
        ).populate({
            path: 'verifiedBy',
            select: 'name email', // Only populate these fields
            model: 'Staff' // Explicitly specify the model
        });
        
        if (!updatedBooking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }

        // Showroom booking points (set on the Rewards page) are earned when the case is verified
        try {
            await awardShowroomBookingPoints(updatedBooking);
            await awardDriverAndExecutivePoints(updatedBooking);
        } catch (e) {
            routeLogger.warn({ bookingId: id, error: e.message }, 'Showroom booking points not awarded');
        }

        // Call the vehicle service status check function after successful verification
        if (booking.driver && booking.totalDriverDistence) {
            const vehicleStatusResult = await checkVehicleServiceStatus(updatedBooking);
            if (!vehicleStatusResult.success) {
                routeLogger.warn({
                    bookingId: id,
                    error: vehicleStatusResult.message
                }, 'Vehicle service status update failed');
            } else {
                routeLogger.info({
                    bookingId: id,
                    vehicleId: vehicleStatusResult.vehicleId,
                    newOdometerValue: vehicleStatusResult.newOdometerValue
                }, 'Vehicle service status updated successfully');
            }
        }
        
        routeLogger.info({
            fileNumber: updatedBooking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Booking verified successfully....');

        res.status(200).json({
            message: 'Booking verified successfully.',
            booking: updatedBooking,
        });

    } catch (error) {
        console.error('Error verifying booking:', error);
        res.status(500).json({ message: 'Internal server error.', error: error.message });
    }
};
// controllers/booking.controller.js
exports.getUnverifiedBookingsByUsers = async (req, res) => {
    try {
        const { driverIds, providerIds, startDate, endDate, userType = 'driver' } = req.query;
        
        let query = {
            status: 'Order Completed',
            verified: { $ne: true } // Not verified (either false or undefined)
        };

        // Determine which user type to query
        if (userType === 'driver') {
            query.driver = { $exists: true, $ne: null };
            
            // If driverIds provided, filter by specific drivers
            if (driverIds) {
                const driverIdArray = driverIds.split(',').map(id => new mongoose.Types.ObjectId(id));
                query.driver = { $in: driverIdArray };
            }
        } else if (userType === 'provider') {
            query.provider = { $exists: true, $ne: null };
            
            // If providerIds provided, filter by specific providers
            if (providerIds) {
                const providerIdArray = providerIds.split(',').map(id => new mongoose.Types.ObjectId(id));
                query.provider = { $in: providerIdArray };
            }
        }

        // Date range filter
        if (startDate && endDate) {
            const start = new Date(`${startDate}T00:00:00.000Z`);
            const end = new Date(`${endDate}T23:59:59.999Z`);
            query.createdAt = { $gte: start, $lte: end };
        }

        // Fetch unverified bookings
        const unverifiedBookings = await Booking.find(query)
            .populate('driver', 'name _id')
            .populate('provider', 'name companyName _id')
            .select('fileNumber driver provider createdAt verified driverSalary driverTotalSalary')
            .sort({ createdAt: -1 })
            .lean();

        console.log(`Found ${unverifiedBookings.length} unverified bookings for ${userType}s`);

        // Group by user (driver or provider)
         const groupedByUser = unverifiedBookings.reduce((acc, booking) => {
            let userId, user, salaryField;
            
            if (userType === 'driver' && booking.driver) {
                userId = booking.driver._id.toString();
                user = {
                    _id: booking.driver._id,
                    name: booking.driver.name
                };
                // For drivers, use driverSalary or driverTotalSalary
                salaryField = booking.driverSalary || booking.driverTotalSalary || 0;
            } else if (userType === 'provider' && booking.provider) {
                userId = booking.provider._id.toString();
                user = {
                    _id: booking.provider._id,
                    name: booking.provider.name,
                    companyName: booking.provider.companyName
                };
                // For providers, use driverSalary or driverTotalSalary (or add provider-specific fields)
                salaryField = booking.driverSalary || booking.driverTotalSalary || 0;
            } else {
                return acc; // Skip if no user found
            }
            
            if (!acc[userId]) {
                acc[userId] = {
                    user: user,
                    bookings: [],
                    totalSalary: 0, // Make sure this is initialized to 0
                    unverifiedCount: 0,
                    userType: userType
                };
            }
            
            // Add booking details
            acc[userId].bookings.push({
                fileNumber: booking.fileNumber,
                createdAt: booking.createdAt,
                verified: booking.verified,
                salary: salaryField,
                userType: userType
            });
            
            // Calculate total salary - ensure salaryField is a number
            acc[userId].totalSalary += Number(salaryField) || 0;
            acc[userId].unverifiedCount += 1;
            
            return acc;
        }, {});

        // Debug: Log the grouped data structure
        console.log(`Grouped data for ${userType}s:`, Object.keys(groupedByUser));
        if (Object.keys(groupedByUser).length > 0) {
            const firstUserId = Object.keys(groupedByUser)[0];
            console.log(`Sample grouped data for ${firstUserId}:`, groupedByUser[firstUserId]);
            console.log(`Total salary for ${firstUserId}:`, groupedByUser[firstUserId].totalSalary);
        }

        res.status(200).json({
            success: true,
            data: groupedByUser,
            userType: userType,
            totalUnverifiedBookings: unverifiedBookings.length,
            totalUsers: Object.keys(groupedByUser).length
        });

    } catch (error) {
        console.error('Error fetching unverified bookings:', error);
        res.status(500).json({ 
            success: false, 
            message: 'Error fetching unverified bookings',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

// For backward compatibility
exports.getUnverifiedBookingsByDrivers = async (req, res) => {
    req.query.userType = 'driver';
    return exports.getUnverifiedBookingsByUsers(req, res);
};

// New endpoint for providers
exports.getUnverifiedBookingsByProviders = async (req, res) => {
    req.query.userType = 'provider';
    return exports.getUnverifiedBookingsByUsers(req, res);
};
// posting feedback 
exports.postFeedback = async (req, res) => {
    try {

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/create-feedback',
            handler: 'postFeedback',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to change the pickup image for the booking has started....');

        const { id } = req.params;
        const { feedback } = req.body;

        // Validate booking ID
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: "Invalid booking ID" });
        }

        // Validate feedback input
        if (!Array.isArray(feedback) || feedback.length === 0) {
            return res.status(400).json({ message: "Feedback array is required" });
        }

        // Calculate total points from feedback
        let totalPoints = feedback.reduce((sum, item) => {
            const yesPoint = Number(item.yesPoint) || 0;
            const noPoint = Number(item.noPoint) || 0;
            return sum + (item.response === "yes" ? yesPoint : noPoint);
        }, 0);

        // Find the booking
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: "Booking not found" });
        }

        // Update feedback and totalPoints in Booking
        const updatedBooking = await Booking.findByIdAndUpdate(
            id,
            {
                $set: {
                    feedback: feedback,
                    totalPoints: totalPoints,
                    feedbackCheck: true
                }
            },
            { new: true }
        );

        // Feedback can be edited: give the driver only the change in points, and add salary only the first time
        const firstFeedback = !booking.feedbackCheck;
        const pointsDelta = totalPoints - (firstFeedback ? 0 : (Number(booking.totalPoints) || 0));

        // If the booking contains a valid driver, update the driver's rewardPoints
        if (pointsDelta !== 0 && booking.driver && mongoose.Types.ObjectId.isValid(booking.driver)) {
            const driverExists = await Driver.findById(booking.driver);
            if (driverExists) {
                await Driver.findByIdAndUpdate(
                    booking.driver,
                    { $inc: { rewardPoints: pointsDelta } },
                    { new: true }
                );
                await require('../services/rewardLedger').recordPoints({
                    userModel: 'Driver', user: booking.driver, points: pointsDelta, kind: 'feedback',
                    booking: booking._id, fileNumber: booking.fileNumber,
                    note: firstFeedback ? 'Customer feedback points' : 'Customer feedback changed',
                });
            }
        }

        // **Additional Condition: Update Driver Salary if workType is "paymentWork"**
        if (firstFeedback && booking.driver) {
            const selectedDriver = await Driver.findById(booking.driver);

            if (selectedDriver) {
                console.log('Total Amount:', booking.totalAmount, 'Driver Salary:', booking.driverSalary);

                selectedDriver.driverSalary = Number(selectedDriver.driverSalary) || 0;
                const bookingDriverSalary = Number(booking.driverSalary);

                if (!isNaN(booking.totalAmount) && !isNaN(bookingDriverSalary)) {
                    selectedDriver.driverSalary += bookingDriverSalary;
                    await selectedDriver.save();
                } else {
                    return res.status(400).json({ message: "Invalid totalAmount or driverSalary" });
                }
            }
        }

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Feedback created success....');

        res.status(200).json({
            message: "Feedback and driver salary updated successfully",
            booking: updatedBooking
        });

    } catch (error) {
        console.error("Error in postFeedback:", error);
        res.status(500).json({ message: "Server error", error: error.message });
    }
};

// accountant verifying 
exports.accountVerifying = async (req, res) => {
    const { id } = req.params

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/verify-accountant',
        handler: 'accountVerifying',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to verify the accountant for the booking has started....');

    try {
        const updatedBooking = await Booking.findByIdAndUpdate(
            id,
            {
                accountantVerified: true
            },
            { new: true }
        );
        if (!updatedBooking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }

        routeLogger.info({
            fileNumber: updatedBooking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Accountant verified successfully.....');

        res.status(200).json({
            message: '',
            booking: updatedBooking,
        });
    } catch (error) {
        console.log(error)
        res.status(500).json({ message: 'Internal server error.', error: error.message });
    }
}

exports.getApprovedBookings = async (req, res) => {
    try {
        let { search, startDate, endDate, page = 1, limit = 10, showAll = false } = req.query;

        // Convert page and limit to integers
        page = parseInt(page, 10);
        limit = parseInt(limit, 10);
        
        // **FIX 1: Set reasonable limits for showAll**
        if (showAll === 'true') {
            limit = 1000; // Reduced from 1000000 to prevent memory issues
        }
        
        // Base query for approved bookings
        const query = {
            status: "Order Completed",
            accountantVerified: true,
        };

        // Handle search
        if (search) {
            // Overridinf the custom plugin
            query._includeHidden = true;

            search = search.trim();
            const dateRegex = /^\d{2}\/\d{2}\/\d{4}$/;
            if (dateRegex.test(search)) {
                const [day, month, year] = search.split('/');
                const startOfDay = new Date(`${year}-${month}-${day}T00:00:00Z`);
                const endOfDay = new Date(`${year}-${month}-${day}T23:59:59Z`);

                query.createdAt = {
                    $gte: startOfDay,
                    $lte: endOfDay,
                };
            } else {
                const searchRegex = plainRegex(search);
                const matchingDrivers = await Driver.find({ phone: searchRegex }).select('_id');
                const matchingProviders = await Provider.find({ phone: searchRegex }).select('_id');
 // Search in company names
                const matchingCompanies = await Company.find({ 
                    $or: [
                        { name: searchRegex },
                        { phone: searchRegex }
                    ]
                }).select('_id');
                query.$or = [
                    ...bookingFieldConditions(search),
                    { bookedByModel: searchRegex },
                    { driver: { $in: matchingDrivers.map(d => d._id) } },
                    { provider: { $in: matchingProviders.map(p => p._id) } },
                    { company: { $in: matchingCompanies.map(c => c._id) } },
                ];
            }
        }

        // Handle date range filter
        if ((startDate || endDate) && !(search && isIdentifierSearch(search))) {
            query.createdAt = query.createdAt || {};
            if (startDate) {
                query.createdAt.$gte = new Date(startDate);
            }
            if (endDate) {
                query.createdAt.$lte = new Date(endDate);
            }
        }

        // Pagination and sorting by createdAt in descending order
        const total = await Booking.countDocuments(query);
       const bookings = await Booking.find(query)
            .populate('baselocation')
            .populate('showroom')
            .populate({
                path: 'serviceType',
                select: 'serviceName additionalAmount expensePerKm firstKilometer firstKilometerAmount',
                match: { _id: { $exists: true } } // Only populate if serviceType exists
            })
            .populate('company')
            .populate('driver')
            .populate('provider')
            .skip(showAll === 'true' ? 0 : (page - 1) * limit)
            .limit(limit) // Use the limited value
            .sort({ createdAt: -1 })
            .lean(); // **FIX 3: Use lean() for better performance**

        // **FIX 4: Transform data to ensure serviceType structure**
        const transformedBookings = bookings.map(booking => {
            if (!booking.serviceType) {
                booking.serviceType = {
                    serviceName: 'N/A',
                    additionalAmount: 0,
                    expensePerKm: 0,
                    firstKilometer: 0,
                    firstKilometerAmount: 0,
                    _id: null
                };
            }
            return booking;
        });

        res.status(200).json({
            total,
            page,
            limit: showAll === 'true' ? total : limit,
            totalPages: showAll === 'true' ? 1 : Math.ceil(total / limit),
            bookings: transformedBookings, // Use transformed data
            showAll: showAll === 'true'
        });
    } catch (error) {
        console.error('Error fetching approved bookings:', error);
        res.status(500).json({ 
            message: 'Server error while fetching approved bookings',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};
// -------------------
exports.getAllBookingsBasedOnStatus = async (req, res) => {
    try {
        let { status = '', search, page = 1, limit = 10, showAll = false } = req.query;

        // Convert page and limit to integers
        page = parseInt(page, 10);
        limit = parseInt(limit, 10);
        
        // SAFETY CHECK: Prevent excessive limits
        if (showAll === 'true' || limit > 1000) {
            limit = 1000; // Maximum safe limit
        }

        let query = {};
        let statusConditions = {};

        // Handle status conditions first
        if (status === "Order Completed") {
            statusConditions = {
                status: "Order Completed",
                $or: [
                    { cashPending: false },
                    { cashPending: { $exists: false } }
                ]
            };
        } else if (status === "OngoingBookings") {
            statusConditions = {
                status: {
                    $in: [
                        "Booking Added",
                        "called to customer",
                        "Order Received",
                        "On the way to pickup location",
                        "Vehicle Picked",
                        "Vehicle Confirmed",
                        "To DropOff Location",
                        "On the way to dropoff location",
                        "Vehicle Dropped",
                        "Booking Added",
                        "Rejected"
                    ]
                },
                $or: [
                    { cashPending: false },
                    { cashPending: { $exists: false } }
                ]
            };
        } else if (status === "CashPendingBookings") {
            statusConditions = { cashPending: true };
        }

        // Handle search conditions
        if (search) {
            query._includeHidden = true;
            search = search.trim();
            const searchRegex = plainRegex(search);
            const matchingDrivers = await Driver.find({ name: searchRegex }).select('_id');

            const searchConditions = {
                $or: [
                    ...bookingFieldConditions(search),
                    { bookedByModel: searchRegex },
                    { driver: { $in: matchingDrivers.map(d => d._id) } },
                                        { whatsappId: searchRegex },

                ]
            };

            // Combine search and status conditions with AND logic
            if (Object.keys(statusConditions).length > 0) {
                query.$and = [
                    statusConditions,
                    searchConditions
                ];
            } else {
                query = searchConditions;
            }
        } else {
            query = statusConditions;
        }

        const total = await Booking.countDocuments(query);

        // PROJECTION: Only select necessary fields to reduce memory usage
      const bookings = await Booking.find(query)
    .select('fileNumber whatsappId  mob1 mob2 customerVehicleNumber customerName bookedByModel status totalAmount receivedAmount partialAmount receivedAmountDriver receivedAmountStaff receivedAmountShowroom cashPending partialPayment partialPaymentRemark verified feedbackCheck createdAt driver baselocation showroom serviceType company location dropoffLocation dropoffTime pickupTime')
    .populate('baselocation', 'name')
    .populate('showroom', 'name')
    .populate('serviceType', 'name')
    .populate('company', 'name')
    .populate('driver', 'name phone')
    .skip((page - 1) * limit)
    .limit(limit)
    .sort({ createdAt: -1 })
            .lean(); // Use lean() for better performance

        res.status(200).json({
            bookings,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
            showAll: false // Always false for safety
        });
    } catch (error) {
        console.error('Error fetching bookings:', error.message);
        res.status(500).json({ message: 'Server error while fetching bookings' });
    }
};

// Controller to settle booking amount 
exports.settleAmount = async (req, res) => {
    try {
        const routeLogger = LoggerFactory.createChildLogger({
            route: '/settle-amount',
            handler: 'settleAmount',
        });
        
        const { id } = req.params;
        const { 
            partialAmount, 
            receivedUser, 
            role, 
            receivedAmount, 
            receivedUserId, 
            upiPayment, 
            qrImage,
            status,
            paymentSettlement
        } = req.body;
    
        const currentUserId = req.user?.id || req.user?._id || 'unknown';
        // VALIDATION: Check if amount is not zero
        const amount = Number(partialAmount || receivedAmount || 0);
        if (amount === 0) {
            return res.status(400).json({ 
                message: 'Amount cannot be zero. Please provide a valid amount.' 
            });
        }
        
        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        // =================== UPI PAYMENT HANDLING ===================
       if (upiPayment === true) {
    // Validate QR image for UPI payments
    if (!qrImage) {
        return res.status(400).json({ 
            message: 'QR image is required for UPI payments' 
        });
    }
    
    booking.upiPayment = true;
    booking.qrImage = qrImage;
    
    const amountToAdd = Number(receivedAmount || partialAmount || 0);
    booking.partialAmount = (booking.partialAmount || 0) + amountToAdd;
    
    // Set receivedAmount to the updated partialAmount
    booking.receivedAmount = booking.partialAmount;
    
    // CORRECT: Check based on CUMULATIVE total, not just current payment
    if (booking.partialAmount < booking.totalAmount) {
        booking.partialPayment = true;
        booking.cashPending = true;
        console.log('Partial UPI payment - Amount pending:', booking.totalAmount - booking.partialAmount);
    } else {
        booking.partialPayment = false;
        booking.cashPending = false;
        console.log('Full UPI payment - Total settled');
    }
    
    // Update status
    if (status) {
        booking.status = status;
    }
    
    // Update payment settlement flag
    if (paymentSettlement !== undefined) {
        booking.paymentSettlement = paymentSettlement;
    }
    
    const receivedHistory = {
        role: 'Admin',
        receivedUser: currentUserId,
        amount: amountToAdd,
    };
    
    booking.receivedHistory.push(receivedHistory);
    
    await booking.save();

   routeLogger.info({
                fileNumber: booking.fileNumber || 'unknown',
                paymentMethod: 'UPI',
                amount: amountToAdd,
                statusUpdated: status || 'No status update'
            }, 'UPI payment settled successfully');

    return res.status(200).json({
        message: booking.partialAmount < booking.totalAmount ? 
            "Partial UPI payment received" : 
            "Full UPI payment received. Payment complete!",
        booking
    });
}
        // =================== END UPI PAYMENT HANDLING ===================

        // =================== CASH PAYMENT HANDLING ===================
        if (booking.workType === 'RSAWork') {
            return res.status(400).json({
                message: 'For RSAWork bookings, please use the settleAmountCompany endpoint'
            });
        }

        // For cash payments, DO NOT store receivedAmount
        const amountToAdd = Number(partialAmount || 0);
        
        // Creating the receivedHistory object
        const receivedHistory = {
            role: receivedUser || 'Admin',
            receivedUser: currentUserId,
            amount: amountToAdd
        };

        booking.receivedHistory.push(receivedHistory);
        
        if (receivedUser) {
            // Check if current receivedUser is different from new receivedUser AND roles are different
            if (booking.receivedUser && booking.receivedUser !== receivedUser) {
                booking.multipleReceivedUser = true;
                booking.previousReceivedUser = booking.receivedUser;
                booking.previousReceivedUserId = booking.receivedUserId;
            }
            
            // Use receivedUserId if provided (for Drivers), otherwise use current user ID
            const targetUserId = receivedUser === 'Driver' ? receivedUserId : currentUserId;
            
            booking.receivedUserId = targetUserId;
            booking.receivedUser = receivedUser;
            
            if (receivedUser === 'Driver') {
                booking.receivedAmountDriver = (booking.receivedAmountDriver || 0) + amountToAdd;
            } else if (receivedUser === 'Staff') {
                booking.receivedAmountStaff = (booking.receivedAmountStaff || 0) + amountToAdd;
            }

            const ReceivedUserModel = mongoose.model(receivedUser || "Driver");

            // Update the target user's cash in hand
            await ReceivedUserModel.findByIdAndUpdate(targetUserId, {
                $inc: {
                    cashInHand: amountToAdd
                }
            });
        }
        
        // Update partialAmount for cash payments
        if (booking.company) {
            const currentAmount = Number(booking.receivedAmountByCompany) || 0;
            booking.receivedAmountByCompany = currentAmount + amountToAdd;
            
            if (booking.totalAmount <= booking.receivedAmountByCompany) {
                booking.cashPending = false;
            }
        } else {
            console.log('Processing non-company booking');
            booking.partialAmount = (booking.partialAmount || 0) + amountToAdd;
            console.log('Updated partialAmount:', booking.partialAmount);
            
            if (booking.partialAmount < booking.totalAmount) {
                booking.partialPayment = true;
                booking.cashPending = true;
            } else if (booking.partialAmount >= booking.totalAmount) {
                booking.partialPayment = false;
                booking.cashPending = false;
            }
        }

        // Condition for handling overpayment
        if (!booking.company && booking.totalAmount <= booking.partialAmount) {
            booking.partialPayment = false;
            booking.cashPending = false;
        }
        
        // Update status and payment settlement flag for cash payments
        if (status) {
            booking.status = status;
        }
        
        if (paymentSettlement !== undefined) {
            booking.paymentSettlement = paymentSettlement;
        }
        
        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown',
            statusUpdated: status || 'No status update',
            paymentSettled: paymentSettlement || false,
            paymentType: 'Cash',
            amount: amountToAdd
        }, 'Cash payment settled successfully');

        return res.status(200).json({
            message: "Cash payment settled successfully",
            booking
        });

    } catch (error) {
        console.error('Error settling booking amount:', error.message);
        console.error('Error details:', error);
        res.status(500).json({ 
            message: 'Server error while settling booking amount.',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};
exports.settleAmountCompany = async (req, res) => {
    try {
        const { id } = req.params;
        const { receivedAmountByCompany } = req.body;

        // Validate input
        if (typeof receivedAmountByCompany !== 'number' || receivedAmountByCompany < 0) {
            return res.status(400).json({
                message: 'Invalid amount provided. Must be a positive number.'
            });
        }

        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({
                message: 'Booking not found'
            });
        }

        // Update only the necessary fields
        booking.receivedAmountByCompany = Number(receivedAmountByCompany);

        // Check if payment is complete
        if (booking.totalAmount <= booking.receivedAmountByCompany) {
            booking.cashPending = false;
        }

        await booking.save();

        return res.status(200).json({
            message: "Company amount updated successfully",
            booking
        });

    } catch (error) {
        console.error('Error updating company amount:', error.message);
        res.status(500).json({
            message: 'Server error while updating company amount',
            error: error.message
        });
    }
};
// Controller for settling staff amounts
exports.settleStaffAmount = async (req, res) => {
    try {
        const routeLogger = LoggerFactory.createChildLogger({
            route: '/settle-staff-amount',
            handler: 'settleStaffAmount',
        });
        routeLogger.info({
            doneBy: req.user || 'admin' // Admin is always handling staff settlements
        }, 'Staff settlement process started');

        const { id } = req.params;
        const { givenAmountByStaff } = req.body;

        // Validate input
        if (isNaN(givenAmountByStaff)) {
            return res.status(400).json({
                message: 'Invalid amount provided'
            });
        }

        const booking = await Booking.findById(id);
        if (!booking) {
            return res.status(404).json({
                message: 'Booking not found'
            });
        }

        // Validate staff-specific conditions
        if (booking.receivedUser !== 'Staff' && booking.previousReceivedUser !== 'Staff') {
            return res.status(400).json({
                message: 'This booking is not assigned to staff'
            });
        }

        // Update staff-specific fields
        booking.givenAmountByStaff = Number(givenAmountByStaff);

        // Check if fully settled
        if (booking.givenAmountByStaff >= booking.receivedAmountStaff) {
            booking.givenAmountByStaff = booking.receivedAmountStaff; // Prevent overpayment
            booking.cashPending = false;
            booking.partialPayment = false;
        } else {
            booking.cashPending = true;
            booking.partialPayment = true;
        }

        // No receivedHistory needed as per requirements
        // Admin is always the receiver in this case

        await booking.save();

        routeLogger.info({
            bookingId: booking._id,
            fileNumber: booking.fileNumber,
            amountSettled: booking.givenAmountByStaff
        }, 'Staff amount settled successfully');

        return res.status(200).json({
            message: "Staff amount settled successfully",
            booking: {
                _id: booking._id,
                fileNumber: booking.fileNumber,
                receivedAmountStaff: booking.receivedAmountStaff,
                givenAmountByStaff: booking.givenAmountByStaff,
                balance: booking.receivedAmountStaff - booking.givenAmountByStaff,
                cashPending: booking.cashPending
            }
        });

    } catch (error) {
        console.error('Error settling staff amount:', error.message);
        res.status(500).json({
            message: 'Server error while settling staff amount',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};
//Controller to settle booking amount 
exports.settleAmountDriver = async (req, res) => {
    try {
        const routeLogger = LoggerFactory.createChildLogger({
            route: '/settle-amount',
            handler: 'settleAmount',
        });
        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to settle amount the booking has started....');

        const { id } = req.params;
        const { partialAmount, receivedUser } = req.body;

        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({
                message: 'Booking not found'
            });
        }

        if (partialAmount === booking.totalAmount) {
            booking.cashPending = false;
        } else {
            booking.cashPending = true;
            booking.partialPayment = true
            booking.partialAmount = partialAmount;
        }
        if (!booking.company && booking.totalAmount <= booking.partialAmount) {
            booking.partialAmount = booking.receivedAmount;
            booking.partialPayment = false;
            booking.cashPending = false;
        }
        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Settle amount updated successfully....');

        return res.status(200).json({
            message: "Settle amount updated",
            booking
        });

    } catch (error) {
        console.error('Error settling booking amount:', error.message);
        res.status(500).json({ message: 'Server error while settling booking amount.' });
    }
};

//Controller for update booking as approved 
exports.updateBookingApproved = async (req, res) => {
    try {

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/updateBookingApproved',
            handler: 'updateBookingApproved',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to approve the booking has started....');

        const { id } = req.params

        const { approve } = req.body; // Get the approve status from request body

        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({ message: 'Booking not found.' });
        }

        // Update the approve field
        booking.approve = approve !== undefined ? approve : true; // Default to true if not specified

        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Booking approved successfully....');

        return res.status(200).json({
            message: "Booking updated successfully, approved"
        })
    } catch (error) {
        console.log(error.message)
        return res.status(500).json({
            message: error.message
        })
    }
}
//---------------------
//Controller for distribute received amount
exports.distributeReceivedAmount = async (req, res) => {
    const { receivedAmount, driverId, bookingIds, workType = 'RSAWork' } = req.body;
    const userId = req.user.id || req.user._id; // Get the staff user ID from the request
    const userRole = req.user.role; // Get the user's role from the request

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/distributeReceivedAmount',
        handler: 'distributeReceivedAmount',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to distributeReceivedAmount for the booking has started....');

    try {
        let remainingAmount = receivedAmount;
        const selectedBookingIds = [];
        const updatedBookings = [];


        let receivedField = workType === 'PaymentWork' ? '$receivedAmountByCompany' : '$receivedAmount';

        // Fetch bookings from DB where receivedUser is NOT "Staff" and balance > 0
        const bookings = await Booking.find({
            _id: { $in: bookingIds },
            workType: { $ne: workType },
            $expr: { $gt: ["$totalAmount", { $ifNull: [receivedField, 0] }] }
        }).sort({ createdAt: -1 });

        // Update bookings by distributing receivedAmount
        for (const booking of bookings) {
            if (remainingAmount <= 0) break; // Stop if amount is fully distributed

            const bookingBalance = booking.totalAmount - (booking.receivedAmount || 0);
            if (bookingBalance > 0) {
                const appliedAmount = Math.min(remainingAmount, bookingBalance);

                // Handle Staff payments or non-Staff users updating Staff payments
                if (booking.receivedUser === 'Staff' || (userRole !== 'Staff' && booking.partialReceivedAmountStaff === true)) {
                    // Update both receivedAmountStaff and givenAmountByStaff
                    booking.receivedAmountStaff = (booking.receivedAmountStaff || 0) + appliedAmount;

                    // For non-Staff users, also update givenAmountByStaff
                    if (userRole !== 'Staff') {
                        booking.givenAmountByStaff = (booking.givenAmountByStaff || 0) + appliedAmount;
                    }

                    // Check if payment is now complete
                    if (booking.receivedAmountStaff >= booking.totalAmount) {
                        booking.partialReceivedAmountStaff = false;
                        booking.receivedAmount = booking.totalAmount; // Mark as fully received
                    } else {
                        booking.partialReceivedAmountStaff = true;
                    }
                } else {
                    // For regular non-Staff payments
                    booking.receivedAmount = (booking.receivedAmount || 0) + appliedAmount;
                }

                // Set the receivedUser and receivedUserId fields if not already set
                if (!booking.receivedUser || booking.receivedUser !== 'Staff') {
                    booking.receivedUser = userRole === 'Staff' ? 'Staff' : 'Admin'; // Or appropriate role
                    booking.receivedUserId = new mongoose.Types.ObjectId(userId);
                }

                remainingAmount -= appliedAmount;
                selectedBookingIds.push(booking._id);
                updatedBookings.push(await booking.save());
            }
        }

        //Deduct remaining amount from driver's advance
        const deductRemainingFromAdvance = async (remainingAmount, driverId) => {
            try {
                const driver = await Driver.findById(driverId);
                if (!driver) {
                    throw new Error("Driver not found");
                }
                if (driver.advance && driver.advance > 0) {
                    driver.advance -= remainingAmount;
                }
                await driver.save();
            } catch (error) {
                console.error("Error deducting from driver advance:", error);
                throw new Error("Failed to deduct advance amount");
            }
        };

        // Deduct remaining amount from the driver's advance if not fully used
        if (remainingAmount > 0) {
            await deductRemainingFromAdvance(remainingAmount, driverId);
        }

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'Amount distributed successfully....');

        return res.status(200).json(
            { message: "Amount distributed successfully" }
        )
    } catch (error) {
        console.log(error.message)
        return res.status(500).json({
            message: error.message
        })
    }
}

//Controller for udpate driver balance salary
exports.updateBalanceSalary = async (req, res) => {
    const { bookingIds, totalAmount, DriverType = "Driver", transactionId } = req.body

    const routeLogger = LoggerFactory.createChildLogger({
        route: '/updateBalanceSalary',
        handler: 'updateBalanceSalary',
    });

    routeLogger.info({
        doneBy: req.user || 'unknown'
    }, 'The process to update booking balance driver salary has started....');

    try {
        let amount = Number(totalAmount) || 0;

        const bookings = await Booking.find({
            _id: { $in: bookingIds }
        })

        for (const booking of bookings) {
            let balanceSalary = (Number(booking.driverSalary) || 0) - (Number(booking.transferedSalary) || 0);

            const transferAmount = Math.min(balanceSalary, amount);

            booking.transferedSalary = (Number(booking.transferedSalary) || 0) + transferAmount
            amount -= transferAmount;

            await booking.save();

            if (amount <= 0) break;
        }

        const newSalaryTransaction = new SalaryTransaction({
            driver: bookings[0].driver || bookings[0].provider,
            userModel: DriverType,
            transactionId,
            amount: totalAmount
        })
        await newSalaryTransaction.save();

        routeLogger.info({
            bookingIds: bookingIds || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Driver balance salary updated successfully....');

        return res.status(200).json({
            message: "Driver balance salary updated successfully",
            remainingAmount: amount
        });

    } catch (error) {
        console.log(error.message)
        return res.status(500).json({
            message: error.message
        })
    }
}

// Controller for get booking for showroom dashboard 
exports.getBookingsForShowroom = async (req, res) => {
    try {
        const {
            showroom,
            status,
            serviceType,
            serviceCategory,
            startDate,
            endDate,
            search,
            page = 1,
            limit = 10,
            staffId
        } = req.query;

        // Validate required showroom
        if (!showroom || !mongoose.Types.ObjectId.isValid(showroom)) {
            return res.status(400).json({
                success: false,
                message: 'Valid showroom is required'
            });
        }

        // Build base query
        const query = {
            showroom: new mongoose.Types.ObjectId(showroom)
        };

        // Add status filter if provided
        if (status) {
            if (Array.isArray(status)) {
                query.status = { $in: status };
            } else {
                query.status = status;
            }
        }

        // Add service category filter
        if (serviceCategory) {
            query.serviceCategory = serviceCategory;
        }

        // Search functionality
        if (search) {
            const searchRegex = require('../utils/bookingSearch').plainRegex(search); // literal match: symbols like ( + * no longer break the search
            query.$or = [
                { fileNumber: searchRegex },
                { customerName: searchRegex },
                { customerVehicleNumber: searchRegex },
                { mob1: searchRegex }
            ];
        }

        // Staff-specific filter (if staffId is provided)
        if (staffId && mongoose.Types.ObjectId.isValid(staffId)) {
            const staff = await ShowroomStaff.findById(staffId);
            if (!staff) {
                return res.status(404).json({
                    success: false,
                    message: 'Staff member not found'
                });
            }
        }

        // Convert page and limit to numbers
        const pageNum = parseInt(page, 10);
        const limitNum = parseInt(limit, 10);

        // Population configuration
        const populationOptions = [
            { path: 'showroom', select: 'name location phone' },
        ];

        // Execute query with pagination
        const [total, bookings] = await Promise.all([
            Booking.countDocuments(query),
            Booking.find(query)
                .populate(populationOptions)
                .sort({ createdAt: -1 })
                .skip((pageNum - 1) * limitNum)
                .limit(limitNum)
                .lean()
        ]);

        // Format response
        const response = {
            success: true,
            data: {
                bookings,
                pagination: {
                    total,
                    page: pageNum,
                    limit: limitNum,
                    totalPages: Math.ceil(total / limitNum)
                },
                // stats: stats[0] || {
                //     totalBookings: 0,
                //     totalRevenue: 0,
                //     pendingBookings: 0,
                //     completedBookings: 0
                // }
            }
        };
        console.log(query)
        res.status(200).json(response);

    } catch (error) {
        console.error('Error in getBookingsForShowroom:', error);
        res.status(500).json({
            success: false,
            message: 'Server error while fetching showroom bookings',
            error: error.message
        });
    }
};

exports.getBookingsForShowroomStaff = async (req, res) => {
    try {
        const { status, search, group, page = 1, limit = 10 } = req.query;
        const staffId = new mongoose.Types.ObjectId(req.user.id);

        // Build query with proper status handling
        const query = { createdBy: staffId };

        // Service Centre app tabs
        const GROUPS = {
            pending: ['Booking Added', 'Scheduled', 'called to customer', 'Order Received'],
            ongoing: ['On the way to pickup location', 'Vehicle Picked', 'Vehicle Confirmed', 'On the way to dropoff location', 'Vehicle Dropped'],
            completed: ['Order Completed'],
            cancelled: ['Cancelled', 'Rejected'],
        };
        if (group && GROUPS[group]) {
            query.status = { $in: GROUPS[group] };
        } else if (status) {
            if (Array.isArray(status)) {
                query.status = { $ne: "Order Completed" };
            } else {
                query.status = status;
            }
        }

        // Handle search
        if (search) {
            const searchRegex = require('../utils/bookingSearch').plainRegex(search); // literal match: symbols like ( + * no longer break the search
            query.$or = [
                { fileNumber: searchRegex },
                { customerName: searchRegex },
                { customerVehicleNumber: searchRegex },
                { mob1: searchRegex }
            ];
        }

        // counts for the app's home screen / tabs (only when asked, it is one small query)
        let counts;
        if (req.query.withCounts === 'true' || req.query.withCounts === true) {
            const rows = await Booking.aggregate([
                { $match: { createdBy: staffId } },
                { $group: { _id: '$status', n: { $sum: 1 } } },
            ]);
            const by = Object.fromEntries(rows.map((r) => [r._id, r.n]));
            counts = Object.fromEntries(Object.entries(GROUPS).map(([k, list]) => [k, list.reduce((t, st) => t + (by[st] || 0), 0)]));
        }

        // Execute queries
        const [total, bookings] = await Promise.all([
            Booking.countDocuments(query),
            Booking.find(query)
                .populate({
                    path: 'showroom',
                    select: 'name location phone',
                    options: { lean: true }
                })
                .sort({ createdAt: -1 })
                .skip((parseInt(page, 10) - 1) * parseInt(limit, 10))
                .limit(parseInt(limit, 10))
                .lean()
                .exec()
        ]);

        // Populate bookedBy
        const populatedBookings = await Promise.all(
            bookings.map(async (booking) => {
                if (booking.createdBy && booking.bookedByModel) {
                    try {
                        const model = mongoose.model(booking.bookedByModel);
                        booking.createdBy = await model.findById(booking.createdBy)
                            .select('name')
                            .lean()
                            .exec();
                    } catch (err) {
                        console.error(`Population error: ${err.message}`);
                        booking.createdBy = { name: 'Unknown' };
                    }
                }
                return booking;
            })
        );

        // Format response
        res.status(200).json({
            success: true,
            data: {
                bookings: populatedBookings,
                pagination: {
                    total,
                    page: parseInt(page, 10),
                    limit: parseInt(limit, 10),
                    totalPages: Math.ceil(total / parseInt(limit, 10))
                },
                ...(counts ? { counts } : {})
            }
        });

    } catch (error) {
        console.error('Error in getBookingsForShowroomStaff:', error);
        const statusCode = error.name === 'ValidationError' ? 400 : 500;
        res.status(statusCode).json({
            success: false,
            message: 'Error processing bookings request',
            error: process.env.NODE_ENV === 'development'
                ? error.message
                : 'Internal server error'
        });
    }
};

// Controller for cancel booking
exports.cancelBooking = async (req, res) => {
    try {
        const { id } = req.params;
        const cancelData = req.body;

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/cancelBooking',
            handler: 'cancelBooking',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to cancel booking has started....');

        if (!cancelData.cancelReason || !cancelData.cancelKm) {
            return res.status(400).json({
                message: 'All fields are required.',
                success: false
            });
        }

        if (!req.file || !req.file.filename) {
            return res.status(400).json({
                message: 'Please upload image',
                success: false
            });
        }

        const image = req.file.filename

        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({
                message: 'Booking not found',
                success: false
            });
        }

        if (booking.cancelStatus) {
            return res.status(409).json({
                message: 'This booking is already canceled',
                success: false
            });
        }

        booking.cancelImage = image;
        booking.cancelStatus = true;
        booking.cancelReason = cancelData.cancelReason;
        booking.status = "Cancelled"
        booking.cancelKm = cancelData.cancelKm;

        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Booking Canceled success.....');

        return res.status(200).json({
            message: "Booking Canceled.",
            success: true,
            booking
        });

    } catch (error) {
        console.log(error)
        return res.status(500).json({ message: "Internal server error" })
    }
}
// Controller for inventory booking
exports.inventoryBooking = async (req, res) => {
    try {
        const { id } = req.params;

        const routeLogger = LoggerFactory.createChildLogger({
            route: '/inventoryBooking',
            handler: 'inventoryBooking',
        });

        routeLogger.info({
            doneBy: req.user || 'unknown'
        }, 'The process to update inventory image has started....');

        if (!req.file || !req.file.filename) {
            return res.status(400).json({
                message: 'Please upload an image.',
                success: false
            });
        }

        const image = req.file.filename;

        const booking = await Booking.findById(id);

        if (!booking) {
            return res.status(404).json({
                message: 'Booking not found.',
                success: false
            });
        }

        booking.inventoryImage = image;
        booking.inventoryImagePending = false
        await booking.save();

        routeLogger.info({
            fileNumber: booking.fileNumber || 'unknown',
            doneBy: req.user || 'unknown'
        }, 'Inventory image added success.....');

        return res.status(200).json({
            message: 'Inventory image added.',
            success: true,
            booking
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

// Controller for settle cash pending booking
exports.settleCashPendingBooking = asyncErrorHandler(async (req, res) => {
    const bookingId = req.params.id;

    if (!bookingId) {
        throw new BadRequestError('BookingId is required.');
    }

    const booking = await Booking.findById(bookingId);

    if (!booking) {
        throw new NotFoundError('Booking not found');
    }

    if (!booking.cashPending) {
        throw new BadRequestError('No cash pending to settle - this booking is already cleared');
    }

    booking.cashPending = false;
    booking.partialPayment = false;
    booking.discountAmount = booking.totalAmount - (booking.partialAmount || 0);
    booking.totalAmount -= booking.discountAmount;

    await booking.save()

    return res.status(StatusCodes.CREATED).json({
        success: true,
        data: booking,
        message: "Booking discount created successfully"
    });
})
// In your controller file (booking.js), add these functions:

exports.initiateUpiPayment = asyncErrorHandler(async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { amount, customerVpa } = req.body;
        
        // TODO: Integrate with actual UPI payment gateway
        // For now, create a mock response
        const paymentResponse = {
            transactionId: `UPI_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            status: 'pending',
            vpa: customerVpa,
            amount: amount
        };
        
        // Store payment intent in booking
        const booking = await Booking.findById(bookingId);
        if (!booking) {
            throw new NotFoundError('Booking not found');
        }
        
        booking.upiTransactionId = paymentResponse.transactionId;
        booking.upiPayment = true;
        await booking.save();
        
        return res.status(200).json({
            success: true,
            message: "UPI payment initiated",
            data: paymentResponse
        });
    } catch (error) {
        throw new Error(`Failed to initiate UPI payment: ${error.message}`);
    }
});

exports.verifyUpiPayment = asyncErrorHandler(async (req, res) => {
    try {
        const { bookingId } = req.params;
        const { transactionId, status } = req.body;
        
        const booking = await Booking.findById(bookingId);
        if (!booking) {
            throw new NotFoundError('Booking not found');
        }
        
        // Verify transaction
        if (booking.upiTransactionId === transactionId) {
            booking.upiVerified = status === 'success';
            booking.upiVerifiedAt = new Date();
            booking.upiVerifiedBy = req.user.id;
            
            // If verified successfully, mark as paid
            if (status === 'success') {
                booking.status = 'Order Completed';
                booking.paymentSettlement = true;
                booking.cashPending = false;
            }
            
            await booking.save();
            
            return res.status(200).json({
                success: true,
                message: `UPI payment ${status}`,
                data: booking
            });
        } else {
            throw new BadRequestError('Invalid transaction ID');
        }
    } catch (error) {
        throw new Error(`Failed to verify UPI payment: ${error.message}`);
    }
});
exports.uploadPaymentQrCode = asyncErrorHandler(async (req, res)=>{
    const { bookingId } = req.params;

    if (!bookingId?.trim()) {
        throw new BadRequestError('BookingId is required.');
    }

    if (!req.file) {
        throw new BadRequestError("QR image file is missing.");
    }

    const allowedMime = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!allowedMime.includes(req.file.mimetype)) {
        throw new BadRequestError("Only image files (png, jpeg, webp) are allowed.");
    }

    const qrImage = req.file.filename;
    if (!qrImage) {
        throw new BadRequestError("Uploaded file is missing a file name property.");
    }

    const booking = await Booking.findById(bookingId);

    if (!booking) {
        throw new NotFoundError('Booking not found');
    };

    booking.qrImage = qrImage;
    await booking.save();

    return res.status(200).json({
        success: true,
        message: "QR code uploaded successfully.",
        data: {
            bookingId: booking._id,
            qrImage,
        },
    });
})

// ---------------------------------------------------------------------------
// Global search (search box in the admin header):
// find bookings by case id / file number, vehicle number, mobile, invoice number or customer
// on ANY date, including bookings moved to Old Bookings, so staff can jump to the right page.
// GET /booking/lookup?q=...
// ---------------------------------------------------------------------------
exports.lookupBookings = async (req, res) => {
    try {
        const q = String(req.query.q || '').trim();
        if (q.length < 3) return res.json({ success: true, results: [] });
        const conds = bookingFieldConditions(q);
        const fields = 'fileNumber customerVehicleNumber customerName mob1 status workType company driver provider showroom totalAmount receivedAmount receivedAmountByCompany invoiceNumber approve verified accountantVerified cashPending archived createdAt pickupTime';

        const found = await Booking.find({ $or: conds, _includeHidden: true })
            .select(fields)
            .populate('company', 'name')
            .populate('driver', 'name')
            .populate('provider', 'name')
            .populate('showroom', 'name')
            .sort({ createdAt: -1 })
            .limit(15)
            .lean();

        let fromArchive = [];
        if (found.length < 15) {
            try {
                const BookingArchive = require('../Model/bookingArchive');
                const seen = found.map((b) => b._id);
                fromArchive = await BookingArchive.find({ $or: conds, originalId: { $nin: seen } })
                    .select(fields + ' originalId archiveDate')
                    .populate('company', 'name')
                    .populate('driver', 'name')
                    .populate('provider', 'name')
                    .populate('showroom', 'name')
                    .sort({ createdAt: -1 })
                    .limit(15 - found.length)
                    .lean();
            } catch (e) {
                fromArchive = [];
            }
        }

        const results = [
            ...found.map((b) => ({ ...b, source: b.archived ? 'archived' : 'live' })),
            ...fromArchive.map((b) => ({ ...b, _id: b.originalId || b._id, source: 'oldBookings' })),
        ];
        res.json({ success: true, results });
    } catch (error) {
        console.error('lookupBookings error:', error);
        res.status(500).json({ success: false, message: 'Search failed' });
    }
};
