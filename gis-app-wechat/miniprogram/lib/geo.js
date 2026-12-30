/**
 * 地图坐标与视野工具（原生小程序，无外部依赖）。
 *
 * 服务端保存的经纬度是 WGS-84；微信原生地图使用 GCJ-02（腾讯底图）。
 * 所有点位、当前定位、详情页“在地图定位”传入的坐标都必须先转换再交给 <map>。
 *
 * 本文件是地图端共享工具：pages/home 通过 require('../../lib/geo') 使用；
 * pages/shared/coords.js 保留详情页自己的坐标副本，修改算法时请保持两者一致。
 */

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

const DEFAULT_CENTER = { lng: 111.9409, lat: 25.5859 };
const MIN_SCALE = 3;
const MAX_SCALE = 20;
const DEFAULT_SCALE = 12;
const FALLBACK_CULLING_THRESHOLD = 150;
const CULLING_PADDING_MULTIPLIER = 1.5;

// 与 iOS MapInitialViewport / Android MapInitialViewports 保持一致的内置地域中心。
const REGION_CENTERS = {
  冷水滩: { lng: 111.592270, lat: 26.461295 },
  祁阳: { lng: 111.840250, lat: 26.579601 },
  零陵: { lng: 111.631301, lat: 26.221243 },
  东安: { lng: 111.327850, lat: 26.394626 },
  双牌: { lng: 111.671614, lat: 25.964179 },
  道县: { lng: 111.612163, lat: 25.530327 },
  宁远: { lng: DEFAULT_CENTER.lng, lat: DEFAULT_CENTER.lat },
  新田: { lng: 112.215206, lat: 25.907248 },
  蓝山: { lng: 112.207641, lat: 25.373102 },
  江永: { lng: 111.355306, lat: 25.277857 },
  江华: { lng: 111.591148, lat: 25.188975 }
};

function isFiniteNumber(value) {
  return typeof value === 'number' && isFinite(value);
}

function numberOr(value, fallback) {
  const parsed = Number(value);
  return isFinite(parsed) ? parsed : fallback;
}

function outOfChina(lng, lat) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x, y) {
  let result = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  result += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
  result += (20.0 * Math.sin(y * PI) + 40.0 * Math.sin(y / 3.0 * PI)) * 2.0 / 3.0;
  result += (160.0 * Math.sin(y / 12.0 * PI) + 320 * Math.sin(y * PI / 30.0)) * 2.0 / 3.0;
  return result;
}

function transformLng(x, y) {
  let result = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  result += (20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0 / 3.0;
  result += (20.0 * Math.sin(x * PI) + 40.0 * Math.sin(x / 3.0 * PI)) * 2.0 / 3.0;
  result += (150.0 * Math.sin(x / 12.0 * PI) + 300.0 * Math.sin(x / 30.0 * PI)) * 2.0 / 3.0;
  return result;
}

/**
 * WGS-84 -> GCJ-02。中国境外坐标原样返回，避免把合法境外点位偏移。
 */
function wgs84ToGcj02(lng, lat) {
  const longitude = Number(lng);
  const latitude = Number(lat);
  if (!isFinite(longitude) || !isFinite(latitude)) {
    return { lng: NaN, lat: NaN };
  }
  if (outOfChina(longitude, latitude)) {
    return { lng: longitude, lat: latitude };
  }

  let deltaLat = transformLat(longitude - 105.0, latitude - 35.0);
  let deltaLng = transformLng(longitude - 105.0, latitude - 35.0);
  const radLat = latitude / 180.0 * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  deltaLat = (deltaLat * 180.0) / ((A * (1 - EE)) / (magic * sqrtMagic) * PI);
  deltaLng = (deltaLng * 180.0) / (A / sqrtMagic * Math.cos(radLat) * PI);
  return { lng: longitude + deltaLng, lat: latitude + deltaLat };
}

function wgsToGcj(lat, lng) {
  const coordinate = wgs84ToGcj02(lng, lat);
  return { latitude: coordinate.lat, longitude: coordinate.lng };
}

function normalizeScale(value, fallback) {
  const parsed = Number(value);
  const base = isFinite(parsed) ? parsed : (isFinite(Number(fallback)) ? Number(fallback) : DEFAULT_SCALE);
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(base)));
}

