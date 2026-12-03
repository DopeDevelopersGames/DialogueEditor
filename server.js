// Dialogue Desk local server: serves the page and owns all disk access to the project's
// dialogue files. Spec: TenPaces Docs/dialogue-editor-local-spec.md. Node built-ins only (SEA).
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const vm = require("node:vm");
const { spawn } = require("node:child_process");
const { parseArgs } = require("node:util");

const APP = "dialogue-desk";
const VERSION = "1.0.0";
const DEFAULT_PORT = 5170;
const DIALOGUE_DIR = "Assets/Resources/Dialogue";
const SCAN_EXT = /\.(asset|prefab|unity)$/i;
// Fields the game reads as dialogue IDs (DialogueStep, HubCharacter). Stale fields like preDialogueId don't count.
const DIALOGUE_KEYS = new Set(["dialogueId", "idleDialogueId"]);
const MAX_SCAN_BYTES = 20 * 1024 * 1024;
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const DEBOUNCE_MS = 150;
const STATIC = {
  "/": ["dialogue-editor.html", "text/html"],
  "/dialogue-editor.html": ["dialogue-editor.html", "text/html"],
  "/dialogue-core.js": ["dialogue-core.js", "text/javascript"],
  "/dialogue-manual.js": ["dialogue-manual.js", "text/javascript"],
};

let sea = null;
try {
  const m = require("node:sea");
  if (m.isSea()) sea = m;
} catch { /* node:sea is missing before Node 20.12 */ }

function readStatic(name) {
  return sea ? sea.getAsset(name, "utf8") : fs.readFileSync(path.join(__dirname, name), "utf8");
}

// A SEA's require() only loads built-ins, so the core runs through vm instead.
function loadCore() {
  const module = { exports: {} };
  const wrapped = `(function (module, exports) {${readStatic("dialogue-core.js")}\n})`;
  vm.runInThisContext(wrapped, { filename: "dialogue-core.js" })(module, module.exports);
  return module.exports;
}

