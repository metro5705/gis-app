const API_VERSION = 1;
const SERVICE_NAME = 'gis-point-app';
const MAX_IMAGE_SIZE_MB = 20;
const MAX_VIDEO_SIZE_MB = 50;
const MEDIA_STAGE_LIMITS = Object.freeze({ before: 3, after: 3, acceptance: 9, rectification: 9 });
const MOBILE_CAPABILITIES = Object.freeze({
  view_modes: ['construction', 'acceptance'],
  anonymous_browsing: false,
  media_upload: true,
  watermark_parse: true,
  android_updates: true
});

module.exports = { API_VERSION, SERVICE_NAME, MOBILE_CAPABILITIES, MAX_IMAGE_SIZE_MB, MAX_VIDEO_SIZE_MB, MEDIA_STAGE_LIMITS };
