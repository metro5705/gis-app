const Datastore = require('nedb-promises');
const bcrypt = require('bcryptjs');
const path = require('path');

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

// Create indexes
users.ensureIndex({ fieldName: 'username', unique: true });
logs.ensureIndex({ fieldName: 'created_at' });

// Initialize admin user
async function initAdmin() {
  try {
    const adminExists = await users.findOne({ username: 'admin' });
    if (!adminExists) {
      const hashedPassword = bcrypt.hashSync('admin', 10);
      await users.insert({
        username: 'admin',
        password: hashedPassword,
        role: 'admin',
        created_at: new Date()
      });
      console.log('Default admin user created: admin/admin');
    }
  } catch (err) {
    // Already exists or other error, ignore
  }
}

initAdmin();

module.exports = { users, points, images, logs };
