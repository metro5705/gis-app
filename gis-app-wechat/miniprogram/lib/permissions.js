function policy(mode) {
  if (!['construction', 'acceptance'].includes(mode)) return null;
  const permissions = getApp().globalData.capabilities;
  return permissions && permissions[mode] || null;
}
function canUseMode(mode) {
  const p = policy(mode);
  return Boolean(p && p.read === true);
}
function can(mode, action) {
  if (!canUseMode(mode)) return false;
  const p = policy(mode);
  if (action === 'create' || action === 'update') return Boolean(p[action] && p[action].enabled === true);
  return ['read','delete'].includes(action) && p[action] === true;
}
function writableFields(mode, action) {
  if (!['create','update'].includes(action) || !can(mode, action)) return [];
  const fields = policy(mode)[action].fields;
  return Array.isArray(fields) ? fields.slice() : [];
}
function canMedia(mode, stage, action) {
  const key = { upload:'upload_media', delete:'delete_media', upload_media:'upload_media', delete_media:'delete_media' }[action];
  if (!key || !canUseMode(mode)) return false;
  const stages = policy(mode)[key];
  return Array.isArray(stages) && stages.includes(stage);
}
module.exports = { can, canUseMode, writableFields, canMedia };
