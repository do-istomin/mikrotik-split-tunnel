// ZIP "store" for the small set of generated .rsc files. No third-party code.
(function (root) {
  'use strict';
  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  function zip(files) {
    const encoder = new TextEncoder();
    const local = [], central = [];
    let offset = 0, indexSize = 0;
    for (const [file, text] of Object.entries(files)) {
      if (!/^\d\d-[a-z]+\.rsc$/.test(file)) throw new Error('Invalid script name');
      const name = encoder.encode(file), body = encoder.encode(text);
      const header = new Uint8Array(30), entry = new Uint8Array(46);
      const h = new DataView(header.buffer), c = new DataView(entry.buffer);
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(12, 33, true); // DOS epoch, reproducible output
      h.setUint32(14, crc32(body), true);
      h.setUint32(18, body.length, true);
      h.setUint32(22, body.length, true);
      h.setUint16(26, name.length, true);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      entry.set(header.subarray(4), 6);
      c.setUint32(42, offset, true);
      local.push(header, name, body);
      central.push(entry, name);
      offset += header.length + name.length + body.length;
      indexSize += entry.length + name.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, central.length / 2, true);
    end.setUint16(10, central.length / 2, true);
    end.setUint32(12, indexSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...local, ...central, end], {type:'application/zip'});
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = zip;
  else root.zipScripts = zip;
})(globalThis);
