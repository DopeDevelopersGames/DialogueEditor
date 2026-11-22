/*
 * The Manual's examples must stay true to the parser: good ones play cleanly, and each
 * mistake example shows exactly one check, so its point isn't lost among others.
 *
 * Run with:  npm test
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseConversation, validate } = require("../dialogue-core.js");
const { MANUAL } = require("../dialogue-manual.js");

const CAST = [{ key: "SHERIFF" }, { key: "{PLAYER}" }];

for (const entry of MANUAL) {
  entry.body.filter((part) => typeof part === "object").forEach((part, i) => {
    test(`${entry.title}, example ${i + 1}: ${part.bad ? "shows one issue" : "is clean"}`, () => {
      const issues = validate(parseConversation(part.ex), CAST);
      if (part.bad) assert.equal(issues.length, 1, part.ex);
      else assert.deepEqual(issues.map((w) => w.msg), [], part.ex);
    });
  });
}

test("every entry has a title, a chapter, forms and something to read", () => {
  for (const entry of MANUAL) {
    assert.ok(entry.title && entry.group && Array.isArray(entry.forms), JSON.stringify(entry.title));
    assert.ok(entry.body.some((part) => typeof part === "string"), entry.title);
  }
});
