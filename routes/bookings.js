const express = require('express');
const router = express.Router();
const catchAsync = require('../utills/catchAsync');
const { isLoggedIn, validateBooking } = require('../middleware');
const bookings = require('../controllers/bookings');

// Mounted at /api
router.get('/campgrounds/:id/availability', catchAsync(bookings.availability));
router.post('/campgrounds/:id/bookings', isLoggedIn, validateBooking, catchAsync(bookings.createBooking));
router.get('/bookings/mine', isLoggedIn, catchAsync(bookings.mine));
router.get('/bookings/received', isLoggedIn, catchAsync(bookings.received));
router.put('/bookings/:bookingId/status', isLoggedIn, catchAsync(bookings.updateStatus));

module.exports = router;
