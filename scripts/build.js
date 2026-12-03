// Packages server.js and the page into one executable for this OS (a Node single executable application).
// Output: dist/DialogueEditor.exe on Windows, dist/DialogueEditor on Linux. Unsigned.
const { execSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const win = process.platform === 'win32';
if (!win && process.platform !== 'linux') throw new Error('Builds for Windows and Linux only.');

const exe = win ? 'dist/DialogueEditor.exe' : 'dist/DialogueEditor';
const [major, minor] = process.versions.node.split('.').map(Number);
const buildSea = major > 25 || (major === 25 && minor >= 5);
const bin = buildSea ? (win ? 'dist/node-base.exe' : 'dist/node-base') : exe;
const run = cmd => execSync(cmd, { cwd: root, stdio: 'inherit' });

fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
fs.mkdirSync(path.join(root, 'dist'));
fs.copyFileSync(process.execPath, path.join(root, bin));
if (win && spawnSync('signtool', ['remove', '/s', bin], { cwd: root, stdio: 'inherit' }).error)
  console.log('signtool not found, skipping signature removal.');

// Paths in the config resolve against cwd, which is the repo root.
const config = JSON.parse(fs.readFileSync(path.join(root, 'sea-config.json'), 'utf8'));
const write = extra => fs.writeFileSync(path.join(root, 'dist/sea-config.json'), JSON.stringify({ ...config, ...extra }));

if (buildSea) {
  write({ executable: bin, output: exe });
  run(`"${process.execPath}" --build-sea dist/sea-config.json`);
  fs.rmSync(path.join(root, bin));
} else {
  write({ output: 'dist/sea-prep.blob' });
  run(`"${process.execPath}" --experimental-sea-config dist/sea-config.json`);
  run(`npx --yes postject ${exe} NODE_SEA_BLOB dist/sea-prep.blob --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`);
  fs.rmSync(path.join(root, 'dist/sea-prep.blob'));
}
fs.rmSync(path.join(root, 'dist/sea-config.json'));
if (!win) fs.chmodSync(path.join(root, exe), 0o755);
console.log(`Built ${exe} with Node ${process.version}.`);
