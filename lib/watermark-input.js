const jpeg = require('jpeg-js');

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAPTURE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function captureTime(value) {
    const parts = typeof value === 'string' && TIMESTAMP.exec(value);
    if (!parts) return NaN;
    const [, year, month, day] = parts;
    // Date.parse normalizes nonexistent dates, e.g. February 30.
    const calendarDay = `${year}-${month}-${day}`;
    const midnight = new Date(`${calendarDay}T00:00:00.000Z`);
    if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0, 10) !== calendarDay) return NaN;
    return Date.parse(value);
}

function coordinate(value, max) {
    if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) return NaN;
    const number = Number(value);
    return Math.abs(number) <= max ? number : NaN;
}

function captureFields(body) {
    const { capture_id, note, lng, lat, captured_at } = body;
    if (typeof capture_id !== 'string' || !CAPTURE_UUID.test(capture_id)) return null;
    if (typeof note !== 'string' || /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u.test(note)) return null;
    const text = note.trim();
    if (!text || [...text].length > 80) return null;
    const values = [coordinate(lng, 180), coordinate(lat, 90), captureTime(captured_at)];
    if (!values.every(Number.isFinite)) return null;
    return { capture_id: capture_id.toLowerCase(), note: text, lng: values[0], lat: values[1], time_ms: values[2] };
}

function isJpeg(file) {
    const bytes = file?.buffer;
    if (file?.mimetype !== 'image/jpeg' || !bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
    try {
        const image = jpeg.decode(bytes, {
            tolerantDecoding: false, maxResolutionInMP: 50, maxMemoryUsageInMB: 320, formatAsRGBA: false
        });
        return image.width > 0 && image.height > 0;
    } catch {
        return false;
    }
}

module.exports = { MAX_PHOTO_BYTES, UUID, captureFields, isJpeg };