class HttpError extends Error {
  constructor(status, error, message, extra) {
    super(message);
    Object.assign(this, { status, error, extra });
  }
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const idOf = (rel) => rel.slice(rel.lastIndexOf("/") + 1).replace(/\.txt$/i, "");
const toLf = (text) => text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
const readText = (abs) => fs.readFileSync(abs, "utf8").replace(/^﻿/, "");
const statOrNull = (abs) => { try { return fs.statSync(abs); } catch { return null; } };

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Windows refuses a rename while another process (Unity, an editor) briefly holds the file.
function renameRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try { return fs.renameSync(from, to); } catch (e) {
      if (attempt >= 10 || !["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      sleepSync(50);
    }
  }
}

// A leading dot keeps the temp file out of Unity's import.
function writeAtomic(abs, text) {
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text, "utf8");
  try { renameRetry(tmp, abs); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}

// Converts the page's text to the line endings the file already uses (majority wins).
function matchEndings(text, existing) {
  const lf = toLf(text);
  const crlf = (existing.match(/\r\n/g) || []).length;
  const all = (existing.match(/\n/g) || []).length;
  return crlf * 2 > all ? lf.replace(/\n/g, "\r\n") : lf;
}

function unquote(raw) {
  if (raw.length > 1 && raw[0] === "'" && raw.endsWith("'")) return raw.slice(1, -1).replace(/''/g, "'");
  if (raw.length > 1 && raw[0] === '"' && raw.endsWith('"')) {
    try { return JSON.parse(raw); } catch { return raw.slice(1, -1); }
  }
  return raw;
}

function colourHex(raw) {
  const ch = (k) => {
    const m = new RegExp(`\\b${k}:\\s*([-\\d.eE]+)`).exec(raw);
    const v = m ? Math.min(1, Math.max(0, parseFloat(m[1]) || 0)) : 1;
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return "#" + ch("r") + ch("g") + ch("b");
}

// SpeakerCatalogue `entries:` list: `- key:` opens an entry, its fields sit two spaces deeper.
function readSpeakers(lines, from) {
  const speakers = [];
  let i = from + 1;
  while (i < lines.length && !/^\s*entries:/.test(lines[i])) {
    if (lines[i].startsWith("---")) return speakers;
    i++;
  }
  if (i >= lines.length) return speakers;
  const indent = /^\s*/.exec(lines[i])[0].length;
  let cur = null;
  for (i++; i < lines.length; i++) {
    const m = /^(\s*)(- )?(\w+):[ \t]*(.*?)\s*$/.exec(lines[i]);
    if (!m) { if (/^\S/.test(lines[i])) break; continue; }
    const ind = m[1].length;
    if (ind < indent || (ind === indent && !m[2])) break;
    if (m[2] && ind === indent) speakers.push(cur = { key: "", name: "", colour: "#ffffff" });
    if (!cur) continue;
    if (m[3] === "key") cur.key = unquote(m[4]);
    else if (m[3] === "displayName") cur.name = unquote(m[4]);
    else if (m[3] === "nameColour") cur.colour = colourHex(m[4]);
  }
  for (const s of speakers) if (!s.name) s.name = s.key;
  return speakers.filter((s) => s.key);
}

/* Reads dialogue references, tag lists and the speaker catalogue from a Unity text asset.
   Every value keeps its exact span (line, start, end) so a rename can rewrite just that token. */
function scanAsset(text) {
  if (!text.startsWith("%YAML")) return null;
  if (!/ialogueId|Tags|SpeakerCatalogue/.test(text)) return null;
  const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
  const out = { refs: [], tags: [], speakers: null };
  const scalarAt = (i, start) => {
    const raw = lines[i].slice(start).trimEnd();
    if (!raw) return null;
    return { line: i + 1, start, end: start + raw.length, raw, quote: /^['"]/.test(raw) ? raw[0] : null,
      value: unquote(raw), text: lines[i].trim() };
  };

  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*(?:- )?)(\w+):[ \t]*/.exec(lines[i]);
    if (!m) continue;
    const key = m[2], valStart = m[0].length;

    if (key === "propertyPath") {
      // A prefab override in a scene: the value sits on the next line.
      const prop = lines[i].slice(valStart).trim();
      const vm2 = /^\s*value:[ \t]*/.exec(lines[i + 1] || "");
      const v = vm2 && scalarAt(i + 1, vm2[0].length);
      if (!v || !v.value) continue;
      if (DIALOGUE_KEYS.has(prop.slice(prop.lastIndexOf(".") + 1))) out.refs.push(v);
      const t = /(?:^|\.)(requiredTags|forbiddenTags)\.Array\.data\[\d+\]$/.exec(prop);
      if (t) out.tags.push({ ...v, kind: t[1] });
    } else if (DIALOGUE_KEYS.has(key)) {
      const v = scalarAt(i, valStart);
      if (v && v.value) out.refs.push(v);
    } else if (key === "requiredTags" || key === "forbiddenTags") {
      const rest = lines[i].slice(valStart).trimEnd();
      if (rest.startsWith("[")) {
        let pos = valStart + 1;
        const close = rest.lastIndexOf("]");
        for (const part of rest.slice(1, close < 0 ? rest.length : close).split(",")) {
          const raw = part.trim(), lead = part.length - part.trimStart().length;
          if (raw) out.tags.push({ line: i + 1, start: pos + lead, end: pos + lead + raw.length, raw,
            quote: /^['"]/.test(raw) ? raw[0] : null, value: unquote(raw), text: lines[i].trim(), kind: key });
          pos += part.length + 1;
        }
      } else if (!rest) {
        const keyCol = m[1].length;
        for (let j = i + 1; j < lines.length; j++) {
          const im = /^(\s*)- [ \t]*/.exec(lines[j]);
          if (!im || im[1].length < keyCol) break;
          const v = scalarAt(j, im[0].length);
          if (v && v.value) out.tags.push({ ...v, kind: key });
        }
      }
    } else if (key === "m_EditorClassIdentifier" && /(^|::)SpeakerCatalogue$/.test(lines[i].slice(valStart).trim())) {
      out.speakers = (out.speakers || []).concat(readSpeakers(lines, i));
    }
  }
  return out;
}

function createApp(projectRoot) {
  const core = loadCore();
  const assetsRoot = path.join(projectRoot, "Assets");
  const dialogueRoot = path.join(projectRoot, DIALOGUE_DIR);
  const cache = new Map();
  const clients = new Set();
  let watcher = null;

  const projRel = (abs) => path.relative(projectRoot, abs).split(path.sep).join("/");

  function safePath(rel, kind) {
    const bad = (msg) => new HttpError(400, "bad-path", msg);
    if (typeof rel !== "string" || !rel) throw bad("A path is required.");
    if (/[\\\0]/.test(rel) || rel.startsWith("/") || /^[a-zA-Z]:/.test(rel)) throw bad("Paths are relative and use /.");
    for (const part of rel.split("/")) {
      if (!part || part === "." || part === "..") throw bad("Path segments may not be empty, . or ..");
      if (/[<>:"|?*]/.test(part) || /^\.|[.\s~]$/.test(part)) throw bad(`"${part}" is not a usable name.`);
    }
    if (kind === "file" && !/\.txt$/i.test(rel)) throw new HttpError(400, "not-txt", "Only .txt files.");
    const abs = path.resolve(dialogueRoot, ...rel.split("/"));
    const inside = path.relative(dialogueRoot, abs);
    if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) throw bad("Path leaves the dialogue folder.");
    return abs;
  }

  function requireParent(abs) {
    const st = statOrNull(path.dirname(abs));
    if (!st || !st.isDirectory()) throw new HttpError(404, "not-found", "The parent folder does not exist.");
  }

  function listTree() {
    const folders = [], files = [];
    (function walk(dir, rel) {
      const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const e of entries) {
        if (e.name.startsWith(".") || e.name.endsWith("~")) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) { folders.push(r); walk(abs, r); }
        else if (e.isFile() && /\.txt$/i.test(e.name)) files.push({ path: r, id: idOf(r), mtime: fs.statSync(abs).mtimeMs });
      }
    })(dialogueRoot, "");
    return { folders, files };
  }

  function assetFiles() {
    const out = [];
    (function walk(dir) {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.name.startsWith(".") || e.name.endsWith("~")) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile() && SCAN_EXT.test(e.name)) out.push(abs);
      }
    })(assetsRoot);
    return out.sort();
  }

