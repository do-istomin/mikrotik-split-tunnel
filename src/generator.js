// Same pure generator in a browser (file://) and Node.js. No network or filesystem I/O.
(function (root) {
  'use strict';

  const fail = message => { throw new Error(message); };
  const id = /^[a-zA-Z][a-zA-Z0-9_-]{0,19}$/;
  const iface = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,62}$/;
  const defaults = [
    '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8',
    '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16', '198.18.0.0/15',
    '224.0.0.0/4', '240.0.0.0/4'
  ];
  const addresses = '/ip/firewall/address-list';
  const mangle = '/ip/firewall/mangle';
  const nat = '/ip/firewall/nat';
  const route = '/ip/route';
  const tables = '/routing/table';
  const wg = '/interface/wireguard';

  function fields(value, allowed) {
    if (!value || Array.isArray(value) || typeof value !== 'object') fail('Expected a JSON object');
    if (Object.keys(value).some(key => !allowed.includes(key))) fail('Unknown configuration field');
  }

  // Reject ambiguous forms (octal octets, host bits, non-canonical masks).
  function network(value, allowDefault = false) {
    if (typeof value !== 'string' || !/^\d+(\.\d+){3}(\/\d{1,2})?$/.test(value))
      fail('Expected IPv4 or IPv4/CIDR');
    const [ip, bits = '32'] = value.split('/');
    const octets = ip.split('.');
    if (octets.some(x => String(Number(x)) !== x || Number(x) > 255) ||
        String(Number(bits)) !== bits || Number(bits) > 32) fail('Invalid IPv4 or prefix length');
    if (bits === '0' && !allowDefault) fail('Default route requires explicit allowDefault');
    const n = octets.reduce((v, x) => v * 256 + Number(x), 0);
    if (n % (2 ** (32 - Number(bits))) !== 0) fail('Host bits set in network prefix');
    // RouterOS stores a single host without /32.
    return bits === '32' ? ip : value;
  }

  function destination(value, allowDefault) {
    if (/^[\d./]+$/.test(value)) return network(value, allowDefault);
    const host = value.toLowerCase().replace(/\.$/, '');
    if (host.length > 253 || !/\.[a-z][a-z0-9-]*$/.test(host) ||
        host.split('.').some(s => !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s)))
      fail('Expected IPv4, IPv4/CIDR or ASCII hostname');
    return host;
  }

  function readList(text, allowDefault = false) {
    if (typeof text !== 'string') fail('Expected plain text');
    const result = new Set();
    text.split(/\r?\n/).forEach((raw, i) => {
      const value = raw.split('#')[0].trim();
      if (!value) return;
      try { result.add(destination(value, allowDefault)); }
      catch (e) { fail('Line ' + (i + 1) + ' — ' + e.message); }
    });
    return [...result];
  }

  function validate(c) {
    fields(c, ['name','tunnel','inputs','nat','mss','exclude','allowDefault','fastTrackChecked','existingList']);
    if (typeof c.name !== 'string' || !id.test(c.name) || /^(main|local|default|all|none)$/i.test(c.name))
      fail('Choose a unique policy name (1–20 letters, digits, _ or -, start with a letter)');
    if (typeof c.tunnel !== 'string' || !iface.test(c.tunnel)) fail('Invalid WireGuard interface');
    for (const k of ['allowDefault','fastTrackChecked','existingList'])
      if (c[k] !== undefined && typeof c[k] !== 'boolean') fail('Expected boolean for ' + k);
    if (!Array.isArray(c.inputs) || !c.inputs.length) fail('Choose at least one source');
    const seen = new Set();
    const inputs = c.inputs.map(row => {
      fields(row, ['interface','source']);
      if (typeof row.interface !== 'string') fail('Missing input interface');
      const list = row.interface.startsWith('@');
      const name = list ? row.interface.slice(1) : row.interface;
      if (!iface.test(name) || name === c.tunnel || /^(all|none|dynamic|static)$/i.test(name))
        fail('Invalid input interface or list');
      const source = network(row.source);
      const key = row.interface + ' ' + source;
      if (seen.has(key)) fail('Duplicate source');
      seen.add(key);
      return { list, name, source };
    });
    if (!['masquerade','none'].includes(c.nat)) {
      network(c.nat);
      if (c.nat.includes('/') || /^(0|127|22[4-9]|23\d|24\d|25[0-5])\./.test(c.nat))
        fail('SNAT requires a unicast IPv4 address without a mask');
    }
    const mss = c.mss ?? 0;
    if (!Number.isInteger(mss) || (mss !== 0 && (mss < 536 || mss > 8960)))
      fail('MSS must be 0 (off) or an integer from 536 to 8960');
    if (!Array.isArray(c.exclude ?? [])) fail('exclude must be an array of IPv4 prefixes');
    const bypass = [...new Set([...defaults, ...inputs.map(i => i.source),
      ...(c.exclude ?? []).map(x => network(x))])];
    return { inputs, mss, bypass };
  }

  // All quoted values come from the strict validation above, never raw file content.
  const q = s => '"' + s + '"';
  const find = (menu, where) => '[' + menu + '/find where ' + where + ']';
  const count = (menu, where) => '[:len ' + find(menu, where) + ']';
  const guard = (condition, msg) => ':if (' + condition + ') do={ :error ' + q(msg) + ' }';
  const requireOne = (menu, where, msg) => guard(count(menu, where) + ' != 1', msg);
  const requireEmpty = (menu, where) => guard(count(menu, where) + ' != 0', 'Name in use ' + menu);
  const render = lines => lines.join('\n') + '\n';

  function build(c, text = '') {
    const {inputs, mss, bypass} = validate(c);
    const destinations = readList(text, c.allowDefault);
    if (c.existingList && destinations.length) fail('Existing list mode does not write destinations');
    if (!c.existingList && !destinations.length) fail('Empty destination list');
    const name = c.name, tunnel = q(c.tunnel);
    const table = q(name), chain = q(name + '-select'), skip = q(name + '-bypass');
    const prefix = 'st-' + name + ':';
    const tag = label => 'comment=' + q(prefix + label);
    const own = 'comment~' + q('^' + prefix);
    const activeList = count(addresses, 'list=' + table + ' and !dynamic and !disabled');
    const preflight = [
      requireOne(wg, 'name=' + tunnel + ' and !disabled', 'Check WireGuard interface'),
      requireOne(wg + '/peers', 'interface=' + tunnel + ' and !disabled', 'Use one enabled exit peer')
    ];
    const interfaces = new Set();
    for (const i of inputs) {
      const menu = i.list ? '/interface/list' : '/interface';
      interfaces.add(requireOne(menu, 'name=' + q(i.name), 'Check input ' + i.name));
    }
    preflight.push(...interfaces);
    const checkList = [
      guard(activeList + ' = 0', 'No active static destinations'),
      ...(!c.allowDefault ? [guard(count(addresses, 'list=' + table +
        ' and address="0.0.0.0/0" and !disabled') + ' > 0', 'Unexpected default destination')] : [])
    ];
    const prepare = [
      ...preflight, requireEmpty(tables, 'name=' + table),
      requireEmpty(addresses, 'list=' + skip),
      ...(c.existingList ? checkList : [requireEmpty(addresses, 'list=' + table)]),
      requireEmpty(mangle, 'chain=' + chain + ' or jump-target=' + chain),
      ...[mangle, nat, route].map(menu => requireEmpty(menu, own)),
      tables + '/add fib name=' + table,
      route + '/add blackhole dst-address=0.0.0.0/0 routing-table=' + table +
        ' distance=254 ' + tag('backup'),
      route + '/add dst-address=0.0.0.0/0 gateway=' + tunnel + ' routing-table=' + table +
        ' distance=1 ' + tag('exit'),
      ...bypass.map(ip => addresses + '/add list=' + skip + ' address=' + q(ip) + ' ' + tag('bypass')),
      mangle + '/add chain=' + chain + ' dst-address-list=' + skip + ' action=return ' + tag('exclude'),
      mangle + '/add chain=' + chain + ' action=mark-routing new-routing-mark=' +
        table + ' passthrough=no ' + tag('mark')
    ];
    const tableGuard = requireOne(tables, 'name=' + table + ' and fib and !disabled', 'Check policy table');
    const extend = [tableGuard, requireOne(route, tag('backup') + ' and routing-table=' +
      table + ' and blackhole', 'Check policy ownership')];
    for (const address of destinations) {
      const match = 'list=' + table + ' and address=' + q(address) + ' and !dynamic';
      extend.push(':if (' + count(addresses, match) + ' = 0) do={ ' + addresses +
        '/add list=' + table + ' address=' + q(address) + ' ' + tag('destination') + ' }');
    }
    const enable = [
      ...preflight, tableGuard, ...checkList,
      requireOne(route, tag('exit') + ' and routing-table=' + table + ' and gateway=' +
        tunnel + ' and active=yes', 'Check active WireGuard route'),
      requireOne(route, tag('backup') + ' and routing-table=' + table +
        ' and blackhole and !disabled', 'Check backup route'),
      requireOne(mangle, tag('exclude') + ' and chain=' + chain + ' and !disabled', 'Check exclusions'),
      requireOne(mangle, tag('mark') + ' and chain=' + chain + ' and !disabled', 'Check mark'),
      guard(count(addresses, 'list=' + skip + ' and ' + tag('bypass') +
        ' and !disabled and !dynamic') + ' != ' + bypass.length, 'Check bypass entries')
    ];
    if (!c.fastTrackChecked) {
      for (const menu of ['/ip/firewall/filter', mangle])
        enable.push(guard(count(menu, 'action=fasttrack-connection and !disabled') +
          ' > 0', 'Review FastTrack in both directions before activation'));
    }
    const actions = [];
    function stage(menu, rule, label) {
      prepare.push(menu + '/add ' + rule + ' disabled=yes ' + tag(label));
      enable.push(requireOne(menu, tag(label), 'Missing or duplicate ' + label));
      actions.push(menu + '/enable ' + find(menu, tag(label)));
    }
    if (c.nat !== 'none') {
      const action = c.nat === 'masquerade' ? 'masquerade' : 'src-nat to-addresses=' + q(c.nat);
      [...new Set(inputs.map(i => i.source))].forEach((src, index) => {
        stage(nat, 'chain=srcnat out-interface=' + tunnel + ' src-address=' + q(src) +
          ' action=' + action, 'nat-' + (index + 1));
      });
    }
    if (mss) {
      for (const direction of ['out','in']) {
        stage(mangle, 'chain=forward ' + direction + '-interface=' + tunnel +
          ' protocol=tcp tcp-flags=syn tcp-mss=' + (mss + 1) + '-65535 action=change-mss new-mss=' +
          mss + ' passthrough=yes', 'mss-' + direction);
      }
    }
    inputs.forEach((i, index) => {
      stage(mangle, 'chain=prerouting ' + (i.list ? 'in-interface-list=' : 'in-interface=') +
        q(i.name) + ' src-address=' + q(i.source) + ' dst-address-list=' + table +
        ' dst-address-type=unicast connection-nat-state=!dstnat action=jump jump-target=' +
        chain, 'input-' + (index + 1));
    });
    enable.push(...actions);
    const status = [
      route + '/print detail where routing-table=' + table,
      mangle + '/print stats where ' + own, nat + '/print stats where ' + own,
      ':put ("Active static destinations = " . ' + activeList + ')',
      ':put ("Dynamic addresses = " . ' + count(addresses, 'list=' + table + ' and dynamic') + ')'
    ];
    // Disable entry points first, even if a partial import left some rules absent.
    const disable = [
      mangle + '/disable ' + find(mangle, own + ' and chain=prerouting and action=jump'),
      ...(mss ? [mangle + '/disable ' + find(mangle, own + ' and chain=forward and action=change-mss')] : []),
      ...(c.nat !== 'none' ? [nat + '/disable ' + find(nat, own + ' and chain=srcnat')] : [])
    ];
    const files = {
      '01-prepare.rsc': render(prepare),
      ...(!c.existingList ? {'02-destinations.rsc': render(extend)} : {}),
      '03-enable.rsc': render(enable),
      '04-status.rsc': render(status),
      '05-disable.rsc': render(disable)
    };
    return { files, destinations, bypass };
  }

  const api = { build, readList, network };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SplitTunnel = api;
})(globalThis);
