const test = require('node:test');
const assert = require('node:assert/strict');

const pointRouter = require('../routes/points');

function middlewareNames(path) {
  const route = pointRouter.stack.find(layer => layer.route?.path === path && layer.route.methods.get);
  assert.ok(route, `missing GET ${path}`);
  return route.route.stack.map(layer => layer.handle.name);
}

test('mobile point list and detail reads require authentication', () => {
  assert.ok(middlewareNames('/').includes('requireAuth'));
  assert.ok(middlewareNames('/:id').includes('requireAuth'));
});