  // One scan per file version; `sig` lets the watcher tell whether a change matters.
  function scanned(abs, scan) {
    const st = statOrNull(abs);
    if (!st || !st.isFile()) { cache.delete(abs); return null; }
    const hit = cache.get(abs);
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.data;
    const data = st.size > MAX_SCAN_BYTES ? null : scan(readText(abs));
    cache.set(abs, { mtime: st.mtimeMs, size: st.size, data, sig: JSON.stringify(data) });
    return data;
  }

  function scanScript(text) {
    const lines = text.split("\n").map((l) => l.replace(/\r$/, ""));
    const tags = [], gates = [];
    lines.forEach((raw, i) => {
      const t = raw.trim();
      if (t[0] !== "@") return;
      const rest = t.slice(1).trim(), sp = rest.indexOf(" ");
      if (sp > 0 && rest.slice(0, sp).toLowerCase() === "tag" && rest.slice(sp + 1).trim())
        tags.push({ tag: rest.slice(sp + 1).trim(), line: i + 1 });
    });
    for (const nd of core.parseConversation(text).nodes) {
      for (const c of nd.choices) {
        if (!c.gate) continue;
        const raw = lines[c.line - 1];
        const start = raw.indexOf(c.gate, raw.indexOf("[") + 1);
        gates.push({ tag: c.gate, neg: c.neg, line: c.line, start, end: start + c.gate.length, raw: c.gate,
          quote: null, value: c.gate, text: raw.trim() });
      }
    }
    return { tags, gates };
  }

