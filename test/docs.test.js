'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const root = path.join(__dirname, '..');

test('local documentation links and offline page assets resolve inside the project', () => {
  for (const dir of ['.','docs','lists']) {
    const folder = path.join(root,dir);
    for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.md'))) {
      const doc = fs.readFileSync(path.join(folder,file),'utf8');
      for (const [,url] of doc.matchAll(/\]\(([^)]+)\)/g)) {
        if (url.startsWith('https://')) continue;
        const dest = path.resolve(folder,url.split('#')[0]);
        assert.ok(dest.startsWith(root + path.sep) && fs.existsSync(dest),file + ' -> ' + url);
      }
    }
  }
  const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/connect-src 'none'/);
  for (const [,src] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.match(src,/^(src|assets)\/[a-z.]+$/);
    assert.ok(fs.existsSync(path.join(root,src)),src);
  }
  const ui = fs.readFileSync(path.join(root,'src/ui.js'),'utf8');
  for (const [,id] of ui.matchAll(/byId\('(\w+)'\)/g))
    assert.ok(html.includes('id="' + id + '"'),id);
});
