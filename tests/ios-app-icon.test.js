const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Jimp = require('jimp');

const { generateIcon } = require('../scripts/generate-ios-app-icon');

const source = path.join(__dirname, '..', 'public', 'assets', 'markers', 'pin_yellow.svg');
const output = path.join(__dirname, 'tmp-app-icon.png');

test.afterEach(() => {
  fs.rmSync(output, { force: true });
});

test('renders pin_yellow.svg centered on an opaque white 1024 canvas', async () => {
  await generateIcon(source, output);
  const icon = await Jimp.read(output);

  assert.equal(icon.bitmap.width, 1024);
  assert.equal(icon.bitmap.height, 1024);
  for (const [x, y] of [[0, 0], [1023, 0], [0, 1023], [1023, 1023]]) {
    assert.deepEqual(Jimp.intToRGBA(icon.getPixelColor(x, y)), {
      r: 255, g: 255, b: 255, a: 255
    });
  }

  const center = Jimp.intToRGBA(icon.getPixelColor(512, 352));
  assert.deepEqual(center, { r: 240, g: 200, b: 48, a: 255 });
  const stick = Jimp.intToRGBA(icon.getPixelColor(512, 700));
  assert.deepEqual(stick, { r: 61, g: 107, b: 120, a: 255 });

  let minX = 1024;
  let minY = 1024;
  let maxX = -1;
  let maxY = -1;
  icon.scan(0, 0, 1024, 1024, function scan(x, y, index) {
    assert.equal(this.bitmap.data[index + 3], 255, `transparent pixel at ${x},${y}`);
    const isWhite = this.bitmap.data[index] === 255
      && this.bitmap.data[index + 1] === 255
      && this.bitmap.data[index + 2] === 255;
    if (!isWhite) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  });

  assert.ok(minX > 100 && minY > 100);
  assert.ok(maxX < 924 && maxY < 924);
  assert.ok(Math.abs((minX + maxX) / 2 - 512) <= 2);
  assert.ok(Math.abs((minY + maxY) / 2 - 512) <= 20);
});