  function scripts(tree) {
    return tree.files.map((f) => {
      const abs = path.join(dialogueRoot, ...f.path.split("/"));
      return { abs, file: projRel(abs), data: scanned(abs, scanScript) || { tags: [], gates: [] } };
    });
  }

  function assets() {
    return assetFiles().map((abs) => ({ abs, file: projRel(abs), data: scanned(abs, scanAsset) })).filter((a) => a.data);
  }

  function project() {
    const tree = listTree();
    const ids = new Map();
    for (const f of tree.files) {
      const k = f.id.toLowerCase();
      if (!ids.has(k)) ids.set(k, { id: f.id, paths: [] });
      ids.get(k).paths.push(f.path);
    }
    const out = { speakers: [], ids: [...ids.values()], dialogueRefs: [], tagsSet: [], tagsRead: [] };
    for (const s of scripts(tree)) {
      for (const t of s.data.tags) out.tagsSet.push({ tag: t.tag, file: s.file, line: t.line });
      for (const g of s.data.gates) out.tagsRead.push({ tag: g.tag, file: s.file, line: g.line, kind: "gate" });
    }
    for (const a of assets()) {
      for (const r of a.data.refs) out.dialogueRefs.push({ id: r.value, file: a.file, line: r.line });
      for (const t of a.data.tags) out.tagsRead.push({ tag: t.value, file: a.file, line: t.line, kind: t.kind });
      if (a.data.speakers) out.speakers.push(...a.data.speakers);
    }
    return out;
  }

  // Internal refs carry their file's absolute path and the token span; `publicRef` strips both.
  function findRefs(id, tree = listTree()) {
    const seen = core.SEEN_PREFIX + id.toLowerCase();
    const refs = [];
    for (const s of scripts(tree))
      for (const g of s.data.gates)
        if (g.tag.toLowerCase() === seen) refs.push({ ...g, abs: s.abs, file: s.file, kind: "seen-gate" });
    for (const a of assets()) {
      for (const r of a.data.refs) if (same(r.value, id)) refs.push({ ...r, abs: a.abs, file: a.file, kind: "dialogueId" });
      for (const t of a.data.tags) if (t.value.toLowerCase() === seen) refs.push({ ...t, abs: a.abs, file: a.file, kind: "seen-tag" });
    }
    return refs;
  }

  const publicRef = (r) => ({ file: r.file, line: r.line, kind: r.kind, text: r.text });

  // Replaces each ref's exact token, right to left per line; line endings stay as they were.
  function rewrite(refs, newId) {
    const byFile = new Map();
    for (const r of refs) {
      if (!byFile.has(r.abs)) byFile.set(r.abs, []);
      byFile.get(r.abs).push(r);
    }
    const changed = [];
    for (const [abs, list] of byFile) {
      const lines = readText(abs).split("\n");
      let dirty = false;
      for (const r of list.sort((a, b) => b.line - a.line || b.start - a.start)) {
        const line = lines[r.line - 1];
        if (line === undefined || line.slice(r.start, r.end) !== r.raw) continue;
        let value = r.kind === "dialogueId" ? newId : r.value.slice(0, core.SEEN_PREFIX.length) + newId;
        if (r.quote === "'") value = `'${value.replace(/'/g, "''")}'`;
        else if (r.quote === '"') value = JSON.stringify(value);
        lines[r.line - 1] = line.slice(0, r.start) + value + line.slice(r.end);
        dirty = true;
      }
      if (dirty) { writeAtomic(abs, lines.join("\n")); changed.push(projRel(abs)); }
    }
    return changed;
  }

  function moveMeta(fromAbs, toAbs) {
    if (statOrNull(fromAbs + ".meta")) renameRetry(fromAbs + ".meta", toAbs + ".meta");
  }

