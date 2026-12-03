/*
 * Tests for the script parser and validator in dialogue-core.js.
 * These pin down behaviour that must stay in step with the Unity C# parsers.
 *
 * Run with:  npm test
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const core = require("../dialogue-core.js");

const { parseEffects, parseConversation, validate, locateLine, speakerColon, isEffectTag } = core;

const CAST = [
  { key: "SHERIFF", colour: "#c8643c" },
  { key: "{PLAYER}", colour: "#e8e6e0" }
];

const messages = (issues) => issues.map((i) => i.msg);

// ---- the shipped example --------------------------------------------------

test("the example script has no warnings and no checks to report", () => {
  const src = fs.readFileSync(path.join(__dirname, "fixtures", "sheriff_intro.txt"), "utf8");
  const conv = parseConversation(src);
  assert.deepEqual(conv.warns, []);
  assert.deepEqual(validate(conv, CAST), []);
  assert.equal(conv.nodes.length, 6);
});

// ---- inline effects -------------------------------------------------------

test("effects count visible characters only, not markup", () => {
  const warns = [];
  const r = parseEffects("a<b>b</b>[shake]cd[/shake]", warns, 1);
  assert.equal(r.visible, 4);                                   // a, b, c, d
  assert.deepEqual(r.effects, [{ kind: "shake", amp: 1, first: 2, last: 3 }]);
  assert.deepEqual(warns, []);
});

test("a pause records the character index it sits before", () => {
  const r = parseEffects("ab[pause=0.4]cd", [], 1);
  assert.deepEqual(r.pauses, [{ index: 2, secs: 0.4 }]);
});

test("an escaped bracket is a literal character", () => {
  const r = parseEffects("\\[ok]", [], 1);
  assert.equal(r.text, "[ok]");
  assert.equal(r.visible, 4);
});

test("effect amplitude and speed multiplier are read", () => {
  const r = parseEffects("[wobble=1.4]ab[/wobble][speed=0.5]cd[/speed]", [], 1);
  assert.equal(r.effects[0].amp, 1.4);
  assert.deepEqual(r.speeds, [{ mul: 0.5, first: 2, last: 3 }]);
});

test("impact is a motion effect whose value is its starting intensity", () => {
  const warns = [];
  const r = parseEffects("[impact=3]BANG[/impact]", warns, 1);
  assert.deepEqual(warns, []);
  assert.deepEqual(r.effects, [{ kind: "impact", amp: 3, first: 0, last: 3 }]);
});

test("an unclosed effect is closed at the end of the line, with a warning", () => {
  const warns = [];
  const r = parseEffects("[shake]ab", warns, 7);
  assert.equal(r.effects[0].last, 1);
  assert.match(warns[0].msg, /Unclosed/);
  assert.equal(warns[0].line, 7);
});

test("an unknown effect tag is an error", () => {
  const warns = [];
  parseEffects("[explode]boom[/explode]", warns, 1);
  assert.equal(warns[0].sev, "err");
  assert.match(warns[0].msg, /Unknown effect tag/);
});

test("a closing tag that was never opened is reported", () => {
  const warns = [];
  parseEffects("hi[/shake]", warns, 1);
  assert.match(warns[0].msg, /never opened/);
});

test("speakerColon ignores colons inside rich-text tags", () => {
  assert.equal(speakerColon("SHERIFF: hi"), 7);
  assert.equal(speakerColon("<color=#c81e1e:x>SHERIFF</color>: hi"), 32);
  assert.equal(speakerColon("no speaker here"), -1);
});

test("isEffectTag matches the effect vocabulary, case-insensitively", () => {
  assert.ok(isEffectTag("shake"));
  assert.ok(isEffectTag("/Wave"));
  assert.ok(isEffectTag("pause=0.4"));
  assert.ok(!isEffectTag("met_sheriff"));
});

// ---- structure ------------------------------------------------------------

test("a script with no heading gets an implicit opening node", () => {
  const conv = parseConversation("A: hi");
  assert.equal(conv.nodes.length, 1);
  assert.equal(conv.nodes[0].label, "");
});

test("a line with no speaker is an error", () => {
  const conv = parseConversation("# a\njust words");
  assert.equal(conv.warns[0].sev, "err");
});

test("a duplicate node label is an error", () => {
  const conv = parseConversation("# a\nX: hi\n# A\nX: yo");
  assert.ok(messages(conv.warns).some((m) => /already exists/.test(m)));
});

test("a choice gate is told apart from an effect by vocabulary", () => {
  const conv = parseConversation("# a\n> [shake]hi[/shake]\n> [met] hello");
  const [effectChoice, gatedChoice] = conv.nodes[0].choices;
  assert.equal(effectChoice.gate, null);
  assert.equal(gatedChoice.gate, "met");
});

test("a timer needs a fallback target", () => {
  const conv = parseConversation("# a\n@timer 4\nX: hi");
  assert.equal(conv.warns[0].sev, "err");
});

test("an unknown perk is an error", () => {
  const conv = parseConversation("# a\n@perk Bogus");
  assert.ok(messages(conv.warns).some((m) => /not an EnemyPerk/.test(m)));
});

// ---- cross-node checks ----------------------------------------------------

test("a jump to a missing node is an error", () => {
  const issues = validate(parseConversation("# a\nX: hi\n-> nowhere"), []);
  assert.ok(messages(issues).some((m) => /not a node in this file/.test(m)));
});

test("a node nothing leads to is reported as unreachable", () => {
  const issues = validate(parseConversation("# a\nX: hi\n-> END\n# b\nX: lost"), []);
  assert.ok(messages(issues).some((m) => /cannot be reached/.test(m)));
});

test("a gate that no @tag sets is a warning", () => {
  const issues = validate(parseConversation("# a\nX: hi\n> [never] opt -> END"), []);
  assert.ok(messages(issues).some((m) => /never set by/.test(m)));
});

test("a tag named like a text effect is an error", () => {
  const issues = validate(parseConversation("# a\n@tag shake\nX: hi"), []);
  assert.ok(issues.some((i) => i.sev === "err" && /named after a text effect/.test(i.msg)));
});

test("a speaker missing from the cast is a warning, but {ENEMY} is always fine", () => {
  const conv = parseConversation("# a\nSTRANGER: hi\n{ENEMY}: yo");
  const issues = validate(conv, CAST);
  assert.equal(issues.length, 1);
  assert.match(issues[0].msg, /STRANGER/);
});

// ---- thoughts and staging (in-scene-dialogue-spec.md §3) -------------------

const steps = (src) => parseConversation(src).nodes[0].steps;

test("the spec's staged example parses cleanly, in file order", () => {
  const src = fs.readFileSync(path.join(__dirname, "fixtures", "staged_example.txt"), "utf8");
  const conv = parseConversation(src);
  assert.deepEqual(conv.warns, []);
  assert.deepEqual(conv.nodes[0].steps.map((s) => s.op || (s.thought ? "~" : s.who)),
    ["{PLAYER}", "~", "enter", "pose", "SHERIFF", "move", "{PLAYER}", "face", "SHERIFF", "face", "pose"]);
  assert.equal(conv.nodes[0].lines.length, 5);
});

test("a thought is a {PLAYER} line marked as a thought, with effects", () => {
  const [s] = steps("~ Too [shake]quiet[/shake].");
  assert.equal(s.who, "{PLAYER}");
  assert.equal(s.thought, true);
  assert.equal(s.t.effects[0].kind, "shake");
});

test("an empty thought warns but still takes a press", () => {
  const conv = parseConversation("~");
  assert.equal(conv.nodes[0].steps.length, 1);
  assert.match(conv.warns[0].msg, /empty thought/);
});

test("staging commands read their actor, mark, side and pose", () => {
  const [move, enter, face, pose, flash] =
    steps("@move SHERIFF to center\n@enter {ENEMY} FROM Right to home\n@face X left\n@pose X bark\n@pose X shoot flash");
  assert.deepEqual([move.op, move.actor, move.mark, move.blocks], ["move", "SHERIFF", "center", true]);
  assert.deepEqual([enter.op, enter.actor, enter.side, enter.mark], ["enter", "{ENEMY}", "right", "home"]);
  assert.deepEqual([face.op, face.side], ["face", "left"]);
  assert.deepEqual([pose.pose, pose.flash], ["bark", false]);
  assert.deepEqual([flash.pose, flash.flash], ["shoot", true]);
});

test("@exit reads its actor and side, and takes &", () => {
  const [a, b] = steps("@exit SHERIFF to Right\n@exit X to left &");
  assert.deepEqual([a.op, a.actor, a.side, a.mark, a.blocks], ["exit", "SHERIFF", "right", null, true]);
  assert.deepEqual([b.side, b.blocks], ["left", false]);
});

test("@wait reads its seconds in order with the lines, and names no actor", () => {
  const conv = parseConversation("SHERIFF: One.\n@wait 1.5\n@wait 0\nSHERIFF: Two.");
  const [, a, b] = conv.nodes[0].steps;
  assert.deepEqual([a.op, a.seconds, b.seconds], ["wait", 1.5, 0]);
  assert.equal(conv.nodes[0].lines.length, 2);
  assert.deepEqual(validate(conv, CAST), []);
});

test("a malformed @wait is dropped as an error", () => {
  for (const bad of ["@wait", "@wait -1", "@wait soon", "@wait 0.5s"]) {
    const conv = parseConversation(bad);
    assert.equal(conv.nodes[0].steps.length, 0, bad);
    assert.equal(conv.warns[0].sev, "err", bad);
  }
});

test("a trailing & stops a walk blocking, written apart or attached", () => {
  const [a, b] = steps("@move X to left &\n@enter X from left to right&");
  assert.equal(a.blocks, false);
  assert.equal(b.blocks, false);
});

test("& on @face or @pose is ignored with a warning", () => {
  const conv = parseConversation("@face X left &");
  assert.equal(conv.nodes[0].steps[0].blocks, true);
  assert.match(conv.warns[0].msg, /only applies to @move, @enter and @exit/);
});

test("malformed staging is dropped as an error", () => {
  for (const bad of ["@move X center", "@enter X to center", "@enter X from up to center",
                     "@face X", "@face X north", "@pose X", "@pose X flash", "@pose X bark loud",
                     "@move X & to center", "@move", "@exit X", "@exit X left", "@exit X to up"]) {
    const conv = parseConversation(bad);
    assert.equal(conv.nodes[0].steps.length, 0, bad);
    assert.equal(conv.warns[0].sev, "err", bad);
  }
});

test("staging names are checked against the cast, once per name", () => {
  const issues = validate(parseConversation("@move STRANGER to left\nSTRANGER: hi\n@move {ENEMY} to home"), CAST);
  assert.equal(issues.length, 1);
  assert.match(issues[0].msg, /@move/);
});

test("a node holding only staging is not a stub", () => {
  const issues = validate(parseConversation("# a\nX: hi\n# b\n@face X left"), []);
  assert.ok(!messages(issues).some((m) => /falls straight through/.test(m)));
});

test("an @enter on only some branches is a warning", () => {
  const branchy = "# a\nX: hi\n> go -> b\n> stay -> c\n# b\n@enter X from left to center\n-> END\n# c\nX: bye\n-> END";
  assert.ok(messages(validate(parseConversation(branchy), [])).some((m) => /some branches/.test(m)));
  const always = "# a\n@enter X from left to center\nX: hi\n> go -> b\n# b\n-> END";
  assert.ok(!messages(validate(parseConversation(always), [])).some((m) => /some branches/.test(m)));
});

test("play-from-line starts on the step under the cursor, staging included", () => {
  const conv = parseConversation("# a\nX: one\n@face X left\nX: two\n> pick -> END");
  assert.deepEqual(locateLine(conv, 3), { node: 0, step: 1, atChoices: false });
  assert.deepEqual(locateLine(conv, 5), { node: 0, step: 2, atChoices: true });
});

test("issues come back sorted by line", () => {
  const issues = validate(parseConversation("# a\nX: hi\n-> nowhere\n# b\nX: lost"), []);
  const lines = issues.map((i) => i.line);
  assert.deepEqual(lines, [...lines].sort((x, y) => x - y));
});

test("@blackout and @clear_blackout are file-wide and open no node", () => {
  const conv = parseConversation("@blackout\n# a\nSHERIFF: hi\n-> END\n");
  assert.equal(conv.backdrop, "black");
  assert.equal(conv.nodes.length, 1);
  assert.equal(conv.warns.length, 0);
  assert.equal(parseConversation("@clear_blackout\nSHERIFF: hi\n").backdrop, "clear");
});

test("[small] is a known style, not a motion effect", () => {
  const warns = [];
  const t = parseEffects("a [small]bc[/small] d", warns, 1);
  assert.equal(warns.length, 0);
  assert.equal(t.effects.length, 0);
  assert.deepEqual(t.styles.map((s) => s.small), [false, false, true, true, false, false]);
});
