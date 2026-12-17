const {test} = require("node:test");
const assert = require("node:assert/strict");
const {placement} = require("../../ThalamarkExtension/Resources/private-navigation.js");

test("wide viewports display the full cascade, clamped to the selected button", () => {
  assert.deepEqual(placement(1000, 380, [238, 238, 368]), {compact: false, width: 858, left: 142});
  assert.deepEqual(placement(1000, 13, [238, 238]), {compact: false, width: 483, left: 13});
});

test("narrow viewports show the current panel and keep it inside the viewport", () => {
  assert.deepEqual(placement(360, 140, [238, 238]), {compact: true, width: 238, left: 122});
  assert.deepEqual(placement(270, 150, [238, 368]), {compact: true, width: 270, left: 0});
  assert.deepEqual(placement(240, 84, [238]), {compact: false, width: 238, left: 2});
});