  const routes = {
    "GET /api/ping": () => [200, { app: APP, version: VERSION, root: projectRoot }],

    "GET /api/tree": () => [200, listTree()],

    "GET /api/file": (q) => {
      const abs = safePath(q.path, "file");
      const st = statOrNull(abs);
      if (!st || !st.isFile()) throw new HttpError(404, "not-found", "No such file.");
      return [200, { path: q.path, text: toLf(readText(abs)), mtime: st.mtimeMs }];
    },

    "PUT /api/file": (q, b) => {
      const abs = safePath(b.path, "file");
      if (typeof b.text !== "string") throw new HttpError(400, "bad-request", "text is required.");
      const st = statOrNull(abs);
      if (!st || !st.isFile()) throw new HttpError(404, "not-found", "No such file. Create it with POST.");
      const existing = readText(abs);
      if (!b.force && st.mtimeMs !== b.baseMtime)
        throw new HttpError(409, "stale", "The file changed on disk.", { mtime: st.mtimeMs, text: toLf(existing) });
      writeAtomic(abs, matchEndings(b.text, existing));
      return [200, { mtime: fs.statSync(abs).mtimeMs }];
    },

    "POST /api/file": (q, b) => {
      const abs = safePath(b.path, "file");
      const taken = listTree().files.find((f) => same(f.id, idOf(b.path)));
      if (taken) throw new HttpError(409, "id-taken", `The ID ${taken.id} is taken.`, { path: taken.path });
      requireParent(abs);
      writeAtomic(abs, toLf(typeof b.text === "string" ? b.text : ""));
      return [201, { path: b.path, mtime: fs.statSync(abs).mtimeMs }];
    },

    "DELETE /api/file": (q) => {
      const abs = safePath(q.path, "file");
      if (!statOrNull(abs)) throw new HttpError(404, "not-found", "No such file.");
      const tree = listTree();
      const id = idOf(q.path);
      // While another copy carries the same ID, the references still resolve to it.
      const twin = tree.files.some((f) => f.path !== q.path && same(f.id, id));
      const refs = twin ? [] : findRefs(id, tree).filter((r) => r.kind === "dialogueId");
      if (refs.length) throw new HttpError(409, "referenced", "Configs or scenes use this dialogue.", { refs: refs.map(publicRef) });
      fs.rmSync(abs);
      fs.rmSync(abs + ".meta", { force: true });
      return [200, {}];
    },

    "POST /api/move": (q, b) => {
      const fromAbs = safePath(b.from, "any");
      const toAbs = safePath(b.to, "any");
      const st = statOrNull(fromAbs);
      if (!st) throw new HttpError(404, "not-found", "Nothing to move.");
      if (b.from === b.to) return [200, { path: b.to, rewritten: [] }];
      const toSt = statOrNull(toAbs);
      const caseOnly = same(fromAbs, toAbs) && toSt && toSt.ino === st.ino;
      requireParent(toAbs);

      if (st.isDirectory()) {
        if (toSt && !caseOnly) throw new HttpError(409, "exists", "A file or folder of that name exists.", { path: b.to });
        if (b.to.toLowerCase().startsWith(b.from.toLowerCase() + "/"))
          throw new HttpError(400, "bad-path", "A folder cannot move into itself.");
        renameRetry(fromAbs, toAbs);
        moveMeta(fromAbs, toAbs);
        return [200, { path: b.to, rewritten: [] }];
      }

      safePath(b.from, "file");
      safePath(b.to, "file");
      const tree = listTree();
      const oldId = idOf(b.from), newId = idOf(b.to);
      const clash = !same(oldId, newId) && tree.files.find((f) => f.path !== b.from && same(f.id, newId));
      if (clash) throw new HttpError(409, "id-taken", `The ID ${clash.id} is taken.`, { path: clash.path });
      if (toSt && !caseOnly) throw new HttpError(409, "id-taken", "A file of that name exists.", { path: b.to });

      const refs = oldId === newId ? [] : findRefs(oldId, tree);
      if (refs.length && !b.rewriteRefs) throw new HttpError(409, "refs", "Other files refer to this ID.", { refs: refs.map(publicRef) });
      renameRetry(fromAbs, toAbs);
      moveMeta(fromAbs, toAbs);
      for (const r of refs) if (r.abs === fromAbs) r.abs = toAbs;
      return [200, { path: b.to, rewritten: rewrite(refs, newId) }];
    },

    "POST /api/folder": (q, b) => {
      const abs = safePath(b.path, "folder");
      if (statOrNull(abs)) throw new HttpError(409, "exists", "That name is taken.", { path: b.path });
      requireParent(abs);
      fs.mkdirSync(abs);
      return [201, { path: b.path }];
    },

    "DELETE /api/folder": (q) => {
      const abs = safePath(q.path, "folder");
      const st = statOrNull(abs);
      if (!st || !st.isDirectory()) throw new HttpError(404, "not-found", "No such folder.");
      if (fs.readdirSync(abs).length) throw new HttpError(409, "not-empty", "The folder is not empty.");
      fs.rmdirSync(abs);
      fs.rmSync(abs + ".meta", { force: true });
      return [200, {}];
    },

    "GET /api/refs": (q) => {
      if (!q.id) throw new HttpError(400, "bad-request", "id is required.");
      return [200, { refs: findRefs(q.id).map(publicRef) }];
    },

    "GET /api/project": () => [200, project()],
  };

