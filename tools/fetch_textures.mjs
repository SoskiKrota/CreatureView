// Исходники текстур земли с Poly Haven (CC0), 1K JPG, с проверкой md5.
// node tools/fetch_textures.mjs <outDir>
// Замечено 23.12.2026: соединение с CDN отдаёт ~22 КБ и зависает, поэтому
// каждый кусок по 16 КБ идёт отдельным процессом curl (новое соединение).
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const UA = 'asset-fetch/1.0', CHUNK = 16384, PARALLEL = 4;
const md5 = (b) => createHash('md5').update(b).digest('hex');
const curl = async (...args) => (await promisify(execFile)('curl', ['-sfS', '-A', UA, '--max-time', '20', ...args],
  { encoding: 'buffer', maxBuffer: 1 << 24 })).stdout;

async function retry(fn) {
  for (let t = 1; ; t++) {
    try { return await fn(); } catch (e) { if (t >= 20) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
}

for (const asset of ['forrest_ground_01', 'coast_sand_01', 'rock_face']) {
  const info = JSON.parse(await retry(() => curl(`https://api.polyhaven.com/files/${asset}`)));
  for (const map of ['Diffuse', 'nor_gl']) {
    const { url, size, md5: sum } = info[map]['1k'].jpg;
    const path = `${out}/${asset}_${map}.jpg`;
    if (existsSync(path) && md5(readFileSync(path)) === sum) continue;
    const data = Buffer.alloc(size);
    let next = 0;
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      while (next < size) {
        const a = next, b = Math.min(a + CHUNK, size) - 1;
        next = b + 1;
        await retry(async () => {
          const part = await curl('-r', `${a}-${b}`, url);
          if (part.length !== b - a + 1) throw new Error('короткий кусок');
          data.set(part, a);
        });
      }
    }));
    if (md5(data) !== sum) throw new Error('md5 не сошёлся: ' + path);
    writeFileSync(path, data);
    console.log('готово', path, size);
  }
}
