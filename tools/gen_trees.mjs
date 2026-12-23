// Генерация деревьев из @dgreenheck/ez-tree 1.1.0 без DOM.
// node tools/gen_trees.mjs <папка, где сделан npm install @dgreenheck/ez-tree@1.1.0> [outDir]
import { registerHooks } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('.') && ctx.parentURL?.includes('ez-tree/src/lib') && !/\.(js|json)$/.test(spec)) spec += '.js';
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    // текстуры не нужны: материалы задаёт игра
    if (url.endsWith('ez-tree/src/lib/textures.js'))
      return { format: 'module', shortCircuit: true, source: 'export const getBarkTexture=()=>null, getLeafTexture=()=>null;' };
    if (url.endsWith('.json'))
      return { format: 'module', shortCircuit: true, source: 'export default ' + readFileSync(fileURLToPath(url), 'utf8') };
    if (url.includes('ez-tree/src/lib'))
      return { format: 'module', shortCircuit: true, source: readFileSync(fileURLToPath(url), 'utf8') };
    return next(url, ctx);
  },
});

const root = resolve(process.argv[2]);
const out = resolve(process.argv[3] ?? 'public/models/trees');
const lib = `${root}/node_modules/@dgreenheck/ez-tree/src/lib`;
if (!existsSync(lib)) throw new Error('нет ' + lib);
const { Tree } = await import(pathToFileURL(`${lib}/tree.js`));

const pine = (seed, height, children, count, size) => ({
  preset: 'Pine Medium', file: 'pine_medium', seed, height,
  branch: { children: { 0: children }, sections: { 0: 10, 1: 4 }, segments: { 0: 7, 1: 3 } },
  leaves: { count, size },
  far: { rings: { 0: 4, 1: 1 }, sides: { 0: 4, 1: 3 }, keepBranch: 1, leafStep: 5, leafScale: 1.9 },
});
// levels 3 -> 2: в ez-tree длина секции лиственных делится на (levels-1), поэтому длины вдвое меньше
const oak = (seed, height, file, count, size) => ({
  file, seed, height,
  branch: { levels: 2, children: { 0: 7, 1: 5 }, sections: { 0: 7, 1: 4, 2: 3 }, segments: { 0: 7, 1: 5, 2: 3 } },
  lengthScale: { 0: 0.5, 1: 0.85, 2: 0.75 },
  leaves: { count, size },
  far: { rings: { 0: 4, 1: 2 }, sides: { 0: 5, 1: 3 }, keepBranch: 1, leafStep: 4, leafScale: 1.6 },
});

const TREES = {
  pine1: pine(13977, 11, 56, 19, 2.6),
  pine2: pine(4211, 9, 44, 24, 3.0),
  oak1: oak(35729, 10, 'oak_medium', 22, 3.0),
  oak2: oak(9127, 8.5, 'oak_medium', 22, 3.3),
};

function build(cfg) {
  const json = JSON.parse(readFileSync(`${lib}/presets/${cfg.file}.json`, 'utf8'));
  json.seed = cfg.seed;
  const b = json.branch;
  for (const [k, v] of Object.entries(cfg.branch)) typeof v === 'object' ? Object.assign(b[k], v) : (b[k] = v);
  for (const [k, s] of Object.entries(cfg.lengthScale ?? {})) b.length[k] *= s;
  Object.assign(json.leaves, cfg.leaves);

  const tree = new Tree();
  const branches = [];
  const orig = tree.generateBranchIndices.bind(tree);
  tree.generateBranchIndices = (offset, br) => { branches.push({ offset, sections: br.sectionCount, segments: br.segmentCount, level: br.level }); orig(offset, br); };
  tree.loadFromJson(json);
  return { tree, json, branches };
}

const copy = (g) => ({
  position: [...g.attributes.position.array], normal: [...g.attributes.normal.array],
  uv: [...g.attributes.uv.array], index: [...g.index.array],
});

// дальний уровень строится из скелета ближнего, чтобы силуэт совпадал
function farTrunk(g, branches, f) {
  const o = { position: [], normal: [], uv: [], index: [] };
  let n = 0;
  for (const br of branches) {
    if (br.level > 1 || (br.level === 1 && n++ % f.keepBranch)) continue;
    const rings = Math.min(f.rings[br.level], br.sections), sides = f.sides[br.level];
    const base = o.position.length / 3;
    for (let r = 0; r <= rings; r++) {
      const i = Math.round((r / rings) * br.sections);
      for (let s = 0; s <= sides; s++) {
        const v = br.offset + i * (br.segments + 1) + Math.round((s / sides) * br.segments);
        for (const [name, size] of [['position', 3], ['normal', 3]])
          for (let c = 0; c < size; c++) o[name].push(g.attributes[name].array[v * size + c]);
        o.uv.push(s / sides, r % 2);
      }
    }
    for (let r = 0; r < rings; r++)
      for (let s = 0; s < sides; s++) {
        const a = base + r * (sides + 1) + s, c = a + sides + 1;
        o.index.push(a, c, a + 1, a + 1, c, c + 1);
      }
  }
  return o;
}

