const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { name, version, n8n } = require('../package.json');

const archive = process.argv[2] || `./${name}-${version}.tgz`;
const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' });
const approved = [
  'LICENSE',
  'README.md',
  'package.json',
  ...n8n.credentials,
  ...n8n.nodes,
  'dist/nodes/RapidoForm/rapidoform.svg',
  'dist/nodes/RapidoForm/rapidoform.dark.svg',
];
assert.deepEqual(list.trim().split('\n').sort(), approved.map(file => 'package/' + file).sort());
// The Creator Portal sends ownership confirmation to the published author.
const manifest = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/package.json'], { encoding: 'utf8' }));
assert.equal(manifest.name, name);
assert.equal(manifest.version, version);
assert.equal(manifest.author?.email, 'info@rapidoform.com', 'Use the monitored public RapidoForm contact');
console.log('Checked the seven release files and publisher contact');