  function broadcast(event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(msg);
  }

  function openEvents(req, res) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write(": connected\n\n");
    clients.add(res);
    req.on("close", () => clients.delete(res));
  }

  // One recursive watch on Assets covers the dialogue files and every scanned asset.
  function watch() {
    const prefix = DIALOGUE_DIR.slice("Assets/".length) + "/";
    const treeSig = () => { const t = listTree(); return JSON.stringify([t.folders, t.files.map((f) => f.path)]); };
    let lastTree = treeSig();
    let pending = new Set(), unknown = false, timer = null;

    const flush = () => {
      const names = [...pending];
      pending = new Set();
      const all = unknown;
      unknown = false;
      const sig = treeSig();
      const tree = sig !== lastTree;
      lastTree = sig;
      const paths = names.filter((n) => n.startsWith(prefix) && /\.txt$/i.test(n)).map((n) => n.slice(prefix.length));
      if (paths.length || tree || all) broadcast("files", { paths, tree: tree || all });

      let changed = all || paths.length > 0 || tree;
      const sigOf = (abs) => (cache.has(abs) ? cache.get(abs).sig : "null");
      for (const n of names) {
        if (!SCAN_EXT.test(n)) continue;
        const abs = path.join(assetsRoot, ...n.split("/"));
        const before = sigOf(abs);
        scanned(abs, scanAsset);
        if (sigOf(abs) !== before) changed = true;
      }
      if (changed) broadcast("project", {});
    };

    watcher = fs.watch(assetsRoot, { recursive: true }, (type, name) => {
      if (name == null) unknown = true;
      else pending.add(String(name).split(path.sep).join("/"));
      clearTimeout(timer);
      timer = setTimeout(() => {
        try { flush(); } catch (e) { console.error("Watcher:", e.message); }
      }, DEBOUNCE_MS);
    });
    watcher.on("error", (e) => console.error("Watcher:", e.message));
  }

  function isLocalHost(host) {
    try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(`http://${host}`).hostname); } catch { return false; }
  }

  function localOnly(req) {
    if (!req.headers.host || !isLocalHost(req.headers.host)) return false;
    const origin = req.headers.origin;
    if (origin === undefined) return true;
    try {
      const u = new URL(origin);
      return u.protocol === "http:" && isLocalHost(u.host);
    } catch { return false; }
  }

  function readJson(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on("data", (c) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) { reject(new HttpError(413, "too-large", "Request too large.")); req.destroy(); }
        else chunks.push(c);
      });
      req.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if (!text) return resolve({});
        try { resolve(JSON.parse(text)); } catch { reject(new HttpError(400, "bad-json", "The body is not JSON.")); }
      });
      req.on("error", reject);
    });
  }

  function send(res, status, body, type = "application/json") {
    const data = type === "application/json" ? JSON.stringify(body) : body;
    res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
    res.end(data);
  }

  async function handle(req, res) {
    try {
      if (!localOnly(req)) throw new HttpError(403, "forbidden", "Only pages on localhost may use this server.");
      const url = new URL(req.url, "http://localhost");
      if (req.method === "GET" && url.pathname === "/api/events") return openEvents(req, res);
      if (req.method === "GET" && STATIC[url.pathname]) {
        const [name, type] = STATIC[url.pathname];
        return send(res, 200, readStatic(name), type);
      }
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new HttpError(404, "not-found", "No such endpoint.");
      const body = req.method === "PUT" || req.method === "POST" ? await readJson(req) : {};
      const [status, payload] = route(Object.fromEntries(url.searchParams), body || {});
      send(res, status, payload);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.error, message: e.message, ...e.extra });
      console.error(e);
      send(res, 500, { error: "server", message: e.message });
    }
  }

  function close() {
    if (watcher) watcher.close();
    for (const res of clients) res.end();
    clients.clear();
  }

  return { handle, watch, close, project };
}

