/**
 * WGS84 <-> GCJ-02 coordinate helpers (own copy; the map agent owns lib/geo.js).
 *
 * The API stores WGS84 coordinates. wx.openLocation expects GCJ-02 inside
 * mainland China, so detail page navigation converts before opening.
 */

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function outOfChina(lat, lng) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
  ret += (20.0 * Math.sin(y * PI) + 40.0 * Math.sin(y / 3.0 * PI)) * 2.0 / 3.0;
  ret += (160.0 * Math.sin(y / 12.0 * PI) + 320.0 * Math.sin(y * PI / 30.0)) * 2.0 / 3.0;
  return ret;
}

function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
  ret += (20.0 * Math.sin(x * PI) + 40.0 * Math.sin(x / 3.0 * PI)) * 2.0 / 3.0;
  ret += (150.0 * Math.sin(x / 12.0 * PI) + 300.0 * Math.sin(x / 30.0 * PI)) * 2.0 / 3.0;
  return ret;
}

function wgsToGcj(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!isFiniteNumber(latitude) || !isFiniteNumber(longitude)) {
    return { latitude, longitude };
  }
  if (outOfChina(latitude, longitude)) {
    return { latitude, longitude };
  }

  let dLat = transformLat(longitude - 105.0, latitude - 35.0);
  let dLng = transformLng(longitude - 105.0, latitude - 35.0);
  const radLat = latitude / 180.0 * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * PI);
  dLng = (dLng * 180.0) / (A / sqrtMagic * Math.cos(radLat) * PI);
  return { latitude: latitude + dLat, longitude: longitude + dLng };
}

/**
 * Approximate inverse (same one-step inverse used by the iOS client).
 * Accuracy is well below map-display needs; inputs stay WGS84 everywhere else.
 */
function gcjToWgs(lat, lng) {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (!isFiniteNumber(latitude) || !isFiniteNumber(longitude)) {
    return { latitude, longitude };
  }
  if (outOfChina(latitude, longitude)) {
    return { latitude, longitude };
  }
  const forward = wgsToGcj(latitude, longitude);
  return {
    latitude: latitude * 2 - forward.latitude,
    longitude: longitude * 2 - forward.longitude
  };
}

module.exports = {
  wgsToGcj,
  gcjToWgs
};
