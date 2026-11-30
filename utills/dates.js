// Booking dates are calendar days, stored as UTC midnight and exchanged as YYYY-MM-DD.
const DAY = 24 * 60 * 60 * 1000;

const formatDay = (date) => date.toISOString().slice(0, 10);

/** Returns a Date for a real YYYY-MM-DD day, or null (so 2027-02-31 is refused). */
const parseDay = (text) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text || '')) return null;
    const date = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && formatDay(date) === text ? date : null;
};

const today = () => parseDay(formatDay(new Date()));

module.exports = { DAY, parseDay, formatDay, today };
