// Downloads the pinned third-party source assets listed in scripts/sources.json into
// .cache/sources/ (git-ignored). Files hosted with Git LFS are fetched from
// media.githubusercontent.com. sha256 digests are recorded in scripts/sources.lock.json
// on first download and verified on later runs.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const CACHE = join(ROOT, '.cache/sources');
const sources = JSON.parse(await readFile(join(ROOT, 'scripts/sources.json'), 'utf8'));
const lockPath = join(ROOT, 'scripts/sources.lock.json');
let lock = {};
try { lock = JSON.parse(await readFile(lockPath, 'utf8')); } catch { /* first run */ }
const only = process.argv.slice(2);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function get(url) {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'solarsystem-asset-fetch' } });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { fatal: true });
      const buf = Buffer.from(await res.arrayBuffer());
      const head = buf.subarray(0, 200).toString();
      if (head.includes('Rate limit')) throw new Error('rate limited');
      if (buf.length < 64 && head.startsWith('404')) throw Object.assign(new Error(`404 ${url}`), { fatal: true });
      return buf;
    } catch (e) {
      if (e.fatal) throw e;
      const wait = 2000 * 2 ** attempt;
      console.warn(`  retry in ${wait / 1000}s: ${e.message}`);
      await sleep(wait);
    }
  }
  throw new Error(`failed: ${url}`);
}

for (const s of sources) {
  if (only.length && !only.some((o) => s.id.includes(o))) continue;
  const dest = join(CACHE, s.dest);
  try {
    const st = await stat(dest);
    if (st.size > 1000 || s.dest.endsWith('.md')) {
      if (lock[s.id]) {
        const digest = sha256(await readFile(dest));
        if (digest !== lock[s.id]) throw new Error('digest mismatch, re-downloading');
      }
      console.log(`cached  ${s.id}`);
      continue;
    }
  } catch { /* download */ }
  const host = s.lfs ? 'https://media.githubusercontent.com/media' : 'https://raw.githubusercontent.com';
  const url = `${host}/${s.repo}/${s.ref}/${s.path}`;
  console.log(`fetch   ${s.id}  ${url}`);
  let buf = await get(url);
  if (buf.subarray(0, 40).toString().startsWith('version https://git-lfs')) {
    buf = await get(`https://media.githubusercontent.com/media/${s.repo}/${s.ref}/${s.path}`);
  }
  const digest = sha256(buf);
  if (lock[s.id] && lock[s.id] !== digest) throw new Error(`sha256 mismatch for ${s.id}`);
  lock[s.id] = digest;
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, buf);
  console.log(`  ok ${(buf.length / 1e6).toFixed(2)} MB`);
  await writeFile(lockPath, JSON.stringify(lock, null, 1) + '\n');
  await sleep(1500);
}
await writeFile(lockPath, JSON.stringify(lock, null, 1) + '\n');
console.log('done');
