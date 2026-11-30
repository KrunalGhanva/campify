const Campground = require('../models/campground');
const User = require('../models/user');
const ExpressError = require('../utills/ExpressError');

module.exports.list = async (req, res) => {
    const user = await User.findById(req.user._id).populate({
        path: 'wishlist',
        populate: { path: 'reviews', select: 'rating' },
    });
    // Deleted campgrounds drop out of the populated array on their own.
    res.json({ campgrounds: user.wishlist });
};

const change = async (req, res, update, message) => {
    const user = await User.findByIdAndUpdate(req.user._id, update, { new: true });
    res.json({ message, wishlist: user.wishlist });
};

module.exports.add = async (req, res) => {
    if (!await Campground.exists({ _id: req.params.campgroundId })) {
        throw new ExpressError('Cannot find that campground!', 404);
    }
    await change(req, res, { $addToSet: { wishlist: req.params.campgroundId } }, 'Saved to your wishlist.');
};

module.exports.remove = async (req, res) => {
    await change(req, res, { $pull: { wishlist: req.params.campgroundId } }, 'Removed from your wishlist.');
};
