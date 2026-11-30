const express = require('express');
const router = express.Router();
const catchAsync = require('../utills/catchAsync');
const { isLoggedIn } = require('../middleware');
const wishlist = require('../controllers/wishlist');

// Mounted at /api/wishlist
router.get('/', isLoggedIn, catchAsync(wishlist.list));
router.route('/:campgroundId')
    .put(isLoggedIn, catchAsync(wishlist.add))
    .delete(isLoggedIn, catchAsync(wishlist.remove));

module.exports = router;
