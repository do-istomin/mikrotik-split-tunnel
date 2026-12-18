#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('./src/generator.js');

const usage = 'node cli.js <config.json> [list.txt ...] [--out NEW_DIRECTORY]';
function run(args) {
  if (args.includes('--help')) return console.log(usage);
  const index = args.indexOf('--out');
  let dir;
  if (index >= 0) {
    if (index !== args.length - 2 || !args[index + 1]) throw new Error(usage);
    dir = args[index + 1];
    args.splice(index);
  }
  if (!args.length || args.some(s => s.startsWith('-'))) throw new Error(usage);
  const read = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const config = JSON.parse(read(args.shift()));
  const { files, destinations } = build(config, args.map(read).join('\n'));
  dir ??= path.join('build', config.name);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  fs.mkdirSync(dir); // refuse to overwrite any previous build
  for (const [file, text] of Object.entries(files))
    fs.writeFileSync(path.join(dir, file), text, { flag: 'wx', mode: 0o600 });
  console.log('Policy %s | %s | %d files in %s', config.name,
    config.existingList ? 'existing list' : destinations.length + ' destinations',
    Object.keys(files).length, dir);
}
try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof SyntaxError ? 'Invalid JSON' :
    error.code === 'EEXIST' ? 'Output exists. Choose a new directory with --out.' : error.message);
  process.exitCode = 1;
}
