const test = require('node:test');
const assert = require('node:assert/strict');
const {
  API_VERSION,
  SERVICE_NAME,
  MOBILE_CAPABILITIES,
  MAX_IMAGE_SIZE_MB,
  MAX_VIDEO_SIZE_MB,
  MEDIA_STAGE_LIMITS
} = require('../lib/mobile-config');

test('exposes stable mobile capabilities and media limits', () => {
  assert.equal(API_VERSION, 1);
  assert.equal(SERVICE_NAME, 'gis-point-app');
  assert.deepEqual(MOBILE_CAPABILITIES.view_modes, ['construction', 'acceptance']);
  assert.equal(MOBILE_CAPABILITIES.anonymous_browsing, false);
  assert.equal(MOBILE_CAPABILITIES.media_upload, true);
  assert.equal(MOBILE_CAPABILITIES.watermark_parse, true);
  assert.equal(MOBILE_CAPABILITIES.android_updates, true);
  assert.equal(MAX_IMAGE_SIZE_MB, 20);
  assert.equal(MAX_VIDEO_SIZE_MB, 50);
  assert.deepEqual(MEDIA_STAGE_LIMITS, { before: 3, after: 3, acceptance: 9, rectification: 9 });
});
