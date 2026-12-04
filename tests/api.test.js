/**
 * API tests. Starts app.js against a throwaway LOCAL database and talks to it over HTTP.
 *
 *   npm test        (needs MongoDB running on 127.0.0.1:27017)
 *
 * The database "campify_test" is dropped before and after the run. DB_URL from .env
 * is deliberately ignored so these tests can never touch real data.
 */
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const mongoose = require('mongoose');

const User = require('../models/user');
const Campground = require('../models/campground');
const Review = require('../models/review');

const DB_URL = 'mongodb://127.0.0.1:27017/campify_test';
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}/api`;
const PASSWORD = 'Password@123';

let server;
let owner, guest, other;      // logged-in clients
let camp, secondCamp;

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function client() {
    let cookie = '';
    const call = async (method, url, body) => {
        const res = await fetch(BASE + url, {
            method,
            headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        const set = res.headers.get('set-cookie');
        if (set) cookie = set.split(';')[0];
        return { status: res.status, body: await res.json().catch(() => null) };
    };
    return {
        get: (u) => call('GET', u),
        post: (u, b) => call('POST', u, b),
        put: (u, b) => call('PUT', u, b),
        del: (u) => call('DELETE', u),
    };
}

async function loggedIn(username) {
    const c = client();
    const res = await c.post('/register', { username, email: `${username}@example.com`, password: PASSWORD });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    c.id = res.body.user._id;
    return c;
}

const makeCamp = (author, title) => Campground.create({
    title, location: 'Pune, India', district: 'Pune', price: 20, description: 'A quiet spot.',
    geometry: { type: 'Point', coordinates: [73.85, 18.52] }, author, images: [],
});

before(async () => {
    await mongoose.connect(DB_URL);
    await mongoose.connection.db.dropDatabase();
    await Promise.all([User.init(), Campground.init()]);

    server = spawn(process.execPath, ['app.js'], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, DB_URL, PORT: String(PORT), NODE_ENV: 'test', SECRET: 'test-secret' },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('server did not start')), 20000);
        server.stdout.on('data', (d) => { if (String(d).includes('Database Connected')) { clearTimeout(timer); resolve(); } });
        server.on('exit', (code) => reject(new Error(`server exited ${code}`)));
    });

    owner = await loggedIn('owner');
    guest = await loggedIn('guest');
    other = await loggedIn('other');
    camp = await makeCamp(owner.id, 'Lake Camp');
    secondCamp = await makeCamp(owner.id, 'Hill Camp');
});

after(async () => {
    server?.kill();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
});

describe('ratings and public data', () => {
    before(async () => {
        const reviews = await Review.create([
            { body: 'Great', rating: 5, author: guest.id },
            { body: 'Fine', rating: 3, author: other.id },
        ]);
        await Campground.findByIdAndUpdate(camp._id, { reviews: reviews.map(r => r._id) });
    });

    test('list includes each review rating so averages can be shown', async () => {
        const { body } = await client().get('/campgrounds');
        const found = body.campgrounds.find(c => c.title === 'Lake Camp');
        assert.deepEqual(found.reviews.map(r => r.rating).sort(), [3, 5]);
    });

    test('campground detail does not expose the owner private fields', async () => {
        const { body } = await client().get(`/campgrounds/${camp._id}`);
        assert.equal(body.campground.author.username, 'owner');
        assert.equal(body.campground.author._id, owner.id);
        for (const field of ['email', 'mobile', 'role', 'suspended', 'wishlist']) {
            assert.equal(body.campground.author[field], undefined, `${field} is exposed`);
        }
    });
});

describe('amenities', () => {
    const edit = (amenities) => ({
        campground: { title: 'Lake Camp', location: 'Pune, India', district: 'Pune', price: 20, description: 'A quiet spot.', ...(amenities === undefined ? {} : { amenities }) },
    });

    test('owner can save amenities', async () => {
        const res = await owner.put(`/campgrounds/${camp._id}`, edit(['', 'water', 'toilets']));
        assert.equal(res.status, 200, JSON.stringify(res.body));
        const { body } = await client().get(`/campgrounds/${camp._id}`);
        assert.deepEqual(body.campground.amenities, ['water', 'toilets']);
    });

    test('leaving amenities out keeps them', async () => {
        await owner.put(`/campgrounds/${camp._id}`, edit(undefined));
        assert.deepEqual((await Campground.findById(camp._id)).amenities.toObject(), ['water', 'toilets']);
    });

    test('unknown amenity is rejected', async () => {
        const res = await owner.put(`/campgrounds/${camp._id}`, edit(['jacuzzi']));
        assert.equal(res.status, 400);
    });

    test('sending only the empty marker clears them', async () => {
        const res = await owner.put(`/campgrounds/${camp._id}`, edit(['']));
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.deepEqual((await Campground.findById(camp._id)).amenities.toObject(), []);
    });
});

describe('wishlist', () => {
    test('requires login', async () => {
        assert.equal((await client().get('/wishlist')).status, 401);
        assert.equal((await client().put(`/wishlist/${camp._id}`)).status, 401);
    });

    test('save is idempotent and shows up in the list and on /me', async () => {
        await guest.put(`/wishlist/${camp._id}`);
        const res = await guest.put(`/wishlist/${camp._id}`);
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.wishlist, [String(camp._id)]);
        const list = await guest.get('/wishlist');
        assert.deepEqual(list.body.campgrounds.map(c => c.title), ['Lake Camp']);
        assert.equal(list.body.campgrounds[0].reviews[0].rating !== undefined, true);
        assert.deepEqual((await guest.get('/me')).body.user.wishlist, [String(camp._id)]);
    });

    test('is private to each user', async () => {
        assert.deepEqual((await other.get('/wishlist')).body.campgrounds, []);
    });

    test('remove takes it out', async () => {
        const res = await guest.del(`/wishlist/${camp._id}`);
        assert.deepEqual(res.body.wishlist, []);
    });

    test('unknown campground is a 404', async () => {
        assert.equal((await guest.put('/wishlist/000000000000000000000000')).status, 404);
        assert.equal((await guest.put('/wishlist/not-an-id')).status, 404);
    });
});

describe('bookings', () => {
    const book = (who, from, to, extra = {}, target = camp) =>
        who.post(`/campgrounds/${target._id}/bookings`, { booking: { checkIn: day(from), checkOut: day(to), guests: 2, ...extra } });
    let first, rival;

    test('requires login', async () => {
        assert.equal((await book(client(), 10, 12)).status, 401);
    });

    test('rejects bad requests', async () => {
        assert.equal((await book(guest, -3, 2)).status, 400, 'past date');
        assert.equal((await book(guest, 12, 12)).status, 400, 'zero nights');
        assert.equal((await book(guest, 12, 10)).status, 400, 'reversed');
        assert.equal((await book(guest, 10, 50)).status, 400, 'over 30 nights');
        assert.equal((await book(guest, 10, 12, { guests: 0 })).status, 400, 'no guests');
        assert.equal((await book(guest, 10, 12, { checkIn: '2027-02-31' })).status, 400, 'impossible date');
    });

    test('owner cannot book their own campground', async () => {
        assert.equal((await book(owner, 10, 12)).status, 400);
    });

    test('guest request starts pending with nights and total from the server', async () => {
        const res = await book(guest, 10, 13, { note: 'Arriving late' });
        assert.equal(res.status, 201, JSON.stringify(res.body));
        first = res.body.booking;
        assert.equal(first.status, 'pending');
        assert.equal(first.nights, 3);
        assert.equal(first.totalPrice, 60);
    });

    test('same guest cannot request overlapping dates twice', async () => {
        assert.equal((await book(guest, 11, 14)).status, 409);
    });

    test('guest and owner each see it in their own list', async () => {
        const mine = await guest.get('/bookings/mine');
        assert.equal(mine.body.bookings[0].campground.title, 'Lake Camp');
        const received = await owner.get('/bookings/received');
        assert.equal(received.body.bookings[0].guest.username, 'guest');
        assert.equal(received.body.bookings[0].guest.email, undefined);
        assert.deepEqual((await other.get('/bookings/received')).body.bookings, []);
        assert.deepEqual((await other.get('/bookings/mine')).body.bookings, []);
    });

    test('only the owner can approve', async () => {
        assert.equal((await guest.put(`/bookings/${first._id}/status`, { status: 'approved' })).status, 403);
        assert.equal((await other.put(`/bookings/${first._id}/status`, { status: 'approved' })).status, 403);
    });

    test('approving rejects other pending requests for the same dates', async () => {
        rival = (await book(other, 12, 15)).body.booking;
        const res = await owner.put(`/bookings/${first._id}/status`, { status: 'approved' });
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.equal(res.body.booking.status, 'approved');
        const theirs = (await other.get('/bookings/mine')).body.bookings.find(b => b._id === rival._id);
        assert.equal(theirs.status, 'rejected');
    });

    test('approved dates are published and blocked', async () => {
        const { body } = await client().get(`/campgrounds/${camp._id}/availability`);
        assert.deepEqual(body.booked, [{ checkIn: day(10), checkOut: day(13) }]);
        assert.equal((await book(other, 11, 12)).status, 409);
    });

    test('a stay may start on the day another ends', async () => {
        assert.equal((await book(other, 13, 15)).status, 201);
    });

    test('a decided request cannot be decided again', async () => {
        assert.equal((await owner.put(`/bookings/${rival._id}/status`, { status: 'approved' })).status, 409);
    });

    test('invalid status is rejected', async () => {
        assert.equal((await owner.put(`/bookings/${first._id}/status`, { status: 'paid' })).status, 400);
    });

    test('only the guest can cancel, and cancelling frees the dates', async () => {
        assert.equal((await owner.put(`/bookings/${first._id}/status`, { status: 'cancelled' })).status, 403);
        assert.equal((await guest.put(`/bookings/${first._id}/status`, { status: 'cancelled' })).status, 200);
        const { body } = await client().get(`/campgrounds/${camp._id}/availability`);
        assert.deepEqual(body.booked, []);
    });

    test('owner can reject a pending request', async () => {
        const b = (await book(guest, 20, 22, {}, secondCamp)).body.booking;
        const res = await owner.put(`/bookings/${b._id}/status`, { status: 'rejected' });
        assert.equal(res.body.booking.status, 'rejected');
    });

    test('deleting a campground removes its bookings', async () => {
        assert.equal((await owner.del(`/campgrounds/${secondCamp._id}`)).status, 200);
        const mine = (await guest.get('/bookings/mine')).body.bookings;
        assert.equal(mine.some(b => b.campground?.title === 'Hill Camp' || b.campground === null), false);
        assert.equal(await mongoose.connection.db.collection('bookings').countDocuments({ campground: secondCamp._id }), 0);
    });
});
