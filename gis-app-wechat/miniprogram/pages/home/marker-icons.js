/**
 * 地图 marker 图标：按服务端 marker_colors 在离屏 canvas 上绘制
 * （与 iOS PointMarker 的圆点 + 细杆造型一致），失败时回退到内置 PNG。
 *
 * 微信 <map> 的 iconPath 只接受图片路径，不能直接写颜色，所以在运行时
 * 生成 3 倍图并缓存临时文件；默认色同时随包内置，保证旧基础库也能显示。
 */

const markerStyle = require('./marker-style');

const MARKER_CANVAS_WIDTH = 51;   // 17px * 3
const MARKER_CANVAS_HEIGHT = 96;  // 32px * 3
const MARKER_WIDTH = 17;
const MARKER_HEIGHT = 32;
const STEM_COLOR = '#3D6B78';

function parseHexColor(hex, fallback) {
  const fallbackColor = fallback || { r: 107, g: 114, b: 128 };
  const text = String(hex === undefined || hex === null ? '' : hex).trim().replace(/^#/, '');
  let value = text;
  if (value.length === 3) {
    value = value[0] + value[0] + value[1] + value[1] + value[2] + value[2];
  } else if (value.length === 8) {
    value = value.slice(0, 6);
  }
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return fallbackColor;
  const number = parseInt(value, 16);
  return {
    r: (number >> 16) & 255,
    g: (number >> 8) & 255,
    b: number & 255
  };
}

function rgba(color, alpha) {
  return 'rgba(' + color.r + ',' + color.g + ',' + color.b + ',' + alpha + ')';
}

function roundedRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * 纯绘制函数（可注入 mock ctx 做单测）。
 */
function drawMarkerIcon(ctx, style) {
  if (!ctx) return false;
  const outer = parseHexColor(style && style.outerHex, { r: 240, g: 120, b: 48 });
  const inner = parseHexColor(style && style.innerHex, { r: 245, g: 160, b: 96 });

  ctx.clearRect(0, 0, MARKER_CANVAS_WIDTH, MARKER_CANVAS_HEIGHT);

  // 细杆（先画，圆头盖住上端接缝）
  ctx.save();
  ctx.fillStyle = STEM_COLOR;
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 2;
  roundedRectPath(ctx, 21, 45, 9, 51, 4.5);
  ctx.fill();
  ctx.restore();

  // 外圆
  ctx.save();
  ctx.fillStyle = rgba(outer, 1);
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.arc(25.5, 25.5, 25.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 左上高光小圆（对应 iOS innerCircleOffset 4/3）
  ctx.save();
  ctx.globalAlpha = 0.65;
  ctx.fillStyle = rgba(inner, 1);
  ctx.beginPath();
  ctx.arc(19.5, 16.5, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return true;
}

function fallbackMarkerIcon(key) {
  const safeKey = markerStyle.isMarkerKey(key) ? key : 'orange';
  return '/assets/markers/pin_' + safeKey + '.png';
}

function defaultCreateCanvas() {
  if (typeof wx === 'undefined' || !wx || typeof wx.createOffscreenCanvas !== 'function') {
    return null;
  }
  try {
    return wx.createOffscreenCanvas({
      type: '2d',
      width: MARKER_CANVAS_WIDTH,
      height: MARKER_CANVAS_HEIGHT
    });
  } catch (error) {
    return null;
  }
}

function defaultToTempFilePath(canvas, onSuccess, onFail) {
  if (typeof wx === 'undefined' || !wx || typeof wx.canvasToTempFilePath !== 'function') {
    onFail();
    return;
  }
  try {
    wx.canvasToTempFilePath({
      canvas: canvas,
      x: 0,
      y: 0,
      width: MARKER_CANVAS_WIDTH,
      height: MARKER_CANVAS_HEIGHT,
      destWidth: MARKER_CANVAS_WIDTH,
      destHeight: MARKER_CANVAS_HEIGHT,
      fileType: 'png',
      success: function (result) {
        if (result && result.tempFilePath) onSuccess(result.tempFilePath);
        else onFail();
      },
      fail: onFail
    });
  } catch (error) {
    onFail();
  }
}

function MarkerIconCache(options) {
  const config = options || {};
  this._cache = {};
  this._pending = {};
  this._failed = {};
  this._onUpdate = typeof config.onUpdate === 'function' ? config.onUpdate : function () {};
  this._createCanvas = typeof config.createCanvas === 'function' ? config.createCanvas : defaultCreateCanvas;
  this._toTempFilePath = typeof config.toTempFilePath === 'function' ? config.toTempFilePath : defaultToTempFilePath;
  this._fallback = typeof config.fallback === 'function' ? config.fallback : fallbackMarkerIcon;
}

MarkerIconCache.prototype.get = function (style, key) {
  const outer = (style && style.outerHex) || markerStyle.FALLBACK_MARKER_STYLE.outerHex;
  const inner = (style && style.innerHex) || markerStyle.FALLBACK_MARKER_STYLE.innerHex;
  const cacheKey = outer + '|' + inner;

  if (this._cache[cacheKey]) return this._cache[cacheKey];
  if (!this._failed[cacheKey] && !this._pending[cacheKey]) {
    this._generate(cacheKey, { outerHex: outer, innerHex: inner });
  }
  return this._fallback(key);
};

MarkerIconCache.prototype._generate = function (cacheKey, style) {
  const self = this;
  let canvas = null;
  try {
    canvas = this._createCanvas();
  } catch (error) {
    canvas = null;
  }
  if (!canvas) {
    this._failed[cacheKey] = true;
    return;
  }

  this._pending[cacheKey] = true;
  try {
    if (canvas.width !== MARKER_CANVAS_WIDTH) canvas.width = MARKER_CANVAS_WIDTH;
    if (canvas.height !== MARKER_CANVAS_HEIGHT) canvas.height = MARKER_CANVAS_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('marker canvas context unavailable');
    drawMarkerIcon(ctx, style);
  } catch (error) {
    this._pending[cacheKey] = false;
    this._failed[cacheKey] = true;
    return;
  }

  this._toTempFilePath(canvas, function (path) {
    self._pending[cacheKey] = false;
    if (!path) {
      self._failed[cacheKey] = true;
      return;
    }
    self._cache[cacheKey] = path;
    self._onUpdate();
  }, function () {
    self._pending[cacheKey] = false;
    self._failed[cacheKey] = true;
  });
};

MarkerIconCache.prototype.has = function (style) {
  const outer = (style && style.outerHex) || markerStyle.FALLBACK_MARKER_STYLE.outerHex;
  const inner = (style && style.innerHex) || markerStyle.FALLBACK_MARKER_STYLE.innerHex;
  return !!this._cache[outer + '|' + inner];
};

MarkerIconCache.prototype.clear = function () {
  this._cache = {};
  this._pending = {};
  this._failed = {};
};

module.exports = {
  MARKER_CANVAS_WIDTH: MARKER_CANVAS_WIDTH,
  MARKER_CANVAS_HEIGHT: MARKER_CANVAS_HEIGHT,
  MARKER_WIDTH: MARKER_WIDTH,
  MARKER_HEIGHT: MARKER_HEIGHT,
  STEM_COLOR: STEM_COLOR,
  parseHexColor: parseHexColor,
  drawMarkerIcon: drawMarkerIcon,
  fallbackMarkerIcon: fallbackMarkerIcon,
  MarkerIconCache: MarkerIconCache
};
