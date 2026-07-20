const fs = require('node:fs');
const path = require('node:path');
const Jimp = require('jimp');

const HIGH_RES_SIZE = 4096;
const OUTPUT_SIZE = 1024;
const SVG_WIDTH = 200;
const SVG_HEIGHT = 240;
const MARKER_FINAL_SCALE = 4;

function parseAttributes(tag) {
  return Object.fromEntries(
    [...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(match => [match[1], match[2]])
  );
}

function numberAttribute(attributes, name) {
  const value = Number(attributes[name]);
  if (!Number.isFinite(value)) throw new Error(`Invalid SVG ${name}`);
  return value;
}

function assertNumber(actual, expected, name) {
  if (actual !== expected) throw new Error(`Unexpected SVG ${name}: ${actual}`);
}

function parseHex(value) {
  const match = String(value || '').match(/^#([0-9a-f]{6})$/i);
  if (!match) throw new Error(`Invalid SVG fill: ${value}`);
  const number = Number.parseInt(match[1], 16);
  return {
    r: (number >> 16) & 0xff,
    g: (number >> 8) & 0xff,
    b: number & 0xff
  };
}

function parseMarker(svg) {
  const svgTag = svg.match(/<svg\b[^>]*>/i)?.[0];
  const rectTags = [...svg.matchAll(/<rect\b[^>]*\/?\s*>/gi)].map(match => match[0]);
  const circleTags = [...svg.matchAll(/<circle\b[^>]*\/?\s*>/gi)].map(match => match[0]);
  if (!svgTag || rectTags.length !== 1 || circleTags.length !== 2) {
    throw new Error('Unsupported marker SVG structure');
  }

  const root = parseAttributes(svgTag);
  if (root.viewBox !== '0 0 200 240') throw new Error(`Unexpected SVG viewBox: ${root.viewBox}`);

  const rectAttributes = parseAttributes(rectTags[0]);
  const rect = {
    x: numberAttribute(rectAttributes, 'x'),
    y: numberAttribute(rectAttributes, 'y'),
    width: numberAttribute(rectAttributes, 'width'),
    height: numberAttribute(rectAttributes, 'height'),
    radius: numberAttribute(rectAttributes, 'rx'),
    color: parseHex(rectAttributes.fill)
  };
  assertNumber(rect.x, 93, 'rect x');
  assertNumber(rect.y, 118, 'rect y');
  assertNumber(rect.width, 14, 'rect width');
  assertNumber(rect.height, 100, 'rect height');
  assertNumber(rect.radius, 7, 'rect radius');

  const circles = circleTags.map(tag => {
    const attributes = parseAttributes(tag);
    return {
      x: numberAttribute(attributes, 'cx'),
      y: numberAttribute(attributes, 'cy'),
      radius: numberAttribute(attributes, 'r'),
      opacity: attributes.opacity === undefined ? 1 : numberAttribute(attributes, 'opacity'),
      color: parseHex(attributes.fill)
    };
  });
  assertNumber(circles[0].x, 100, 'outer circle x');
  assertNumber(circles[0].y, 80, 'outer circle y');
  assertNumber(circles[0].radius, 49, 'outer circle radius');
  assertNumber(circles[1].x, 83, 'highlight circle x');
  assertNumber(circles[1].y, 62, 'highlight circle y');
  assertNumber(circles[1].radius, 14, 'highlight circle radius');
  assertNumber(circles[1].opacity, 0.55, 'highlight opacity');

  return { rect, circles };
}

function blendPixel(image, x, y, color, opacity = 1) {
  const current = Jimp.intToRGBA(image.getPixelColor(x, y));
  const r = Math.round(color.r * opacity + current.r * (1 - opacity));
  const g = Math.round(color.g * opacity + current.g * (1 - opacity));
  const b = Math.round(color.b * opacity + current.b * (1 - opacity));
  image.setPixelColor(Jimp.rgbaToInt(r, g, b, 255), x, y);
}

function drawCircle(image, shape, transform) {
  const centerX = transform.x(shape.x);
  const centerY = transform.y(shape.y);
  const radius = transform.length(shape.radius);
  const left = Math.floor(centerX - radius);
  const right = Math.ceil(centerX + radius);
  const top = Math.floor(centerY - radius);
  const bottom = Math.ceil(centerY + radius);
  const radiusSquared = radius * radius;

  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const dx = x + 0.5 - centerX;
      const dy = y + 0.5 - centerY;
      if (dx * dx + dy * dy <= radiusSquared) {
        blendPixel(image, x, y, shape.color, shape.opacity);
      }
    }
  }
}

function drawRoundedRect(image, shape, transform) {
  const left = transform.x(shape.x);
  const top = transform.y(shape.y);
  const width = transform.length(shape.width);
  const height = transform.length(shape.height);
  const right = left + width;
  const bottom = top + height;
  const radius = transform.length(shape.radius);

  for (let y = Math.floor(top); y < Math.ceil(bottom); y += 1) {
    for (let x = Math.floor(left); x < Math.ceil(right); x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const nearestX = Math.max(left + radius, Math.min(px, right - radius));
      const nearestY = Math.max(top + radius, Math.min(py, bottom - radius));
      const dx = px - nearestX;
      const dy = py - nearestY;
      if (dx * dx + dy * dy <= radius * radius) {
        blendPixel(image, x, y, shape.color);
      }
    }
  }
}

async function generateIcon(source, output) {
  const marker = parseMarker(fs.readFileSync(source, 'utf8'));
  const canvas = new Jimp(HIGH_RES_SIZE, HIGH_RES_SIZE, 0xffffffff);
  const scale = MARKER_FINAL_SCALE * (HIGH_RES_SIZE / OUTPUT_SIZE);
  const transform = {
    x: value => (HIGH_RES_SIZE - SVG_WIDTH * scale) / 2 + value * scale,
    y: value => (HIGH_RES_SIZE - SVG_HEIGHT * scale) / 2 + value * scale,
    length: value => value * scale
  };

  drawRoundedRect(canvas, marker.rect, transform);
  for (const circle of marker.circles) drawCircle(canvas, circle, transform);
  canvas.resize(OUTPUT_SIZE, OUTPUT_SIZE, Jimp.RESIZE_BICUBIC);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await canvas.writeAsync(output);
}

if (require.main === module) {
  const source = path.join(__dirname, '..', 'public', 'assets', 'markers', 'pin_yellow.svg');
  const output = path.join(
    __dirname,
    '..',
    'gis-app-ios',
    'HazardManagement',
    'Resources',
    'Assets.xcassets',
    'AppIcon.appiconset',
    'AppIcon-1024.png'
  );
  generateIcon(source, output).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { generateIcon };
