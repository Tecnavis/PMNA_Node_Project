const express = require('express');
const router = express.Router();
const controller = require('../Controller/reward');
const upload = require('../config/multer');
const { bookingPhotos, dated, profile, vehiclePapers, reward, adminQr } = require('../config/mediaPlacement');
const jwt = require('../Middileware/jwt')

// Routes
router.post('/', jwt, upload.single('image', reward), controller.createReward)
    .get('/', jwt, controller.getAllRewards)
    .get('/redeem-reward', jwt, controller.redeemReward)
    .get('/redemtions', jwt, controller.getAllredemationsBaseUserType)
    .get('/redemable-rewards', jwt, controller.getAllRedeemableRewards)
    .get('/redeems', jwt, controller.getAllRedeems)
    .post('/redeem-reward', jwt, controller.redeemReward)          // same as GET, address in the body
    .post('/redeems/delete', jwt, controller.deleteRedeems)        // admin only, points go back
    .get('/pending-count', jwt, controller.getPendingRedeemCount)   // dashboard alert
    .get('/history', jwt, controller.getPointsHistory)              // points in / out
    .get('/my-points', jwt, controller.getMyPoints)                 // app users: own points
    .post('/grant', jwt, controller.grantPoints)                    // admin only, needs admin password
    .patch('/dispatch-redeem/:id', jwt, controller.dispatchRedeemById)
    .patch('/deliver-redeem/:id', jwt, controller.deliverRedeemById)
    .patch('/showroom-redeem/:showroomId', jwt, controller.redeemShowroomPoint)
    .get('/:id', jwt, controller.getRewardById)
    .put('/:id', jwt, upload.single('image', reward), controller.updateReward)
    .delete('/:id', jwt, controller.deleteReward)
    .patch('/approve-redeem/:id', jwt, controller.approveRedeemById)
    .patch('/reject-redeem/:id', jwt, controller.rejectRedeemById)

module.exports = router;
