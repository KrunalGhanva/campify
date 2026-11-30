const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const bookingSchema = new Schema({
    campground: { type: Schema.Types.ObjectId, ref: 'Campground', required: true, index: true },
    guest:      { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    checkIn:    { type: Date, required: true },
    checkOut:   { type: Date, required: true },
    guests:     { type: Number, required: true },
    nights:     { type: Number, required: true },
    totalPrice: { type: Number, required: true },
    note:       { type: String, default: '' },
    status:     { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
}, { timestamps: true });

/** Filter matching stays that share at least one night. Check-out day is free for the next guest. */
bookingSchema.statics.overlapping = (campground, checkIn, checkOut) => ({
    campground,
    checkIn: { $lt: checkOut },
    checkOut: { $gt: checkIn },
});

module.exports = mongoose.model('Booking', bookingSchema);