function normalizeCenter(value) {
  if (!value || typeof value !== 'object') return null;
  const rawLng = value.lng !== undefined ? value.lng : (value.lon !== undefined ? value.lon : value.longitude);
  const rawLat = value.lat !== undefined ? value.lat : value.latitude;
  const lng = Number(rawLng);
  const lat = Number(rawLat);
  if (!isFinite(lng) || !isFinite(lat)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  return { lng: lng, lat: lat };
}

function findCatalogCenter(name, catalog) {
  if (!catalog || !name) return null;

  if (Array.isArray(catalog)) {
    for (let index = 0; index < catalog.length; index += 1) {
      const node = catalog[index];
      if (node && String(node.name || '').trim().toLowerCase() === name.toLowerCase()) {
        const center = normalizeCenter(node.center);
        if (center) return center;
      }
    }
    return null;
  }

  if (typeof catalog === 'object') {
    const regions = catalog.regions || catalog.nodes || catalog.items;
    if (Array.isArray(regions)) {
      for (let index = 0; index < regions.length; index += 1) {
        const node = regions[index];
        if (node && String(node.name || '').trim().toLowerCase() === name.toLowerCase()) {
          const center = normalizeCenter(node.center);
          if (center) return center;
        }
      }
    }
    const root = catalog.root;
    if (root && String(root.name || '').trim().toLowerCase() === name.toLowerCase()) {
      const center = normalizeCenter(root.center);
      if (center) return center;
    }
    const centers = catalog.centers || catalog.regionCenters;
    if (centers && typeof centers === 'object') {
      const key = Object.keys(centers).find(function (item) {
        return String(item).trim().toLowerCase() === name.toLowerCase();
      });
      if (key) {
        const center = normalizeCenter(centers[key]);
        if (center) return center;
      }
    }
  }
  return null;
}

function lookupDynamicCenter(name, options) {
  if (!name || !options) return null;

  if (typeof options.resolveRegionCenter === 'function') {
    try {
      const resolved = normalizeCenter(options.resolveRegionCenter(name));
      if (resolved) return resolved;
    } catch (error) {
      // 调用方注入的解析器异常时继续使用内置坐标。
    }
  }

  if (options.regionCenters && typeof options.regionCenters === 'object') {
    const center = normalizeCenter(options.regionCenters[name]) ||
      normalizeCenter(options.regionCenters[String(name).trim()]);
    if (center) return center;
  }

  return findCatalogCenter(name, options.regionCatalog);
}

/**
 * 初始视野：服务端地域中心优先，其次内置地域坐标，最后宁远兜底。
 */
function resolveInitialViewport(region, zoom, options) {
  const name = String(region === undefined || region === null ? '' : region).trim();
  const settings = options || {};
  const dynamic = lookupDynamicCenter(name, settings);
  const builtIn = REGION_CENTERS[name];
  const center = dynamic || builtIn || DEFAULT_CENTER;
  return {
    longitude: center.lng,
    latitude: center.lat,
    scale: normalizeScale(zoom, DEFAULT_SCALE)
  };
}

/**
 * 微信 regionchange 的 region 兼容 {southwest,northeast}、{minLatitude,...} 两种形态。
 */
function normalizeRegion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let southWest = raw.southwest || raw.southWest;
  let northEast = raw.northeast || raw.northEast;

  if (!southWest && raw[0] && typeof raw[0] === 'object') {
    southWest = raw[0];
    northEast = raw[1];
  }
  if (!southWest || !northEast) {
    const minLat = numberOr(raw.minLatitude !== undefined ? raw.minLatitude : raw.minLat, NaN);
    const maxLat = numberOr(raw.maxLatitude !== undefined ? raw.maxLatitude : raw.maxLat, NaN);
    const minLng = numberOr(raw.minLongitude !== undefined ? raw.minLongitude : raw.minLng, NaN);
    const maxLng = numberOr(raw.maxLongitude !== undefined ? raw.maxLongitude : raw.maxLng, NaN);
    if (isFinite(minLat) && isFinite(maxLat) && isFinite(minLng) && isFinite(maxLng)) {
      return { minLat: minLat, maxLat: maxLat, minLng: minLng, maxLng: maxLng };
    }
    return null;
  }

  const swLat = Number(southWest.latitude !== undefined ? southWest.latitude : southWest.lat);
  const swLng = Number(southWest.longitude !== undefined ? southWest.longitude : southWest.lng);
  const neLat = Number(northEast.latitude !== undefined ? northEast.latitude : northEast.lat);
  const neLng = Number(northEast.longitude !== undefined ? northEast.longitude : northEast.lng);
  if (!isFinite(swLat) || !isFinite(swLng) || !isFinite(neLat) || !isFinite(neLng)) {
    return null;
  }
  return {
    minLat: Math.min(swLat, neLat),
    maxLat: Math.max(swLat, neLat),
    minLng: Math.min(swLng, neLng),
    maxLng: Math.max(swLng, neLng)
  };
}

