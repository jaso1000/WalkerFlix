// Packs the Samsung and LG apps into dist-tv/: node tv/build.mjs
//
// Neither needs its maker's tools. A Samsung .wgt is a zip, which has to be signed for each TV by whatever puts it
// there. An LG .ipk is a Debian-style package, laid out as LG's ares-package does it, and isn't signed.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, gzipSync } from 'node:zlib';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'dist-tv');
const version = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).version;

/** What's in the folders, by name. Always the same, so the same version makes the same package. */
const files = (...dirs) => {
  const all = new Map();
  for (const d of dirs) for (const f of readdirSync(join(HERE, d)).sort()) all.set(f, readFileSync(join(HERE, d, f)));
  for (const f of ['config.xml', 'appinfo.json']) if (all.has(f)) all.set(f, Buffer.from(all.get(f).toString().replace('VERSION', version)));
  return all;
};

function zip(entries) {
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, data] of entries) {
    const packed = deflateRawSync(data, { level: 9 });
    const n = Buffer.from(name);
    const head = Buffer.alloc(26); // what the two headers share
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(8, 4);
    head.writeUInt16LE(0x21, 8); // 1 January 1980
    head.writeUInt32LE(crc32(data), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, tail, n);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, n, packed);
    at += 4 + head.length + n.length + packed.length;
  }
  const list = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

function tarGz(entries) {
  const out = [];
  const add = (name, data) => {
    const h = Buffer.alloc(512);
    h.write(name, 0);
    h.write(data ? '0100644\0' : '0040755\0', 100);
    h.write('0000000\0' + '0000000\0', 108);
    h.write((data?.length ?? 0).toString(8).padStart(11, '0') + '\0', 124);
    h.write('00000000000\0', 136);
    h.write(' '.repeat(8), 148);
    h.write(data ? '0' : '5', 156);
    h.write('ustar\x0000', 257);
    h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148);
    out.push(h);
    if (data) out.push(data, Buffer.alloc((512 - (data.length % 512)) % 512));
  };
  const made = new Set();
  for (const [name, data] of entries) {
    const dirs = name.split('/').slice(0, -1);
    dirs.forEach((_, i) => {
      const d = dirs.slice(0, i + 1).join('/') + '/';
      if (!made.has(d)) add(d);
      made.add(d);
    });
    add(name, data);
  }
  return gzipSync(Buffer.concat([...out, Buffer.alloc(1024)]), { level: 9 });
}

function ar(entries) {
  const out = [Buffer.from('!<arch>\n')];
  for (const [name, data] of entries) {
    out.push(Buffer.from(name.padEnd(16) + '0'.padEnd(12) + '0'.padEnd(6) + '0'.padEnd(6) + '100644'.padEnd(8) + String(data.length).padEnd(10) + '`\n'), data);
    if (data.length % 2) out.push(Buffer.from('\n'));
  }
  return Buffer.concat(out);
}

function ipk(all) {
  const { id, title, vendor } = JSON.parse(all.get('appinfo.json'));
  const data = new Map([...all].map(([f, d]) => [`usr/palm/applications/${id}/${f}`, d]));
  data.set(`usr/palm/packages/${id}/packageinfo.json`, Buffer.from(JSON.stringify({ app: id, id, loc_name: title, package_format_version: '2', vendor, version }, null, 2)));
  const size = [...data.values()].reduce((a, b) => a + b.length, 0);
  const control = ['Package: ' + id, 'Version: ' + version, 'Section: misc', 'Priority: optional', 'Architecture: all', 'Installed-Size: ' + size, 'Maintainer: N/A <nobody@example.com>', 'Description: This is a webOS application.', 'webOS-Package-Format-Version: 2', 'webOS-Packager-Version: x.y.x', ''].join('\n');
  return ar(new Map([['debian-binary', Buffer.from('2.0\n')], ['control.tar.gz', tarGz(new Map([['control', Buffer.from(control)]]))], ['data.tar.gz', tarGz(data)]]));
}

mkdirSync(OUT, { recursive: true });
for (const [name, data] of [
  ['WalkerFlix-Samsung-beta.wgt', zip(files('shared', 'samsung'))],
  ['WalkerFlix-LG-beta.ipk', ipk(files('shared', 'lg'))],
]) {
  writeFileSync(join(OUT, name), data);
  console.log(`${name}  ${Math.round(data.length / 1024)} KB`);
}
