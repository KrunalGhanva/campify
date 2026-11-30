/**
 * Fills a LOCAL database with demo data for testing and presentations.
 *
 *   npm run seed:demo
 *
 * Always writes to a local MongoDB (default mongodb://127.0.0.1:27017/campify_demo)
 * and ignores DB_URL from .env. It DROPS that database first.
 *
 * Photo links are read from the public live API so nothing is uploaded. Their
 * filenames are replaced, so deleting a demo campground cannot delete a real photo.
 */
const mongoose = require('mongoose');
const User = require('../models/user');
const Campground = require('../models/campground');
const Review = require('../models/review');
const Booking = require('../models/booking');
const AMENITIES = require('../utills/amenities');
const { DAY, today } = require('../utills/dates');

const places = require('./real/places');
const activity = require('./real/reviews');
const { users } = require('./real/people');

const DB_URL = process.env.DEMO_DB_URL || 'mongodb://127.0.0.1:27017/campify_demo';
const PHOTOS_FROM = 'https://campify-p9y9.onrender.com/api/campgrounds';
const PASSWORD = 'Campify@2026';
const ADMIN = { username: 'campifyadmin', email: 'campifyadmin@gmail.com', password: 'Campify@123' };

async function livePhotos() {
    try {
        const res = await fetch(PHOTOS_FROM, { signal: AbortSignal.timeout(90000) });
        const { campgrounds } = await res.json();
        return Object.fromEntries(campgrounds.map(c => [c.title, c.images || []]));
    } catch (err) {
        console.warn(`Could not read photo links (${err.message}). Seeding without photos.`);
        return {};
    }
}

async function main() {
    const { hostname } = new URL(DB_URL);
    if (!['127.0.0.1', 'localhost'].includes(hostname)) {
        throw new Error('The demo seed only writes to a local database.');
    }
    const photos = await livePhotos();
    await mongoose.connect(DB_URL);
    await mongoose.connection.db.dropDatabase();
    await Promise.all([User.init(), Campground.init(), Booking.init()]);

    await User.register(new User({ username: ADMIN.username, email: ADMIN.email, role: 'admin' }), ADMIN.password);
    const people = {};
    for (const u of users) {
        people[u.username] = await User.register(new User({ username: u.username, email: u.email }), PASSWORD);
    }

    const camps = [];
    for (const [i, place] of places.entries()) {
        const entry = activity[place.title];
        const reviews = await Review.create(entry.reviews.map(r => ({ body: r.body, rating: r.rating, author: people[r.by]._id })));
        camps.push(await Campground.create({
            title: place.title,
            location: place.location,
            price: place.price,
            description: place.description,
            geometry: { type: 'Point', coordinates: place.coordinates },
            // A different, repeatable mix of amenities for each campground.
            amenities: AMENITIES.filter((_, j) => (i * 3 + j * 5) % 7 < 3),
            images: (photos[place.title] || []).map((img, j) => ({ url: img.url, filename: `demo/${i}-${j}` })),
            author: people[entry.addedBy]._id,
            reviews: reviews.map(r => r._id),
        }));
    }

    // Two waiting requests on the first campground, so approving can be shown straight away.
    const camp = camps[0];
    const guests = users.map(u => people[u.username]).filter(p => !p._id.equals(camp.author)).slice(0, 2);
    for (const [i, guest] of guests.entries()) {
        const checkIn = new Date(today().getTime() + (10 + i) * DAY);
        await Booking.create({
            campground: camp._id, guest: guest._id, checkIn, checkOut: new Date(checkIn.getTime() + 2 * DAY),
            guests: 2, nights: 2, totalPrice: camp.price * 2, note: 'Looking forward to it!',
        });
    }

    const owner = users.find(u => people[u.username]._id.equals(camp.author)).username;
    console.log(`\nDemo data ready in ${DB_URL}`);
    console.log(`  ${camps.length} campgrounds, ${camps.filter(c => c.images.length).length} with photos`);
    console.log(`  Admin:  ${ADMIN.username} / ${ADMIN.password}`);
    console.log(`  Owner:  ${owner} / ${PASSWORD}   (has 2 booking requests on "${camp.title}")`);
    console.log(`  Camper: ${guests[0].username} / ${PASSWORD}`);
}

main()
    .catch(err => { console.error('Demo seed failed:', err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
