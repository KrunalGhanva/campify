const Booking = require('../models/booking');
const Campground = require('../models/campground');
const ExpressError = require('../utills/ExpressError');
const { DAY, parseDay, formatDay, today } = require('../utills/dates');

const MAX_NIGHTS = 30;
const CAMP_FIELDS = 'title location district price images author';

module.exports.createBooking = async (req, res) => {
    const campground = await Campground.findById(req.params.id);
    if (!campground) throw new ExpressError('Cannot find that campground!', 404);
    if (campground.author?.equals(req.user._id)) {
        throw new ExpressError('You cannot book your own campground.', 400);
    }

    const { guests, note } = req.body.booking;
    const checkIn = parseDay(req.body.booking.checkIn);
    const checkOut = parseDay(req.body.booking.checkOut);
    if (!checkIn || !checkOut) throw new ExpressError('Enter valid check-in and check-out dates.', 400);
    if (checkIn < today()) throw new ExpressError('Check-in cannot be in the past.', 400);

    const nights = Math.round((checkOut - checkIn) / DAY);
    if (nights < 1) throw new ExpressError('Check-out must be after check-in.', 400);
    if (nights > MAX_NIGHTS) throw new ExpressError(`A stay can be at most ${MAX_NIGHTS} nights.`, 400);

    const overlap = Booking.overlapping(campground._id, checkIn, checkOut);
    if (await Booking.exists({ ...overlap, status: 'approved' })) {
        throw new ExpressError('Those dates are already booked.', 409);
    }
    if (await Booking.exists({ ...overlap, guest: req.user._id, status: 'pending' })) {
        throw new ExpressError('You already have a request for those dates.', 409);
    }

    const booking = await Booking.create({
        campground: campground._id,
        guest: req.user._id,
        checkIn,
        checkOut,
        guests,
        note,
        nights,
        totalPrice: Math.round(nights * campground.price * 100) / 100,
    });
    res.status(201).json({ message: 'Booking request sent to the owner.', booking });
};

/** Public: only the approved date ranges, never who booked them. */
module.exports.availability = async (req, res) => {
    const bookings = await Booking.find({ campground: req.params.id, status: 'approved', checkOut: { $gt: today() } })
        .sort({ checkIn: 1 });
    res.json({ booked: bookings.map(b => ({ checkIn: formatDay(b.checkIn), checkOut: formatDay(b.checkOut) })) });
};

module.exports.mine = async (req, res) => {
    const bookings = await Booking.find({ guest: req.user._id })
        .sort({ createdAt: -1 })
        .populate('campground', CAMP_FIELDS);
    res.json({ bookings });
};

module.exports.received = async (req, res) => {
    const camps = await Campground.find({ author: req.user._id }, '_id');
    const bookings = await Booking.find({ campground: { $in: camps.map(c => c._id) } })
        .sort({ createdAt: -1 })
        .populate('campground', CAMP_FIELDS)
        .populate('guest', 'username avatar');
    res.json({ bookings });
};

/** The owner approves or rejects a pending request; the guest cancels their own. */
module.exports.updateStatus = async (req, res) => {
    const { status } = req.body;
    if (!['approved', 'rejected', 'cancelled'].includes(status)) {
        throw new ExpressError('Status must be approved, rejected or cancelled.', 400);
    }
    const booking = await Booking.findById(req.params.bookingId).populate('campground', 'author');
    if (!booking) throw new ExpressError('Cannot find that booking!', 404);

    const isGuest = booking.guest.equals(req.user._id);
    const isOwner = Boolean(booking.campground?.author?.equals(req.user._id));
    if (status === 'cancelled' ? !isGuest : !isOwner) {
        return res.status(403).json({ error: 'You do not have permission to do that!' });
    }

    const allowedFrom = status === 'cancelled' ? ['pending', 'approved'] : ['pending'];
    if (!allowedFrom.includes(booking.status)) {
        throw new ExpressError(`This booking is already ${booking.status}.`, 409);
    }
    if (status === 'cancelled' && booking.checkIn < today()) {
        throw new ExpressError('A stay that has started cannot be cancelled.', 409);
    }

    const others = {
        ...Booking.overlapping(booking.campground._id, booking.checkIn, booking.checkOut),
        _id: { $ne: booking._id },
    };
    if (status === 'approved' && await Booking.exists({ ...others, status: 'approved' })) {
        throw new ExpressError('Those dates are already booked.', 409);
    }

    booking.status = status;
    await booking.save();
    if (status === 'approved') {
        await Booking.updateMany({ ...others, status: 'pending' }, { status: 'rejected' });
    }
    res.json({ message: `Booking ${status}.`, booking });
};
