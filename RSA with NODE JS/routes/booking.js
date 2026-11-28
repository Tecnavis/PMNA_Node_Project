const express = require('express');
const router = express.Router();
const controller = require('../Controller/booking');
const jwt = require('../Middileware/jwt');
const upload = require('../config/multer');
const { bookingPhotos, dated, profile, vehiclePapers, reward, adminQr } = require('../config/mediaPlacement');


// Route to create a new booking
router.post('/', jwt, controller.createBooking);

//Route for getting approved bookings
// WhatsApp / external booking endpoint (no login).
// Once BOOKING_API_KEY is set on the server, callers must send it as the "x-api-key" header (or ?apiKey=).
// Unset = open, as before — so the integration keeps working until you configure both sides.
const crypto = require('crypto');
const bookingApiKey = (req, res, next) => {
    const expected = process.env.BOOKING_API_KEY;
    if (!expected) return next();
    const given = String(req.header('x-api-key') || req.query.apiKey || '');
    const ok = given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!ok) return res.status(401).json({ success: false, message: 'Invalid or missing API key' });
    next();
};
router.post('/new-booking', bookingApiKey, controller.createBookingNoAuth);

//Route for getting approved bookings
router.get('/approvedbookings', jwt, controller.getApprovedBookings);

//Route to get all bookings base on status
router.get('/status-based', jwt, controller.getAllBookingsBasedOnStatus);
router.get('/unverified-by-users', jwt, controller.getUnverifiedBookingsByUsers);
router.get('/unverified-by-drivers', jwt, controller.getUnverifiedBookingsByDrivers); // <-- ADD THIS LINE
router.get('/unverified-by-providers', jwt, controller.getUnverifiedBookingsByProviders);

// Route to get booking
router.get('/', jwt, controller.getAllBookings);

// Route to get booking
router.get('/getordercompleted', jwt, controller.getOrderCompletedBookings);
router.get('/stats', jwt, controller.getBookingStats);
// Add this route
router.get('/scheduled', jwt, controller.getScheduledBookings);
// Route to distribute received amount
router.patch('/distribute-amount', jwt, controller.distributeReceivedAmount);

// Route for add booking for showroom dashboard
router.get('/showroom/bookings', jwt, controller.getBookingsForShowroom)

// Route for getting booking for showroom staff base on stats
router.get('/showroom-staff/bookings', jwt, controller.getBookingsForShowroomStaff)
router.get('/pending-payments', jwt, controller.pendingPaymentBooking);

// Rotute for upload image
router.post('/upload', jwt, upload.single('image', bookingPhotos('photo')), controller.uploadImage);

// Route for settle driver balalance salary
router.patch('/settle-driver-balance-salary', jwt, controller.updateBalanceSalary);

// Route for add booking for showroom dashboard
router.post('/showroom/add-booking', jwt, controller.addBookingForShowroom)
// Route for add booking for showroom staff
router.post('/showroom-staff/add-booking', jwt, controller.addBookingForShowroomStaff)
// Global search from the admin header (any date, includes Old Bookings)
router.get('/lookup', jwt, controller.lookupBookings);

router.get('/new/:id', jwt, controller.getBookingByIdNew);

// Route to get booking by id
router.get('/:id', jwt, controller.getBookingById);

// Route to update booking
router.put('/:id', jwt, upload.array('images', 6, bookingPhotos((req) => (req.body.dropoffTime ? 'dropoff' : 'pickup'))), controller.updateBooking);

// Route to cancel booking
router.patch('/cancel/:id', jwt, upload.single('image', bookingPhotos('cancel')), controller.cancelBooking);
// Route to inventory image add 
router.patch('/inventory/:id', jwt, upload.single('image', bookingPhotos('inventory')), controller.inventoryBooking);

//Route to update the pickup and dropoff details
router.put('/pickupbyadmin/:id', jwt, controller.updatePickupByAdmin);

// Route for the removing the pickup Image
router.patch('/pickupimage/:id/:index', jwt,upload.single('image', bookingPhotos('pickup')), controller.changePickupImages);

// Route for adding pickup images
router.patch('/addingpickupimage/:id', jwt, upload.array('images', 6, bookingPhotos('pickup')), controller.addPickupImages);

// Route for the removing the dropoff Image
router.patch('/dropoffimage/:id/:index', jwt, upload.single('image', bookingPhotos('dropoff')), controller.changeDropoffImages);

// Route for adding pickup images
router.patch('/addingdropoffimage/:id', jwt, upload.array('images', 6, bookingPhotos('dropoff')), controller.addDropoffImages);
router.delete('/removePickupImage/:id/:index',jwt, controller.removePickupImage);
router.delete('/removeDropoffImage/:id/:index',jwt, controller.removeDropoffImage);
router.delete('/:id/dropoff-images/all', controller.removeAllDropoffImages);//Route for editing fileNumber 
router.patch('/updatefilenumber/:id', jwt, controller.updateFilenumber);

// Route for verify booking 
router.patch('/verifybooking/:id', jwt, controller.verifyBooking);

//Route for posting feedback
router.put('/postfeedback/:id', jwt, controller.postFeedback);

//Route for accountant verification
router.patch('/accountantverify/:id', jwt, controller.accountVerifying);

//Route to settle booking amount
router.patch('/sattle-amount/:id', jwt, controller.settleAmount);
router.patch('/settle-amount-company/:id', jwt, controller.settleAmountCompany);

router.patch('/sattle-amount-staff/:id', jwt, controller.settleStaffAmount);

//Route to settle booking amount
router.patch('/settle-amount-driver/:id', jwt, controller.settleAmountDriver);

//Route to approve booking
router.patch('/update-approve/:id', jwt, controller.updateBookingApproved);

//Route to approve booking
router.patch('/settle-cash-pending/:id', jwt, controller.settleCashPendingBooking);

// Upload payment qr code
router.patch('/upload-payment-qr/:bookingId', jwt, upload.single('image', bookingPhotos('payment-qr')), controller.uploadPaymentQrCode);
router.post('/initiate-upi/:bookingId', jwt, controller.initiateUpiPayment);
router.post('/verify-upi/:bookingId', jwt, controller.verifyUpiPayment);

module.exports = router;
