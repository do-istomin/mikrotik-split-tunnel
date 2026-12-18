'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { build, readList, network } = require('../src/generator.js');
const zip = require('../src/zip.js');
const lan = require('../examples/lan.json');
const multi = require('../examples/multi.json');
const existing = require('../examples/existing.json');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const smoke = read('examples/smoke.txt');
const list = name => read('lists/' + name + '.txt');
const scripts = (config = lan, data = smoke) => build(config, data).files;

test('all published lists contain only unique addresses, no comments or local IPv4', () => {
  const groups = fs.readdirSync(path.join(root,'lists/groups')).map(file => 'groups/' + file.slice(0,-4));
  for (const file of ['original','expanded',...groups]) {
    const raw = list(file).trimEnd().split('\n');
    assert.equal(raw.length, readList(list(file)).length);
    for (const entry of raw) {
      assert.match(entry, /^\d+(\.\d+){3}\/\d{1,2}$/);
      assert.doesNotThrow(() => network(entry));
      assert.doesNotMatch(entry, /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./);
    }
  }
  assert.equal(readList(list('original')).length, 236);
  assert.equal(readList(list('expanded')).length, 315);
  assert.deepEqual(groups.flatMap(g => readList(list(g))).sort(), readList(list('expanded')).sort());
  assert.equal(readList(list('x-images')).length, 10);
  assert.match(list('x-images'), /^([a-z0-9.-]+\n){10}$/);
  assert.equal(build(multi, list('expanded') + list('x-images')).destinations.length, 325);
});

test('one IP format per host, comments and repeated names collapse, no silent network expansion', () => {
  assert.deepEqual(readList('\uFEFF# comment\r\n1.2.3.4/32 # note\n1.2.3.4\nABC.example.\nabc.example\n'),
    ['1.2.3.4','abc.example']);
  for (const bad of ['1.2.3.4/24','01.1.1.1','1.2.3.4/33','1.2.3.4/00','0.0.0.0/0','::/0',
    'https://x.example','*.example','bad..name','a_b.c','1.2.3','300.1.1.1','1.2.3.4/1','; /system/reboot'])
    assert.throws(() => readList(bad));
  assert.throws(() => scripts(lan,'# empty'));
  assert.throws(() => scripts(lan,'example.org\nnot a name'), /Line 2/);
});

test('reject script injection, metadata, unsafe addresses, ambiguous booleans and duplicate sources', () => {
  for (const s of ['bad"','evil$var','[exec]','a;quit','foo bar','a\nb','x\\y']) {
    assert.throws(() => scripts({...lan,name:s}));
    assert.throws(() => scripts({...lan,tunnel:s}));
    assert.throws(() => scripts({...lan,inputs:[{interface:s,source:'192.168.9.0/24'}]}));
    assert.throws(() => scripts(lan, 'a.example' + s));
  }
  for (const patch of [{name:'main'},{mss:-10},{mss:150.2},{nat:'0.0.0.0'},{nat:'192.0.2.1/32'},
    {inputs:[]},{inputs:[...lan.inputs,...lan.inputs]},{inputs:[{interface:'wg-out',source:'1.2.3.4'}]},
    {inputs:[{interface:'@all',source:'1.2.3.4'}]},{exclude:['0.0.0.0/0']},{allowDefault:'false'},
    {fastTrackChecked:'yes'},{extra:'secret'}]) assert.throws(() => scripts({...lan,...patch}));
});

test('prepare reserves a private table, protects fallback and leaves entry points off', () => {
  const prep = scripts(multi)['01-prepare.rsc'];
  assert.match(prep, /Name in use/);
  assert.match(prep, /\/routing\/table\/add fib name="vpn-exit"/);
  assert.match(prep, /blackhole dst-address=0\.0\.0\.0\/0 routing-table="vpn-exit" distance=254/);
  assert.match(prep, /gateway="wg-out" routing-table="vpn-exit" distance=1/);
  assert.ok(prep.indexOf('action=return') < prep.indexOf('action=mark-routing'));
  assert.match(prep, /address="203\.0\.113\.8"/);
  assert.match(prep, /in-interface-list="LAN" src-address="192\.168\.50\.0\/24"/);
  assert.match(prep, /in-interface="wg-users" src-address="192\.168\.77\.0\/24"/);
  assert.match(prep, /in-interface="bridge" src-address="192\.168\.78\.0\/24"/);
  const jumps = prep.split('\n').filter(line => line.includes('action=jump '));
  assert.equal(jumps.length, 4);
  for (const line of jumps)
    assert.match(line,/dst-address-list="vpn-exit" dst-address-type=unicast connection-nat-state=!dstnat .*disabled=yes/);
  assert.equal(prep.match(/tcp-mss=1361-65535 action=change-mss new-mss=1360 passthrough=yes disabled=yes/g).length,2);
  assert.equal(prep.match(/action=src-nat to-addresses="192\.168\.90\.2" disabled=yes/g).length,4);
});