// каждый leafStep-й лист, увеличенный вокруг своего основания; одна плоскость вместо двух
function farLeaves(g, f) {
  const o = { position: [], normal: [], uv: [], index: [] };
  const p = g.attributes.position.array, quads = p.length / 12;
  for (let q = 0, k = 0; q < quads; q += 2, k++) {
    if (k % f.leafStep) continue;
    const src = q + (Math.floor(k / f.leafStep) % 2); // чередуем ориентацию плоскости
    const base = o.position.length / 3;
    const mid = [0, 1, 2].map((c) => (p[src * 12 + 3 + c] + p[src * 12 + 6 + c]) / 2);
    for (let v = 0; v < 4; v++)
      for (let c = 0; c < 3; c++) {
        o.position.push(mid[c] + (p[src * 12 + v * 3 + c] - mid[c]) * f.leafScale);
        o.normal.push(g.attributes.normal.array[src * 12 + v * 3 + c]);
      }
    o.uv.push(0, 1, 0, 0, 1, 0, 1, 1);
    o.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return o;
}

function writeGlb(path, parts) {
  const gltf = { asset: { version: '2.0', generator: 'tools/gen_trees.mjs' }, scene: 0, scenes: [{ nodes: [0, 1] }],
    nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks = []; let offset = 0;
  const add = (arr, type, size, target, minmax) => {
    const buf = Buffer.from(arr.buffer), pad = (4 - (buf.length % 4)) % 4;
    gltf.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
    chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
    const acc = { bufferView: gltf.bufferViews.length - 1, componentType: type, count: arr.length / size, type: size === 1 ? 'SCALAR' : 'VEC' + size };
    if (minmax) {
      acc.min = [Infinity, Infinity, Infinity]; acc.max = [-Infinity, -Infinity, -Infinity];
      arr.forEach((v, i) => { const c = i % 3; acc.min[c] = Math.min(acc.min[c], v); acc.max[c] = Math.max(acc.max[c], v); });
    }
    return gltf.accessors.push(acc) - 1;
  };
  parts.forEach(([name, g], i) => {
    gltf.nodes.push({ name, mesh: i });
    gltf.meshes.push({ name, primitives: [{ attributes: {
      POSITION: add(new Float32Array(g.position), 5126, 3, 34962, true),
      NORMAL: add(new Float32Array(g.normal), 5126, 3, 34962),
      TEXCOORD_0: add(new Float32Array(g.uv), 5126, 2, 34962),
    }, indices: add(new Uint16Array(g.index), 5123, 1, 34963) }] });
  });
  gltf.buffers.push({ byteLength: offset });
  let js = Buffer.from(JSON.stringify(gltf));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const u32 = (...v) => Buffer.from(new Uint32Array(v).buffer);
  writeFileSync(path, Buffer.concat([u32(0x46546c67, 2, 28 + js.length + offset), u32(js.length, 0x4e4f534a), js, u32(offset, 0x004e4942), ...chunks]));
}

mkdirSync(out, { recursive: true });
for (const [name, cfg] of Object.entries(TREES)) {
  const { tree, json, branches } = build(cfg);
  const bg = tree.branchesMesh.geometry, lg = tree.leavesMesh.geometry;
  const lods = { near: [copy(bg), copy(lg)], far: [farTrunk(bg, branches, cfg.far), farLeaves(lg, cfg.far)] };
  // один масштаб на оба уровня, основание ствола в (0,0,0)
  let top = 0;
  for (const g of lods.near) for (let i = 1; i < g.position.length; i += 3) top = Math.max(top, g.position[i]);
  const k = cfg.height / top, ts = json.bark.textureScale;
  for (const [lod, [trunk, leaves]] of Object.entries(lods)) {
    for (const g of [trunk, leaves]) g.position = g.position.map((v) => v * k);
    // textureScale пресета запекается в UV
    trunk.uv = trunk.uv.map((v, i) => (i % 2 ? v / ts.y : v * ts.x));
    writeGlb(`${out}/${name}_${lod}.glb`, [['trunk', trunk], ['leaves', leaves]]);
    const all = [...trunk.position, ...leaves.position];
    const ext = [0, 1, 2].map((c) => { const a = all.filter((_, i) => i % 3 === c); return `${Math.min(...a).toFixed(1)}..${Math.max(...a).toFixed(1)}`; });
    console.log(name, lod, 'tris', (trunk.index.length + leaves.index.length) / 3, `(trunk ${trunk.index.length / 3})`,
      'bbox', ext.join(' '), 'barkTint', json.bark.tint.toString(16), 'leafTint', json.leaves.tint.toString(16), 'alphaTest', json.leaves.alphaTest);
  }
}
