/*
 * Tests for server.js, the local project mode server. Each test runs against a fresh
 * temp copy of fixtures/project, a minimal Unity project.
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { startServer, findProjectRoot } = require("../server.js");

const FIXTURE = path.join(__dirname, "fixtures", "project");
const DLG = "Assets/Resources/Dialogue";

async function withServer(fn, opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dialogue-desk-"));
  fs.cpSync(FIXTURE, root, { recursive: true });
  const s = await startServer({ projectRoot: root, port: 0, watch: !!opts.watch });
  const api = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${s.port}${url}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body && JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const file = (rel) => path.join(root, ...rel.split("/"));
  const read = (rel) => fs.readFileSync(file(rel), "utf8");
  try { await fn({ api, root, file, read, port: s.port }); } finally {
    await s.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function rawGet(port, urlPath, headers) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: urlPath, headers }, (res) => { res.resume(); resolve(res.statusCode); })
      .on("error", reject);
  });
}

async function until(check, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return false;
}

const files = (rows) => rows.map((r) => `${r.file}:${r.line}:${r.kind}`).sort();

test("ping names the app and the project root", () => withServer(async ({ api, root }) => {
  const { status, body } = await api("GET", "/api/ping");
  assert.equal(status, 200);
  assert.equal(body.app, "dialogue-desk");
  assert.equal(body.root, root);
  assert.ok(body.version);
}));

test("tree lists folders and .txt files with ids and mtimes, never .meta", () => withServer(async ({ api }) => {
  const { body } = await api("GET", "/api/tree");
  assert.deepEqual(body.folders, ["Chapter", "Other"]);
  assert.deepEqual(body.files.map((f) => f.path),
    ["Chapter/dupe.txt", "Chapter/outro.txt", "intro.txt", "lonely.txt", "Other/Dupe.txt"]);
  const outro = body.files.find((f) => f.path === "Chapter/outro.txt");
  assert.equal(outro.id, "outro");
  assert.equal(typeof outro.mtime, "number");
}));

test("file read returns text and mtime; missing is 404", () => withServer(async ({ api }) => {
  const { status, body } = await api("GET", "/api/file?path=Chapter/outro.txt");
  assert.equal(status, 200);
  assert.match(body.text, /^\{PLAYER\}: So long\./);
  assert.equal(typeof body.mtime, "number");
  assert.equal((await api("GET", "/api/file?path=nope.txt")).status, 404);
}));

test("unsafe paths are rejected", () => withServer(async ({ api }) => {
  for (const p of ["../../../Stage.asset", "../outside.txt", "Chapter/../../x.txt", "/etc/passwd.txt",
    "C:/x.txt", "Chapter\\outro.txt", "intro.txt.meta", "Chapter//outro.txt", ".hidden.txt"]) {
    const { status, body } = await api("GET", `/api/file?path=${encodeURIComponent(p)}`);
    assert.equal(status, 400, p);
    assert.ok(body.error, p);
  }
  assert.equal((await api("POST", "/api/file", { path: "../escape.txt" })).status, 400);
  assert.equal((await api("POST", "/api/folder", { path: "a/../../b" })).status, 400);
}));

test("save checks mtime: 200, then 409 stale with the disk text, then force", () => withServer(async ({ api, read, file }) => {
  const first = (await api("GET", "/api/file?path=intro.txt")).body;
  const saved = await api("PUT", "/api/file", { path: "intro.txt", text: "SHERIFF: One.\n", baseMtime: first.mtime });
  assert.equal(saved.status, 200);
  assert.equal(read(`${DLG}/intro.txt`), "SHERIFF: One.\n");

  fs.writeFileSync(file(`${DLG}/intro.txt`), "SHERIFF: Outside edit.\n");
  fs.utimesSync(file(`${DLG}/intro.txt`), new Date(), new Date(Date.now() + 5000));
  const stale = await api("PUT", "/api/file", { path: "intro.txt", text: "SHERIFF: Two.\n", baseMtime: saved.body.mtime });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, "stale");
  assert.equal(stale.body.text, "SHERIFF: Outside edit.\n");
  assert.equal(typeof stale.body.mtime, "number");

  const forced = await api("PUT", "/api/file", { path: "intro.txt", text: "SHERIFF: Two.\n", baseMtime: 0, force: true });
  assert.equal(forced.status, 200);
  assert.equal(read(`${DLG}/intro.txt`), "SHERIFF: Two.\n");
}));

test("save keeps CRLF endings, writes no BOM and leaves no temp file", () => withServer(async ({ api, file }) => {
  const abs = file(`${DLG}/lonely.txt`);
  fs.writeFileSync(abs, "\uFEFFSHERIFF: A.\r\nSHERIFF: B.\r\n");
  const { body } = await api("GET", "/api/file?path=lonely.txt");
  assert.equal(body.text, "SHERIFF: A.\nSHERIFF: B.\n");
  assert.equal((await api("PUT", "/api/file", { path: "lonely.txt", text: "\uFEFFSHERIFF: C.\nSHERIFF: D.\n", baseMtime: body.mtime })).status, 200);
  const bytes = fs.readFileSync(abs);
  assert.notEqual(bytes[0], 0xef);
  assert.equal(bytes.toString("utf8"), "SHERIFF: C.\r\nSHERIFF: D.\r\n");
  assert.deepEqual(fs.readdirSync(path.dirname(abs)).filter((n) => n.startsWith(".")), []);
}));

test("create writes LF and no .meta; a taken id is refused case-insensitively", () => withServer(async ({ api, file, read }) => {
  const made = await api("POST", "/api/file", { path: "Chapter/new_one.txt", text: "A: b\r\nC: d\r\n" });
  assert.equal(made.status, 201);
  assert.equal(made.body.path, "Chapter/new_one.txt");
  assert.equal(read(`${DLG}/Chapter/new_one.txt`), "A: b\nC: d\n");
  assert.equal(fs.existsSync(file(`${DLG}/Chapter/new_one.txt.meta`)), false);

  const taken = await api("POST", "/api/file", { path: "OUTRO.txt" });
  assert.equal(taken.status, 409);
  assert.deepEqual([taken.body.error, taken.body.path], ["id-taken", "Chapter/outro.txt"]);
  assert.equal((await api("POST", "/api/file", { path: "Missing/x.txt" })).status, 404);
  assert.equal((await api("POST", "/api/file", { path: "notes.md" })).status, 400);
}));

test("folders: create, refuse a non-empty delete, delete with its .meta", () => withServer(async ({ api, file }) => {
  assert.equal((await api("POST", "/api/folder", { path: "Act2" })).status, 201);
  assert.equal((await api("POST", "/api/folder", { path: "Act2" })).status, 409);
  assert.equal((await api("DELETE", "/api/folder?path=Act2")).status, 200);
  assert.equal(fs.existsSync(file(`${DLG}/Act2`)), false);

  const full = await api("DELETE", "/api/folder?path=Other");
  assert.equal(full.status, 409);
  assert.equal(full.body.error, "not-empty");

  await api("DELETE", "/api/file?path=Other/Dupe.txt");
  assert.equal((await api("DELETE", "/api/folder?path=Other")).status, 200);
  assert.equal(fs.existsSync(file(`${DLG}/Other.meta`)), false);
}));

test("folder move carries the folder's .meta and rewrites nothing", () => withServer(async ({ api, file }) => {
  const before = fs.readFileSync(file("Assets/Configs/Stage.asset"), "utf8");
  const moved = await api("POST", "/api/move", { from: "Chapter", to: "Other/Chapter", rewriteRefs: true });
  assert.equal(moved.status, 200);
  assert.deepEqual(moved.body, { path: "Other/Chapter", rewritten: [] });
  assert.ok(fs.existsSync(file(`${DLG}/Other/Chapter/outro.txt.meta`)));
  assert.ok(fs.existsSync(file(`${DLG}/Other/Chapter.meta`)));
  assert.equal(fs.existsSync(file(`${DLG}/Chapter.meta`)), false);
  assert.equal(fs.readFileSync(file("Assets/Configs/Stage.asset"), "utf8"), before);
  assert.equal((await api("POST", "/api/move", { from: "Other", to: "Other/Inside" })).status, 400);
}));

test("file move between folders keeps the id and its .meta", () => withServer(async ({ api, file }) => {
  const moved = await api("POST", "/api/move", { from: "intro.txt", to: "Chapter/intro.txt", rewriteRefs: false });
  assert.equal(moved.status, 200);
  assert.deepEqual(moved.body.rewritten, []);
  assert.ok(fs.existsSync(file(`${DLG}/Chapter/intro.txt.meta`)));
  assert.equal(fs.existsSync(file(`${DLG}/intro.txt.meta`)), false);
}));

test("rename lists references first, then rewrites them and carries the .meta", () => withServer(async ({ api, read, file }) => {
  const guid = read(`${DLG}/intro.txt.meta`);
  const asked = await api("POST", "/api/move", { from: "intro.txt", to: "opening.txt", rewriteRefs: false });
  assert.equal(asked.status, 409);
  assert.equal(asked.body.error, "refs");
  assert.deepEqual(files(asked.body.refs), [
    "Assets/Configs/Stage.asset:21:dialogueId",
    "Assets/Resources/Dialogue/Chapter/outro.txt:3:seen-gate",
    "Assets/Scenes/Hub.unity:15:seen-tag",
    "Assets/Scenes/Hub.unity:21:dialogueId",
    "Assets/Scenes/Hub.unity:29:dialogueId",
  ]);
  assert.ok(fs.existsSync(file(`${DLG}/intro.txt`)), "nothing moves on a 409");

  const done = await api("POST", "/api/move", { from: "intro.txt", to: "opening.txt", rewriteRefs: true });
  assert.equal(done.status, 200);
  assert.deepEqual(done.body.rewritten.sort(),
    ["Assets/Configs/Stage.asset", "Assets/Resources/Dialogue/Chapter/outro.txt", "Assets/Scenes/Hub.unity"]);
  assert.equal(read(`${DLG}/opening.txt.meta`), guid);
  assert.match(read("Assets/Configs/Stage.asset"), /^ {8}dialogueId: opening$/m);
  const hub = read("Assets/Scenes/Hub.unity");
  assert.match(hub, /^ {2}- seen:opening$/m);
  assert.match(hub, /^ {2}idleDialogueId: opening$/m);
  assert.match(hub, /^ {6}value: opening$/m);
  assert.doesNotMatch(hub, /intro/);
  assert.match(read(`${DLG}/Chapter/outro.txt`), /^> \[seen:opening\] Tip hat -> END$/m);
}));

test("rename rewrites seen: gates, flow lists and quoted entries exactly", () => withServer(async ({ api, read }) => {
  const done = await api("POST", "/api/move", { from: "Chapter/outro.txt", to: "Chapter/finale.txt", rewriteRefs: true });
  assert.equal(done.status, 200);
  const stage = read("Assets/Configs/Stage.asset");
  assert.match(stage, /requiredTags: \[met_sheriff, 'seen:finale'\]/);
  assert.match(stage, /^ {8}- seen:finale$/m);
  assert.match(read("Assets/Scenes/Hub.unity"), /^ {2}- dialogueId: finale$/m);
  assert.match(read(`${DLG}/intro.txt`), /^> \[seen:finale\] Back again\? -> END$/m);
}));

test("rename keeps CRLF in rewritten files", () => withServer(async ({ api, file, read }) => {
  const abs = file("Assets/Configs/Stage.asset");
  fs.writeFileSync(abs, fs.readFileSync(abs, "utf8").replace(/\n/g, "\r\n"));
  await api("POST", "/api/move", { from: "intro.txt", to: "opening.txt", rewriteRefs: true });
  const text = read("Assets/Configs/Stage.asset");
  assert.match(text, /dialogueId: opening\r\n/);
  assert.equal(text.split("\r\n").length - 1, text.split("\n").length - 1);
}));

test("rename to a taken id is refused", () => withServer(async ({ api }) => {
  const r = await api("POST", "/api/move", { from: "intro.txt", to: "Other/OUTRO.txt", rewriteRefs: true });
  assert.equal(r.status, 409);
  assert.deepEqual([r.body.error, r.body.path], ["id-taken", "Chapter/outro.txt"]);
}));

test("delete is blocked only by dialogueId refs, and removes the .meta", () => withServer(async ({ api, file }) => {
  const blocked = await api("DELETE", "/api/file?path=intro.txt");
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, "referenced");
  assert.ok(blocked.body.refs.length === 3 && blocked.body.refs.every((r) => r.kind === "dialogueId"));

  assert.equal((await api("DELETE", "/api/file?path=lonely.txt")).status, 200, "seen: gates don't block");
  assert.equal(fs.existsSync(file(`${DLG}/lonely.txt.meta`)), false);

  assert.equal((await api("DELETE", "/api/file?path=Other/Dupe.txt")).status, 200, "a twin still carries the id");
  assert.equal((await api("DELETE", "/api/file?path=Chapter/dupe.txt")).status, 409);
}));

test("refs lists every kind of reference to an id", () => withServer(async ({ api }) => {
  const { body } = await api("GET", "/api/refs?id=OUTRO");
  assert.deepEqual(files(body.refs), [
    "Assets/Configs/Stage.asset:18:seen-tag",
    "Assets/Configs/Stage.asset:20:seen-tag",
    "Assets/Resources/Dialogue/intro.txt:4:seen-gate",
    "Assets/Scenes/Hub.unity:18:dialogueId",
  ]);
  assert.equal(body.refs.find((r) => r.kind === "seen-gate").text, "> [seen:outro] Back again? -> END");
}));

test("project data: speakers, ids with duplicates, refs and tags", () => withServer(async ({ api }) => {
  const { body } = await api("GET", "/api/project");
  assert.deepEqual(body.speakers, [
    { key: "{PLAYER}", name: "You", colour: "#ffffff" },
    { key: "SHERIFF", name: "The Sheriff", colour: "#c81e1e" },
  ]);
  assert.deepEqual(body.ids.find((i) => i.id.toLowerCase() === "dupe").paths, ["Chapter/dupe.txt", "Other/Dupe.txt"]);
  assert.equal(body.ids.length, 4);
  assert.deepEqual(body.dialogueRefs.map((r) => `${r.id}@${r.file}:${r.line}`).sort(), [
    "dupe@Assets/Configs/Stage.asset:27",
    "intro@Assets/Configs/Stage.asset:21",
    "intro@Assets/Scenes/Hub.unity:21",
    "intro@Assets/Scenes/Hub.unity:29",
    "missing_one@Assets/Configs/Stage.asset:33",
    "outro@Assets/Scenes/Hub.unity:18",
  ]);
  assert.deepEqual(body.tagsSet.map((t) => `${t.tag}@${t.file}:${t.line}`).sort(), [
    "knows_secret@Assets/Resources/Dialogue/Chapter/outro.txt:2",
    "met_sheriff@Assets/Resources/Dialogue/intro.txt:2",
  ]);
  const read = body.tagsRead.map((t) => `${t.tag}|${t.kind}`).sort();
  assert.deepEqual(read, [
    "knows_secret|gate", "met_sheriff|requiredTags", "seen:intro|gate", "seen:intro|requiredTags",
    "seen:lonely|gate", "seen:outro|forbiddenTags", "seen:outro|gate", "seen:outro|requiredTags",
  ]);
  assert.ok(!read.some((t) => t.startsWith("debug_only")), "startingTags are not read");
}));

test("non-localhost Host or Origin is refused", () => withServer(async ({ port }) => {
  assert.equal(await rawGet(port, "/api/ping", { Host: "evil.example" }), 403);
  assert.equal(await rawGet(port, "/api/ping", { Host: "localhost.evil.example:80" }), 403);
  assert.equal(await rawGet(port, "/api/ping", { Host: `localhost:${port}`, Origin: "https://evil.example" }), 403);
  assert.equal(await rawGet(port, "/api/ping", { Host: `localhost:${port}`, Origin: "null" }), 403);
  assert.equal(await rawGet(port, "/api/ping", { Host: `localhost:${port}`, Origin: `http://localhost:${port}` }), 200);
  assert.equal(await rawGet(port, "/api/ping", { Host: `127.0.0.1:${port}` }), 200);
}));

test("serves the page and its scripts", () => withServer(async ({ port }) => {
  for (const p of ["/", "/dialogue-core.js", "/dialogue-manual.js"]) {
    const res = await fetch(`http://127.0.0.1:${port}${p}`);
    assert.equal(res.status, 200, p);
    assert.ok((await res.text()).length > 100, p);
  }
  assert.equal((await fetch(`http://127.0.0.1:${port}/server.js`)).status, 404);
}));

test("events report outside changes to scripts and to scanned assets", () => withServer(async ({ port, file }) => {
  let got = "";
  const req = http.get({ host: "127.0.0.1", port, path: "/api/events" }, (res) => {
    res.setEncoding("utf8");
    res.on("data", (d) => (got += d));
  });
  try {
    assert.ok(await until(() => got.includes(": connected")));
    fs.writeFileSync(file(`${DLG}/Chapter/outro.txt`), "{PLAYER}: Changed.\n");
    assert.ok(await until(() => /event: files\ndata: \{"paths":\["Chapter\/outro.txt"\],"tree":false\}/.test(got)), got);
    assert.ok(await until(() => got.includes("event: project")), got);

    got = "";
    fs.writeFileSync(file(`${DLG}/brand_new.txt`), "A: b\n");
    assert.ok(await until(() => /"tree":true/.test(got)), got);

    got = "";
    const stage = file("Assets/Configs/Stage.asset");
    fs.writeFileSync(stage, fs.readFileSync(stage, "utf8").replace("missing_one", "lonely"));
    assert.ok(await until(() => got.includes("event: project")), got);
  } finally { req.destroy(); }
}, { watch: true }));

test("project root is found by walking up to Assets/Resources/Dialogue", () => {
  const deep = path.join(FIXTURE, "Assets", "Configs");
  assert.equal(findProjectRoot([path.join(os.tmpdir(), "no-such-dir-xyz"), deep]), FIXTURE);
});
