/*
 * The Guide's examples must stay true to the parser: good ones play cleanly, and each
 * "mistake" example really does show up in Checks.
 *
 * Run with:  npm test
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseConversation, validate } = require("../dialogue-core.js");
const { GUIDE } = require("../dialogue-guide.js");

const CAST = [{ key: "SHERIFF" }, { key: "{PLAYER}" }];

for (const lesson of GUIDE) {
  const examples = lesson.body.filter((part) => typeof part === "object");

  examples.forEach((part, i) => {
    // A mistake shows exactly one issue, so the lesson's point isn't lost among others.
    test(`${lesson.title}, example ${i + 1}: ${part.bad ? "shows one issue" : "is clean"}`, () => {
      const issues = validate(parseConversation(part.ex), CAST);
      if (part.bad) assert.equal(issues.length, 1, part.ex);
      else assert.deepEqual(issues.map((w) => w.msg), [], part.ex);
    });
  });
}

test("every lesson has a title, a group and something to read", () => {
  for (const lesson of GUIDE) {
    assert.ok(lesson.title && lesson.group, JSON.stringify(lesson.title));
    assert.ok(lesson.body.some((part) => typeof part === "string"), lesson.title);
  }
});
