const { randomUUID } = require('node:crypto');

const TIME_SPAN_MS = 3 * 60 * 60 * 1000;
const MAX_DISTANCE_M = 1000;
const EARTH_RADIUS_M = 6371008.8;
const DISTANCE_EPSILON = 1e-6; // Avoid round-off at exactly 1,000 m or at a tie.
const radians = degrees => degrees * Math.PI / 180;

function distanceTo(photo, point) {
    const a = Math.sin(radians(photo.lat - point.lat) / 2) ** 2 +
        Math.cos(radians(photo.lat)) * Math.cos(radians(point.lat)) *
        Math.sin(radians(photo.lng - point.lng) / 2) ** 2;
    return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, a)));
}

// Derive summaries from live photos so point counts and time bounds cannot drift.
function summarizePoints(photos) {
    const points = new Map();
    for (const photo of photos) {
        const existing = points.get(photo.point_id);
        if (existing) {
            existing.photo_count++;
            existing.first = Math.min(existing.first, photo.time_ms);
            existing.latest = Math.max(existing.latest, photo.time_ms);
        } else {
            points.set(photo.point_id, {
                id: photo.point_id, name: photo.note, lng: photo.point_lng, lat: photo.point_lat,
                owner_id: photo.owner_id, username: photo.username,
                photo_count: 1, first: photo.time_ms, latest: photo.time_ms
            });
        }
    }
    return [...points.values()];
}

function choosePoint(candidates, photo) {
    let best;
    let bestDistance = Infinity;
    for (const point of summarizePoints(candidates)) {
        const span = Math.max(point.latest, photo.time_ms) - Math.min(point.first, photo.time_ms);
        if (span > TIME_SPAN_MS) continue;
        const distance = distanceTo(photo, point);
        if (distance > MAX_DISTANCE_M + DISTANCE_EPSILON) continue;
        if (!best || distance < bestDistance - DISTANCE_EPSILON ||
            (Math.abs(distance - bestDistance) <= DISTANCE_EPSILON && point.id < best.id)) {
            best = point;
            bestDistance = distance;
        }
    }
    return best ? { point_id: best.id, point_lng: best.lng, point_lat: best.lat }
        : { point_id: randomUUID(), point_lng: photo.lng, point_lat: photo.lat };
}

module.exports = { summarizePoints, choosePoint };