test('separate activation validates FastTrack, then enables NAT before jumps', () => {
  const script = scripts()['03-enable.rsc'];
  assert.ok(script.includes('Check active WireGuard route'));
  assert.ok(script.includes('Check backup route'));
  assert.ok(script.includes('action=fasttrack-connection'));
  assert.ok(script.lastIndexOf(':error') < script.indexOf('/enable '));
  assert.ok(script.indexOf('/nat/enable') < script.indexOf('/mangle/enable'));
  assert.doesNotMatch(scripts({...lan,fastTrackChecked:true})['03-enable.rsc'], /fasttrack-connection/);
  assert.match(scripts()['01-prepare.rsc'], /action=masquerade disabled=yes/);
  assert.doesNotMatch(scripts({...lan,nat:'none'})['01-prepare.rsc'], /\/nat\/add/);
});

test('existing lists, incremental additions and explicit all-IPv4 mode', () => {
  const use = scripts(existing,'');
  assert.equal(Object.keys(use).length,4);
  assert.ok(!use['02-destinations.rsc']);
  assert.throws(() => scripts(existing,'example.org'));
  const all = scripts({...lan,allowDefault:true}, '0.0.0.0/0');
  assert.match(all['02-destinations.rsc'], /address="0\.0\.0\.0\/0"/);
  assert.match(all['01-prepare.rsc'], /address="192\.168\.0\.0\/16"/);
  assert.match(scripts()['03-enable.rsc'], /Unexpected default destination/);
  const add = scripts(lan,'www.example.org\nwww.example.org\n192.0.2.3/32')['02-destinations.rsc'];
  assert.equal(add.match(/\/address-list\/add /g).length,2);
  assert.equal(add.match(/and !dynamic\]\] = 0/g).length,2);
});

test('no interface, key, global firewall or main-table changes, status is read only', () => {
  const out = scripts(multi, list('expanded'));
  const all = Object.values(out).join('\n');
  assert.doesNotMatch(all,/\/remove |\/set |\/interface\S*\/add |\/filter\/add |chain=(output|input) |routing-table="?main|private-key|\/tool\/fetch/);
  assert.doesNotMatch(out['04-status.rsc'],/\/(disable|enable|add|set|remove)\b/);
  const off = out['05-disable.rsc'].trim().split('\n');
  assert.match(off[0],/chain=prerouting and action=jump/);
  for (const line of off) assert.ok(line.includes('comment~"^st-vpn-exit:"'));
});

test('ZIP index and local records preserve generated bytes and filenames', async () => {
  const files = scripts(multi,list('expanded') + list('x-images'));
  const data = Buffer.from(await zip(files).arrayBuffer());
  const end = data.length - 22;
  assert.equal(data.readUInt32LE(end),0x06054b50);
  assert.equal(data.readUInt16LE(end+10),5);
  let p = data.readUInt32LE(end+16);
  for (const [file, text] of Object.entries(files)) {
    assert.equal(data.readUInt32LE(p),0x02014b50);
    const start = data.readUInt32LE(p+42);
    assert.equal(data.readUInt32LE(start),0x04034b50);
    assert.equal(data.subarray(p+46,p+46+file.length).toString(),file);
    const payload = start + 30 + file.length;
    const bytes = data.subarray(payload, payload + data.readUInt32LE(p+24));
    assert.equal(bytes.toString(),text);
    assert.equal(require('node:zlib').crc32(bytes),data.readUInt32LE(p+16));
    p += 46 + file.length;
  }
  assert.equal(p,end);
  assert.throws(() => zip({'../unsafe.rsc':'no'}));
});

test('CLI validates before writing and refuses to replace a build', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'split-tunnel-test-'));
  const dir = path.join(tmp,'out');
  t.after(() => {
    if (fs.existsSync(dir)) {
      for (const file of Object.keys(scripts())) {
        const target = path.join(dir,file);
        if (fs.existsSync(target)) fs.unlinkSync(target);
      }
      fs.rmdirSync(dir);
    }
    fs.rmdirSync(tmp);
  });
  const run = args => spawnSync(process.execPath,['cli.js',...args,'--out',dir],{cwd:root,encoding:'utf8'});
  assert.notEqual(run(['examples/lan.json']).status,0);
  assert.ok(!fs.existsSync(dir));
  const args = ['examples/lan.json','examples/smoke.txt'];
  assert.equal(run(args).status,0);
  assert.equal(fs.readFileSync(path.join(dir,'02-destinations.rsc'),'utf8'),scripts()['02-destinations.rsc']);
  assert.notEqual(run(args).status,0);
});