// Resolves once listening; the caller owns the EADDRINUSE case.
function startServer({ projectRoot, port = DEFAULT_PORT, watch = true }) {
  const app = createApp(projectRoot);
  const server = http.createServer(app.handle);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      if (watch) app.watch();
      resolve({
        server,
        app,
        port: server.address().port,
        close: () => new Promise((done) => { app.close(); server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}

function findProjectRoot(starts) {
  for (const start of starts) {
    for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
      if (statOrNull(path.join(dir, DIALOGUE_DIR))?.isDirectory()) return dir;
      if (path.dirname(dir) === dir) break;
    }
  }
  return null;
}

function openBrowser(url) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
  const child = spawn(cmd, args, { detached: true, stdio: "ignore" });
  child.on("error", () => console.log(`Open ${url} in your browser.`));
  child.unref();
}

function pingExisting(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port, path: "/api/ping", timeout: 2000 }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => { try { resolve(JSON.parse(text)); } catch { resolve(null); } });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
  });
}

// A double-clicked exe's window would close before the message could be read.
function fatal(message) {
  console.error(message);
  if (!sea || !process.stdin.isTTY) process.exit(1);
  console.error("Press Enter to close.");
  process.stdin.resume();
  process.stdin.once("data", () => process.exit(1));
}

async function main() {
  let args;
  try {
    args = parseArgs({ options: { project: { type: "string" }, port: { type: "string" }, "no-open": { type: "boolean" } } }).values;
  } catch (e) {
    return fatal(`${e.message}\nUsage: DialogueEditor [--project <path>] [--port <n>] [--no-open]`);
  }
  const port = args.port ? Number(args.port) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fatal(`--port ${args.port} is not a port number.`);

  const starts = args.project ? [args.project] : sea ? [path.dirname(process.execPath)] : [process.cwd(), __dirname];
  const projectRoot = findProjectRoot(starts);
  if (!projectRoot) return fatal(`No folder containing ${DIALOGUE_DIR} found from ${starts.join(" or ")}. Use --project <path>.`);

  const url = `http://localhost:${port}/`;
  try {
    await startServer({ projectRoot, port });
  } catch (e) {
    if (e.code !== "EADDRINUSE") return fatal(e.message);
    const other = await pingExisting(port);
    if (other && other.app === APP) {
      console.log(`The Dialogue Desk is already running for ${other.root}. Opening ${url}`);
      if (!args["no-open"]) openBrowser(url);
      return;
    }
    return fatal(`Port ${port} is in use by another program. Close it, or start with --port <n>.`);
  }
  console.log(`Dialogue Desk ${VERSION}\nProject: ${projectRoot}\nOpen ${url}\nClose this window or press Ctrl+C to stop.`);
  if (!args["no-open"]) openBrowser(url);
}

if (sea || require.main === module) main();

module.exports = { startServer, createApp, findProjectRoot, scanAsset };
