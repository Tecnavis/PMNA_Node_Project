// Moves "Scheduled" cases whose pickup time has come to "Booking Added".
// Runs on its own every 30 s, and pages may call sweepScheduledBookings() too:
// it never runs more than once every 15 s, so lists don't pay for it on every request.
const Booking = require('../Model/booking');
const { io } = require('../config/socket');

let last = 0;
let running = null;

async function runSweep() {
    const now = new Date();
    const result = await Booking.updateMany(
        { status: 'Scheduled', pickupDate: { $lte: now } },
        { $set: { status: 'Booking Added', activatedAt: now } }
    );
    if (result.modifiedCount > 0) {
        console.log(`Updated ${result.modifiedCount} bookings from Scheduled to Booking Added`);
        const updated = await Booking.find({ status: 'Booking Added', activatedAt: now })
            .populate('baselocation company driver provider')
            .lean();
        updated.forEach((booking) => io.emit('bookingActivated', { type: 'bookingActivated', bookingId: booking._id, booking }));
    }
    return result.modifiedCount;
}

function sweepScheduledBookings({ force = false } = {}) {
    if (running) return running;
    if (!force && Date.now() - last < 15000) return Promise.resolve(0);
    last = Date.now();
    running = runSweep()
        .catch((e) => {
            console.error('Error updating scheduled bookings:', e.message);
            return 0;
        })
        .finally(() => { running = null; });
    return running;
}

// background timer (does not keep the process alive on shutdown)
setInterval(() => sweepScheduledBookings(), 30000).unref();

module.exports = { sweepScheduledBookings };
