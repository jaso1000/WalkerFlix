// Where things are, for every test here.
const fs = require('fs'),
  os = require('os'),
  path = require('path');

const ROOT = path.join(__dirname, '..').replace(/\\/g, '/') + '/';
/** The real path: Windows may give a short one (RUNNER~1), which isn't what a program says back. */
const TMP = fs.realpathSync.native(os.tmpdir());
const made = [];
process.on('exit', () =>
  made.forEach((d) => {
    // A browser that's only just closed can still have a file of its own open on Windows. That's not a failed test.
    try {
      fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (e) {
      console.log(`Left behind: ${d} (${e.code})`);
    }
  })
);

module.exports = {
  ROOT,
  TMP,
  /** The exported web app: `npx expo export -p web`. */
  WEB: process.env.WEB || ROOT + 'dist',
  /** Edge or Chrome, or whichever CHROME says. */
  browser() {
    const found = [
      process.env.CHROME,
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].find((p) => p && fs.existsSync(p));
    if (!found) throw new Error('No browser found. Set CHROME to one.');
    return found;
  },
  /** A folder that's deleted afterwards. */
  temp(name) {
    const d = fs.mkdtempSync(path.join(TMP, `wf-${name}-`));
    made.push(d);
    return d;
  },
  /** Pictures of what the tests saw. */
  shot(name) {
    fs.mkdirSync(ROOT + 'tests/shots', { recursive: true });
    return `${ROOT}tests/shots/${name}.png`;
  },
};
