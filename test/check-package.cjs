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
console.log('Checked the seven release files');