/**
 * 由中心点和微信 scale 估算视野 bounds（scale 与 iOS 的 zoom 同量级）。
 * 仅用于首屏/程序化移动后的视口裁剪，真实 regionchange 会覆盖它。
 */
function regionForViewport(latitude, longitude, scale) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!isFinite(lat) || !isFinite(lng)) return null;
  const delta = 360 / Math.pow(2, normalizeScale(scale, DEFAULT_SCALE));
  const half = delta / 2;
  return {
    minLat: lat - half,
    maxLat: lat + half,
    minLng: lng - half,
    maxLng: lng + half
  };
}

/**
 * 从视野反推微信 scale（仅当 regionchange 没给 scale 时兜底）。
 */
function scaleFromRegion(region) {
  const bounds = normalizeRegion(region);
  if (!bounds) return DEFAULT_SCALE;
  const lngDelta = bounds.maxLng - bounds.minLng;
  if (!isFinite(lngDelta) || lngDelta <= 0.0000001) return MAX_SCALE;
  return normalizeScale(Math.log(360 / lngDelta) / Math.LN2, DEFAULT_SCALE);
}

function pointInBounds(point, bounds) {
  const coordinate = wgs84ToGcj02(point.lng, point.lat);
  if (!isFiniteNumber(coordinate.lat) || !isFiniteNumber(coordinate.lng)) return false;
  return coordinate.lat >= bounds.minLat &&
    coordinate.lat <= bounds.maxLat &&
    coordinate.lng >= bounds.minLng &&
    coordinate.lng <= bounds.maxLng;
}

/**
 * 点位数超过服务端阈值时只渲染视野附近（1.5 倍）的点，和 iOS MapViewportFilter 一致。
 */
function filterPointsInViewport(points, region, display) {
  const list = Array.isArray(points) ? points : [];
  const bounds = normalizeRegion(region);
  if (!bounds) return list;

  const config = display || {};
  const thresholdValue = config.viewport_culling_threshold !== undefined
    ? config.viewport_culling_threshold
    : config.viewportCullingThreshold;
  const threshold = isFinite(Number(thresholdValue))
    ? Number(thresholdValue)
    : FALLBACK_CULLING_THRESHOLD;

  if (list.length <= threshold) return list;

  const centerLat = (bounds.minLat + bounds.maxLat) / 2;
  const centerLng = (bounds.minLng + bounds.maxLng) / 2;
  const halfLat = (bounds.maxLat - bounds.minLat) * CULLING_PADDING_MULTIPLIER / 2;
  const halfLng = (bounds.maxLng - bounds.minLng) * CULLING_PADDING_MULTIPLIER / 2;
  const paddedBounds = {
    minLat: centerLat - halfLat,
    maxLat: centerLat + halfLat,
    minLng: centerLng - halfLng,
    maxLng: centerLng + halfLng
  };
  return list.filter(function (point) {
    return pointInBounds(point, paddedBounds);
  });
}

module.exports = {
  DEFAULT_CENTER: DEFAULT_CENTER,
  DEFAULT_SCALE: DEFAULT_SCALE,
  MIN_SCALE: MIN_SCALE,
  MAX_SCALE: MAX_SCALE,
  REGION_CENTERS: REGION_CENTERS,
  FALLBACK_CULLING_THRESHOLD: FALLBACK_CULLING_THRESHOLD,
  CULLING_PADDING_MULTIPLIER: CULLING_PADDING_MULTIPLIER,
  wgs84ToGcj02: wgs84ToGcj02,
  wgsToGcj: wgsToGcj,
  normalizeScale: normalizeScale,
  normalizeRegion: normalizeRegion,
  regionForViewport: regionForViewport,
  scaleFromRegion: scaleFromRegion,
  resolveInitialViewport: resolveInitialViewport,
  filterPointsInViewport: filterPointsInViewport
};
