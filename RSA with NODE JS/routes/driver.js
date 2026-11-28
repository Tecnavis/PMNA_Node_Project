// routes/driver.routes.js
const express = require('express');
const driverController = require('../Controller/driver');
const upload = require('../config/multer');
const { bookingPhotos, dated, profile, vehiclePapers, reward, adminQr } = require('../config/mediaPlacement');
const router = express.Router();
const jwt = require('../Middileware/jwt')

router.post('/', jwt, upload.single('image', profile('drivers', 'driver')), driverController.createDriver); // 'image' is the name of the file field
router.get('/', jwt, driverController.getDrivers);
router.get('/driverBooking', jwt, driverController.getDriversBooking);

router.get('/filtered', jwt, driverController.filtergetDrivers);
router.get('/dropdown', jwt, driverController.getDriversForDropdown);
router.get('/:id', jwt, driverController.getDriverById);
router.put('/:id', jwt, upload.single('image', profile('drivers', 'driver')), driverController.updateDriver);
router.delete('/:id', jwt, driverController.deleteDriver);

// Log in for provider
router.post('/send-otp', driverController.sendOtp);

// OTP verify and login
router.post('/verify-login', driverController.verifyOTP);
router.post('/complete-settlement/:driverId', jwt, driverController.completeSettlement);

module.exports = router;
