/*
 * Tests for the local-mode project checks in dialogue-core.js (validateProject, projectIssues).
 * `project` has the shape of the server's GET /api/project.
 *
 * Run with:  npm test
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parseConversation, validate, validateProject, projectIssues } = require("../dialogue-core.js");

const ROOT = "Assets/Resources/Dialogue/";

const PROJECT = {
  speakers: [{ key: "SHERIFF", name: "Sheriff", colour: "#c8643c" }],
  ids: [
    { id: "sheriff_intro", paths: ["sheriff_intro.txt"] },
    { id: "D_Tutorial_Load", paths: ["D_Tutorial_Load.txt", "Tutorial Stage Dialogues/D_Tutorial_Load.txt"] },
    { id: "rematch", paths: ["Act1/rematch.txt"] }
  ],
  dialogueRefs: [
    { id: "sheriff_intro", file: "Assets/Configs/Stages/Stage1.asset", line: 20 },
    { id: "gone_file", file: "Assets/Scenes/Hub.unity", line: 900 }
  ],
  tagsSet: [
    { tag: "met_sheriff", file: ROOT + "sheriff_intro.txt", line: 4 },
    { tag: "cocky", file: ROOT + "Act1/rematch.txt", line: 9 }
  ],
  tagsRead: [
    { tag: "cocky", file: ROOT + "sheriff_intro.txt", line: 7, kind: "gate" },
    { tag: "cocky", file: "Assets/Configs/Stages/Stage2.asset", line: 31, kind: "requiredTags" },
    { tag: "never_anywhere", file: "Assets/Configs/Stages/Stage2.asset", line: 32, kind: "forbiddenTags" },
    { tag: "seen:rematch", file: "Assets/Configs/Stages/Stage2.asset", line: 33, kind: "requiredTags" },
    { tag: "seen:nobody", file: "Assets/Configs/Stages/Stage2.asset", line: 34, kind: "requiredTags" }
  ]
};

const check = (src, path) => validateProject(parseConversation(src), PROJECT, path);

test("a duplicate ID is an error on line 1 naming the other file", () => {
  const out = check("X: hi", "Tutorial Stage Dialogues/D_Tutorial_Load.txt");
  assert.equal(out.length, 1);
  assert.equal(out[0].sev, "err");
  assert.equal(out[0].line, 1);
  assert.match(out[0].msg, /<code>D_Tutorial_Load\.txt<\/code>/);
  assert.doesNotMatch(out[0].msg, /Tutorial Stage Dialogues/);
});

test("IDs match without case", () => {
  assert.equal(check("X: hi", "d_tutorial_load.txt").filter((i) => i.sev === "err").length, 1);
});

test("a unique ID raises nothing", () => {
  assert.deepEqual(check("X: hi", "sheriff_intro.txt"), []);
});

test("a seen: gate to a missing file warns on its line; an existing one is fine", () => {
  const out = check("X: hi\n> [seen:rematch] a -> END\n> [!seen:ghost] b -> END", "sheriff_intro.txt");
  assert.equal(out.length, 1);
  assert.equal(out[0].line, 3);
  assert.equal(out[0].sev, "warn");
  assert.match(out[0].msg, /names no dialogue file, so this option always shows/);
});

test("a gate set in another script is fine; one set nowhere warns", () => {
  const out = check("X: hi\n> [cocky] a -> END\n> [typo_tag] b -> END", "sheriff_intro.txt");
  assert.equal(out.length, 1);
  assert.equal(out[0].line, 3);
  assert.match(out[0].msg, /never set by <code>@tag<\/code> in any script, so this option can never appear/);
});

test("the open file's live @tags count, and its tags on disk do not", () => {
  // On disk sheriff_intro sets met_sheriff; the buffer no longer does.
  assert.equal(check("X: hi\n> [met_sheriff] a -> END", "sheriff_intro.txt").length, 1);
  assert.equal(check("X: hi\n> [met_sheriff] a -> END", "Act1/rematch.txt").length, 0);
  assert.equal(check("@tag fresh\nX: hi\n> [fresh] a -> END", "sheriff_intro.txt").length, 0);
});

test("validate leaves gates to the project check when asked", () => {
  const conv = parseConversation("X: hi\n> [cocky] a -> END");
  assert.equal(validate(conv, []).length, 1);
  assert.equal(validate(conv, [], true).length, 0);
});

test("projectIssues: dialogueIds with no file, and asset tags never set", () => {
  const out = projectIssues(PROJECT);
  assert.deepEqual(out.map((i) => [i.file, i.line, i.sev]), [
    ["Assets/Scenes/Hub.unity", 900, "err"],
    ["Assets/Configs/Stages/Stage2.asset", 32, "warn"],
    ["Assets/Configs/Stages/Stage2.asset", 34, "warn"]
  ]);
  assert.match(out[0].msg, /gone_file/);
});

test("an empty project raises nothing", () => {
  const empty = { speakers: [], ids: [], dialogueRefs: [], tagsSet: [], tagsRead: [] };
  assert.deepEqual(projectIssues(empty), []);
  assert.deepEqual(validateProject(parseConversation("X: hi"), empty, "a.txt"), []);
});
