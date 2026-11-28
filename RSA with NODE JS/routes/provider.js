const express = require('express');
const router = express.Router();
const controller = require('../Controller/provider');
const upload = require('../config/multer'); // Import Multer configuration
const { bookingPhotos, dated, profile, vehiclePapers, reward, adminQr } = require('../config/mediaPlacement');
const jwt = require('../Middileware/jwt')

// Create a new provider with image upload
router.post('/', jwt, upload.single('image', profile('providers', 'provider')), controller.createProvider);

// Get all providers
router.get('/', jwt, controller.getAllProviders);
router.get('/providerBooking', jwt, controller.getAllProvidersBooking);

// Get providre by filter 
router.get('/filtered', jwt, controller.filtergetProviders);

router.get('/drop-down', jwt, controller.getProvidersForDropdown);

// Get a provider by ID
router.get('/:id', jwt, controller.getProviderById);

// Update a provider by ID with image upload
router.put('/:id', jwt, upload.single('image', profile('providers', 'provider')), controller.updateProvider);

// Delete a provider by ID
router.delete('/:id', jwt, controller.deleteProvider);

// Log in for provider
router.post('/send-otp', controller.loginProvider);
// OTP verify and login
router.post('/verify-login',controller.verifyOTP);
router.post('/complete-settlement/:providerId',  controller.completeProviderSettlement);

module.exports = router;
