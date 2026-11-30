const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const passportLocalMongoose = require('passport-local-mongoose');

const UserSchema = new Schema({
    email: {
        type: String,
        unique: true,
        sparse: true
    },
    mobile: {
        type: String,
        unique: true,
        sparse: true
    },
    role: {
        type: String,
        enum: ['user', 'admin'],
        default: 'user'
    },
    suspended: {
        type: Boolean,
        default: false
    },
    wishlist: [{ type: Schema.Types.ObjectId, ref: 'Campground' }],
    avatar: {
        url: String,
        filename: String
    }
}, { timestamps: true });

UserSchema.plugin(passportLocalMongoose);

module.exports = mongoose.model('User', UserSchema);