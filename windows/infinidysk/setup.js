// Run by the installer (../installer.nsi), as administrator:
//   node setup.js port <taken>   prints a free port for InfiniDysk, from 3002 on
//   node setup.js key <file>     makes the key WalkerFlix opens InfiniDysk with, unless there's one already
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');

const [what, arg] = process.argv.slice(2);
if (what === 'key') {
  if (!fs.existsSync(arg)) fs.writeFileSync(arg, crypto.randomBytes(32).toString('hex'), { flag: 'wx' });
} else {
  const look = (port) => {
    if (port > 3100) process.exit(1);
    if (port === Number(arg)) return look(port + 1);
    const s = net.createServer();
    s.once('error', () => look(port + 1));
    s.listen({ port, host: '127.0.0.1', exclusive: true }, () => s.close(() => process.stdout.write(String(port))));
  };
  look(3002);
}
