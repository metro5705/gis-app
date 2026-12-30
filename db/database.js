const Datastore = require('nedb-promises');
const bcrypt = require('bcryptjs');
const path = require('path');
const crypto = require('crypto');
const { SUPER_ADMIN_USERNAME, SUPER_ADMIN_ROLE, migrateLegacyAdministrators } = require('../lib/admin-access');
const {
  DEFAULT_REGION,
  getDefaultUserRegionConfig,
  normalizePointRegion
} = require('../lib/region-access');

// Create database files
const dbPath = path.join(__dirname);

const users = Datastore.create({
  filename: path.join(dbPath, 'users.db'),
  autoload: true
});

const points = Datastore.create({
  filename: path.join(dbPath, 'points.db'),
  autoload: true
});

const images = Datastore.create({
  filename: path.join(dbPath, 'images.db'),
  autoload: true
});

const logs = Datastore.create({
  filename: path.join(dbPath, 'logs.db'),
  autoload: true
});

const settings = Datastore.create({
  filename: path.join(dbPath, 'settings.db'),
  autoload: true
});

const recycleBin = Datastore.create({
  filename: path.join(dbPath, 'recycle-bin.db'),
  autoload: true
});

// Create indexes
users.ensureIndex({ fieldName: 'username', unique: true });
logs.ensureIndex({ fieldName: 'created_at' });
points.ensureIndex({ fieldName: 'color' });     // Filter by status
points.ensureIndex({ fieldName: 'urgency' });   // Filter by urgency
points.ensureIndex({ fieldName: 'created_at' }); // Sort by time
points.ensureIndex({ fieldName: 'region' });     // Filter by region access
images.ensureIndex({ fieldName: 'point_id' });   // Query images by point
recycleBin.ensureIndex({ fieldName: 'item_type' });
recycleBin.ensureIndex({ fieldName: 'deleted_at' });

// Generate secure random password
function generateSecurePassword(length = 16) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let password = '';
  const randomBytes = crypto.randomBytes(length);
  for (let i = 0; i < length; i++) {
    password += chars[randomBytes[i] % chars.length];
  }
  return password;
}

// Initialize admin user
async function initializeAdminAccounts() {
    await migrateLegacyAdministrators(users, settings);
    const admin = await users.findOne({ username: SUPER_ADMIN_USERNAME });
    if (!admin) {
      // Generate random password for security
      const adminPassword = process.env.ADMIN_PASSWORD || generateSecurePassword();
      const hashedPassword = bcrypt.hashSync(adminPassword, 10);
      await users.insert({
        username: SUPER_ADMIN_USERNAME,
        password: hashedPassword,
        role: SUPER_ADMIN_ROLE,
        ...getDefaultUserRegionConfig({ username: SUPER_ADMIN_USERNAME }),
        created_at: new Date()
      });
      console.log('========================================');
      console.log('  DEFAULT ADMIN USER CREATED');
      console.log('  Username: admin');
      console.log(`  Password: ${adminPassword}`);
      console.log('  ⚠️  CHANGE THIS PASSWORD IMMEDIATELY!');
      console.log('========================================');
    } else if (admin.role !== SUPER_ADMIN_ROLE) {
      // An existing built-in account might have been demoted by older versions.
      // Do not elevate credentials already issued to that demoted session.
      await users.update({ _id: admin._id }, {
        $set: { role: SUPER_ADMIN_ROLE, tokenVersion: (admin.tokenVersion || 0) + 1 }
      });
    }
}

async function backfillRegionFields() {
  try {
    const allUsers = await users.find({});
    for (const user of allUsers) {
      const defaults = getDefaultUserRegionConfig(user);
      if (!Array.isArray(user.regions) || user.regions.length === 0 || !user.default_region) {
        await users.update({ _id: user._id }, { $set: defaults });
      }
    }

    const allPoints = await points.find({});
    for (const point of allPoints) {
      if (!point.region) {
        await points.update({ _id: point._id }, { $set: { region: DEFAULT_REGION } });
        continue;
      }

      const normalizedRegion = normalizePointRegion(point.region);
      if (normalizedRegion !== point.region) {
        await points.update({ _id: point._id }, { $set: { region: normalizedRegion } });
      }
    }
  } catch (err) {
    console.error('Failed to backfill region fields:', err);
  }
}

backfillRegionFields();

module.exports = { users, points, images, logs, settings, recycleBin, initializeAdminAccounts };
