"use strict";
const T = THREE,
  V = (...a) => new T.Vector3(...a),
  C = (c) => new T.Color(c),
  { sin, cos, abs, pow, sqrt, max, min, hypot, PI } = Math,
  tau = 2 * PI;
let seed = 4139;
const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  r = (a, b) => a + rand() * (b - a),
  pick = (a) => a[Math.floor(rand() * a.length)],
  cl = (x) => min(1, max(0, x)),
  smooth = (x) => cl(x) ** 2 * (3 - 2 * cl(x)),
  mix = (a, b, t) => a + (b - a) * t;
const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(51, 1, 0.09, 1800);
const sun = new T.DirectionalLight(),
  hemi = new T.HemisphereLight();
sun.castShadow = true;
sun.layers.enable(1);
sun.shadow.camera.layers.enable(1);
sun.shadow.mapSize.set(1536, 1536);
Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 65, bottom: -65, near: 1, far: 390 });
sun.shadow.normalBias = 0.045;
sun.shadow.bias = -0.00022;
scene.add(sun, hemi, sun.target);
scene.fog = new T.FogExp2(0xffeed5, 0.005);
const clock = { value: 0 },
  updates = [],
  walls = [],
  floors = [],
  lod = [],
  groups = new Map();
function tex(n, draw) {
  let c = document.createElement("canvas");
  c.width = c.height = n;
  draw(c.getContext("2d", { willReadFrequently: true }), n);
  let t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 4;
  t.colorSpace = T.SRGBColorSpace;
  return t;
}
const noise = Float32Array.from({ length: 65536 }, rand);
function N(x, z) {
  let i = Math.floor(x),
    j = Math.floor(z),
    f = (a, b) => noise[(a & 255) + 256 * (b & 255)],
    u = smooth(x - i);
  return mix(mix(f(i, j), f(i + 1, j), u), mix(f(i, j + 1), f(i + 1, j + 1), u), smooth(z - j));
}
function grain(wood) {
  return tex(256, (g, n) => {
    let img = g.createImageData(n, n);
    for (let x = 0; x < n; x++)
      for (let y = 0; y < n; y++) {
        let a = wood ? y + 5 * sin((x * tau) / n + sin((y * tau) / n) * 4) : y;
        let v = 144 + 55 * N(x / 32, a / 32) + 36 * N(x / (wood ? 32 : 7), a / (wood ? 1 : 7)) + rand() * 38;
        img.data.set([v, v, v, 255], 4 * (x + n * y));
      }
    g.putImageData(img, 0, 0);
  });
}
const stone = new T.MeshStandardMaterial({ map: grain(false), roughness: 1 }),
  timber = new T.MeshStandardMaterial({ map: grain(true) }),
  plain = new T.MeshLambertMaterial(),
  brass = new T.MeshStandardMaterial({ metalness: 0.35, roughness: 0.48 }),
  lit = new T.MeshBasicMaterial({ color: 0xffc17a }),
  lamp = new T.MeshBasicMaterial({ color: 0xff542b }),
  silk = new T.MeshLambertMaterial({ side: T.DoubleSide });
const boxG = new T.BoxGeometry(),
  cylG = new T.CylinderGeometry(0.5, 0.5, 1, 7),
  ballG = new T.SphereGeometry(0.5, 8, 5),
  rockG = new T.DodecahedronGeometry(0.5, 1),
  plane = new T.PlaneGeometry(),
  up = V(0, 1, 0),
  dummy = new T.Object3D();
for (let p = rockG.attributes.position, i = 0; i < p.count; i++) {
  let k = 0.78 + 0.5 * N(p.getX(i) * 4, p.getZ(i) * 5 + p.getY(i));
  p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
}
rockG.computeVertexNormals();
const wood = 0x713c2b,
  red = 0x9d3826,
  dark = 0x372728,
  gold = 0xe6b365,
  grey = 0xada99b,
  roof = 0x3a5059,
  jade = 0x28625b;
function put(geo, mat, c, x, y, z, w, h, d, rot = 0, limit = 0) {
  dummy.position.set(x, y, z);
  dummy.scale.set(w, h, d);
  if (typeof rot === "number") dummy.rotation.set(0, rot, 0);
  else if (rot.isQuaternion) dummy.quaternion.copy(rot);
  else dummy.rotation.set(...rot);
  dummy.updateMatrix();
  if (limit > 0 && limit < 76) limit = limit < 36 ? 33 : limit < 55 ? 49 : 69;
  let key = [
    geo.id,
    mat.id,
    limit,
    Math.floor(x / (limit ? 40 : 100)),
    Math.floor(z / (limit ? 40 : 100)),
  ].join("/");
  if (!groups.has(key)) groups.set(key, { geo, mat, limit, list: [] });
  groups.get(key).list.push([dummy.matrix.clone(), C(c)]);
}
// Trim small decorative fittings independently inside an instance batch. This
// avoids drawing a whole district of joints just because its bounds touch the eye.
const details = [],
  detailEye = V(1e6, 1e6, 1e6);
let lastQuality = -1;
function prepareDetail(m, limit) {
  const count = m.count,
    source = m.instanceMatrix.array.slice(),
    pigment = m.instanceColor.array.slice();
  details.push({ m, source, pigment, count, limit });
  m.instanceMatrix.setUsage(T.DynamicDrawUsage);
  m.instanceColor.setUsage(T.DynamicDrawUsage);
}
function refreshDetail(p) {
  if (!exporting && quality === lastQuality && detailEye.distanceToSquared(p) < 1.2) return;
  lastQuality = quality;
  detailEye.copy(p);
  let scale = quality === 2 ? 1.52 : quality === 0 ? 0.57 : 1;
  for (let { m, source, pigment, count, limit } of details) {
    let dist = limit * scale;
    if (m.boundingSphere.distanceToPoint(p) > dist) {
      m.count = 0;
      continue;
    }
    let d2 = dist * dist,
      j = 0;
    for (let i = 0; i < count; i++) {
      let a = i * 16,
        dx = p.x - source[a + 12],
        dy = p.y - source[a + 13],
        dz = p.z - source[a + 14];
      if (dx * dx + dy * dy + dz * dz > d2) continue;
      let b = 16 * j;
      for (let k = 0; k < 16; k++) m.instanceMatrix.array[b + k] = source[a + k];
      for (let k = 0; k < 3; k++) m.instanceColor.array[3 * j + k] = pigment[3 * i + k];
      j++;
    }
    m.count = j;
    if (j) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }
}

function batch() {
  for (let { geo, mat, limit, list } of groups.values()) {
    let m = new T.InstancedMesh(geo, mat, list.length);
    list.forEach(([a, c], i) => {
      m.setMatrixAt(i, a);
      m.setColorAt(i, c);
    });
    m.castShadow = !mat.isMeshBasicMaterial && !(limit && limit <= 53);
    m.receiveShadow = true;
    m.computeBoundingSphere();
    scene.add(m);
    if (limit) {
      lod.push([m, limit]);
      if (m.count > 18) prepareDetail(m, limit);
      if (limit <= 54) m.layers.set(1);
    }
  }
  groups.clear();
}
const box = (x, y, z, w, h, d, c = wood, mat = timber, a = 0, l = 0) =>
    put(boxG, mat, c, x, y, z, w, h, d, a, l),
  cy = (x, y, z, w, h, c = wood, m = timber, l = 0) => put(cylG, m, c, x, y, z, w, h, w, 0, l),
  ball = (x, y, z, w, h, d, c, m = plain, l = 0) => put(ballG, m, c, x, y, z, w, h, d, 0, l),
  rock = (x, y, z, w, h, d, c) => put(rockG, stone, c, x, y, z, w, h, d, r(0, 6)),
  line = (a, b, w, c = wood, m = timber, l = 0, g = cylG) => {
    let q = b.clone().sub(a),
      v = a.clone().lerp(b, 0.5);
    put(
      g,
      m,
      c,
      ...v.toArray(),
      w,
      q.length() + 0.015,
      w,
      new T.Quaternion().setFromUnitVectors(up, q.normalize()),
      l,
    );
  };
function floor(x, y, z, w, d) {
  floors.push([x, z, w / 2, d / 2, y]);
}
function wall(x, y, z, w, d, h = 4) {
  walls.push([x, z, w / 2 + 0.24, d / 2 + 0.24, y, y + h]);
}
function surface(x, z) {
  let y = height(x, z);
  for (let [a, b, w, d, h] of floors) if (abs(a - x) < w && abs(b - z) < d) y = max(y, h);
  return max(-0.55, y);
}
const river = (x) => 39 + 3 * sin(x * 0.07),
  stream = (z) => -77 + 3 * sin(z * 0.14),
  trail = (z) => stream(z) + 8,
  stair = (z) => 5 * sin(((z + 9) * PI) / 29);
function height(x, z) {
  let a = N(x * 0.026, z * 0.026),
    b = N(x * 0.09, z * 0.09),
    e = N(x * 0.42, z * 0.42);
  let edge = max(abs(x) - 116, -z - 112, z - 77);
  let y = 1.25 + (0.3 * e + b + 6 * a) * smooth((abs(x) - 32) / 23) * smooth(abs(z - 39) / 21);
  y += smooth((edge + 12) / 55) * (18 + 90 * a + 14 * b + 5 * e);
  y = mix(y, 1.32, smooth((18 - abs(x - trail(z))) / 10) * smooth((z + 44) / 9));
  y = mix(y, 1.4, smooth((5 - abs(z - 26)) / 3) * smooth((50 - x) / 3) * smooth((x - 29) / 4));
  let t = cl((-z - 9) / 58),
    dist = abs(x - stair(z));
  let hill = 1.35 + 44 * t + (0.5 - e + 4 * b + 16 * a - 9) * smooth((dist - 3) / 13);
  y = mix(y, hill, smooth(min(26 + 12 * t - dist + 8 * a, -z + 9, z + 143) / 16) * smooth((-z + 3) / 12));
  y = mix(y, 45.35, smooth(min(39 - abs(x), -z - 54, z + 124) / 11));
  y = mix(y, 8, smooth(min(26 - abs(x + 82), 26 - abs(z + 72)) / 11));
  y = mix(
    y,
    -1.29,
    smooth((3.81 - abs(abs(x) - 10.139)) / 1.27) * smooth((z - 28.14) / 1.44) * smooth((34 - z) / 2.6),
  );
  let bank = min(
    abs(z - river(x)) - 8,
    hypot((x - 86) * 0.86, z - 37) - 34 + b * 3,
    z > -30 ? abs(x - stream(z)) - 2.6 : 100,
  );
  return mix(-2.5, y, smooth((bank + 2) / 4));
}
function meshGrid(nx, nz, fn, mat) {
  let p = [],
    co = [],
    uv = [],
    idx = [];
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      let [x, y, z, c] = fn(i / nx, j / nz);
      p.push(x, y, z);
      co.push(...C(c).toArray());
      uv.push((x + 0.61 * z) / 4, z / 4 + y / 6);
      let k = j * (nx + 1) + i;
      if (i * j) idx.push(k - nx - 2, k - 1, k, k - nx - 2, k, k - nx - 1);
    }
  let g = new T.BufferGeometry();
  for (let [n, a, s] of [
    ["position", p, 3],
    ["color", co, 3],
    ["uv", uv, 2],
  ])
    g.setAttribute(n, new T.Float32BufferAttribute(a, s));
  g.setIndex(idx);
  g.computeVertexNormals();
  let m = new T.Mesh(g, mat);
  m.receiveShadow = m.castShadow = true;
  scene.add(m);
  return m;
}
let land = stone.clone();
land.vertexColors = true;
land.side = T.DoubleSide;
land.clippingPlanes = [new T.Plane(V(0, 1, 0), 0.012)];
meshGrid(
  380,
  330,
  (u, v) => {
    let x = u * 380 - 190,
      z = v * 330 - 185,
      y = height(x, z),
      n = N(x * 0.23, z * 0.23);
    let path =
      (abs(x - trail(z)) < 1.7 && z > -32) ||
      (abs(z + 2 + 2 * sin(x * 0.15)) < 1.6 && x < 0) ||
      (abs(x + 71) < 2 && z < -30 && z > -70);
    let c = path ? 0xc1a477 : y < 0.85 ? 0x99876c : abs(height(x + 1, z) - y) > 0.83 ? 0x777971 : 0x778153;
    return [x, y, z, C(c).multiplyScalar(0.45 + n * 0.8)];
  },
  land,
);

const strata = tex(512, (g, n) => {
  let im = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    let x = i % 512,
      y = i >> 9,
      a = N(x * 0.018, y * 0.014),
      b = N(x * 0.049 + 3 * a, y * 0.041),
      c = N(x * 0.114, y * 0.121),
      d = N(x * 0.29, y * 0.33);
    let vein = abs(N(0.035 * x + 0.7 * b, 0.09 * y + 1.5 * a) - 0.49);
    let shade = 126 + a * 42 + b * 36 + c * 29 + d * 22 + noise[i % 65536] * 27 - 39 * smooth(1 - vein * 22);
    im.data.set([shade - 3, shade, shade - 7, 255], 4 * i);
  }
  g.putImageData(im, 0, 0);
});
land.map = strata;
land.bumpMap = strata;
land.bumpScale = 0.13;
const cliffMeshes = [];

function peak(x, z, w, h, base = -6) {
  let s = r(1, 90);
  let mountain = meshGrid(
    w > 40 ? 36 : 48,
    w > 40 ? 23 : 44,
    (u, v) => {
      let a = tau * u,
        t = v ** 1.6,
        k =
          (1.04 - 0.88 * pow(v, 0.58) + (w > 40 ? 0.015 : 0.055) * sin(v * 19 + s)) *
          (0.52 +
            0.58 * N(3 * cos(a) + s, 3 * sin(a) + v) +
            0.23 * N(14 * cos(a), 14 * sin(a) + v * 3) +
            0.21 * N(13 * cos(a), v * 12 + 13 * sin(a)) +
            0.12 * N(cos(a) * 24, v * 29 + sin(a) * 24));
      let y =
          base +
          h *
            (v +
              0.29 * (N(s + cos(a) * 4, sin(a) * 4) - 0.5) * v * (1 - v) +
              0.039 * (N(s + cos(a) * 5 + v * 13, sin(a) * 4 + v * 16) - 0.5)),
        f = N(a * 5 + s, v * 8);
      if (w > 40) k *= 1 - 0.51 * smooth((v - 0.63) / 0.36);
      if (v === 1) {
        k = 0;
        y = base + h;
      }
      return [
        x + w * (cos(a) * k + t * 0.035 + sin(v * 11 + s) * 0.034),
        y,
        z + w * sin(a) * k * 0.82,
        C(f > 0.65 ? 0x425c47 : 0x747675).multiplyScalar(0.46 + 0.74 * f),
      ];
    },
    land,
  );
  if (w <= 40) cliffMeshes.push(mountain);
}
for (let j = 0; j < 3; j++)
  for (let i = 0; i < 26 + j * 10; i++) {
    let a = (tau * (i + rand())) / (26 + j * 10),
      d = 215 + j * 138 + r(-30, 30);
    peak(cos(a) * d, sin(a) * d - 25, r(45, 104) + j * 34, r(62, 174) + j * 44);
  }
for (let p of [
  [-57, -102, 29, 90],
  [48, -95, 26, 74],
  [65, -132, 37, 119],
  [-39, -72, 19, 57],
  [-84, -42, 14, 42],
  [-115, -62, 29, 66],
  [-112, -26, 22, 53],
  [114, -27, 33, 68],
  [35, -124, 28, 87],
  [-31, -130, 25, 110],
])
  peak(...p);

// Materials are synthesized at startup. Keep a separate surface grain from the
// broad tide lines and occlusion baked into each asset.
const surfSeed = seed;
function finishMap(kind, n = 512) {
  return tex(n, (g, n) => {
    let im = g.createImageData(n, n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let x = i / n,
          y = j / n,
          l = N(6 * x, 6 * y),
          m = N(22 * x, 22 * y),
          f = N(80 * x, 80 * y),
          v = rand(),
          c;
        if (kind === "grain") {
          let b = y * 137 + 1.6 * N(x * 5, y * 13) + 0.62 * N(x * 12, y * 34) + 0.6 * sin(y * 50 + x * 5);
          let ring = pow(0.5 + 0.5 * sin(b * 3.8), 4),
            streak = N(x * 7, b * 1.25);
          let tone = 147 + 26 * l + 22 * streak + 24 * m + 30 * N(x * 3, b * 0.18) + 25 * v - 33 * ring;
          let sunwash = cl((N(x * 4, y * 16) - 0.58) * 1.85);
          c = [tone + 7, tone + sunwash * 14, tone - 12 + sunwash * 33];
        } else if (kind === "lime") {
          let edge = pow(2 * abs(y - 0.5), 3),
            dirt = cl((edge - 0.47 + l * 0.46 + N(90 * x, 4 * y) * 0.15) * 1.24);
          let a = 208 + l * 32 + m * 11 + f * 13 + v * 7 - 87 * dirt;
          c = [a + 5, a - 2 - dirt * 7, a - 10 - 11 * dirt];
        } else if (kind === "bronze") {
          let p = smooth((l * 0.4 + m * 0.28 + f * 0.22 + v * 0.1 - 0.52) * 6.4);
          c = [228 - 141 * p, 196 - 14 * p, 137 + 44 * p];
        } else {
          let pits = N(180 * x, 180 * y);
          let a = 152 + 27 * l + 28 * m + 18 * f + 25 * v + 18 * pits - 22 * smooth((pits - 0.8) * 5);
          if (kind === "paver") {
            let w = min(x, y, 1 - x, 1 - y);
            a -= smooth(1 - w * 42) * (25 + 43 * m);
            a += smooth(1 - abs(w - 0.029) * 170) * 13;
          }
          c = [a, a - 1, a - 4];
        }
        im.data.set([...c, 255], 4 * (j * n + i));
      }
    g.putImageData(im, 0, 0);
    if (kind === "grain" || kind === "paver")
      for (let i = 0; i < 290; i++) {
        let x = r(0, n),
          y = r(0, n),
          l = r(2, 47);
        g.strokeStyle = i % 3 ? "#190d0830" : "#fff2ca43";
        g.lineWidth = r(0.32, 1.42);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + l, y + r(-1.6, 1.6));
        g.stroke();
      }
  });
}
timber.map = finishMap("grain");
timber.roughness = 0.74;
stone.map = finishMap("rock");
brass.map = finishMap("bronze");
brass.metalness = 0.24;
const plaster = new T.MeshStandardMaterial({ map: finishMap("lime") }),
  pavingMat = new T.MeshStandardMaterial({ map: finishMap("paver"), roughness: 0.84 }),
  dockMat = timber.clone(),
  glaze = new T.MeshStandardMaterial({ roughness: 0.32, metalness: 0.09 }),
  brassDark = 0x997749,
  iron = 0x3d3934,
  cream = 0xe3d3b2,
  cedar = 0x844435;
seed = surfSeed;
// Align grain with the long side of each timber and vary it per board.
for (let m of [timber, dockMat, stone]) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace(
      "#include <uv_vertex>",
      `#include <uv_vertex>
 #if defined(USE_INSTANCING) && defined(USE_MAP)
 vec3 sc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
 vec2 cell=fract(instanceMatrix[3].xz*.131+instanceMatrix[3].yy*.598);
 vec2 dims=abs(normal.y)>.7?sc.xz:abs(normal.x)>.7?sc.zy:sc.xy;
 ${m === stone ? "vMapUv=uv*clamp(dims*.74,.41,3.7)+cell;" : "vMapUv=(dims.y>dims.x?uv.yx:uv)*vec2(clamp(max(dims.x,dims.y)*.28,.37,2.),clamp(min(dims.x,dims.y)*.72,.21,1.))+cell;"}
 #endif`,
    );
  };
  m.customProgramCacheKey = () => (m === stone ? "granite" : "grain");
}
const turned = new Map();
function lathe(profile, segments = 20) {
  let key = segments + ":" + profile;
  if (!turned.has(key))
    turned.set(
      key,
      new T.LatheGeometry(
        profile.map(([x, y]) => new T.Vector2(x, y)),
        segments,
      ),
    );
  return turned.get(key);
}
const moulding = lathe(
  [
    [0.01, 0],
    [0.51, 0],
    [0.58, 0.11],
    [0.58, 0.24],
    [0.52, 0.32],
    [0.43, 0.34],
    [0.45, 0.42],
    [0.53, 0.48],
    [0.51, 0.67],
    [0.37, 0.8],
    [0.37, 0.91],
    [0.46, 0.94],
    [0.46, 1],
    [0.01, 1],
  ],
  16,
);
const roundPost = new T.CylinderGeometry(0.469, 0.51, 1, 18),
  coin = new T.CylinderGeometry(0.5, 0.5, 1, 10);
function chamfer(x, y, z) {
  let g = new T.BoxGeometry(1, 1, 1, 3, 3, 3),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let v = V().fromBufferAttribute(p, i);
    let parts = v.toArray().map((a, j) => Math.sign(a) * (0.5 - [x, y, z][j]));
    let n = v.toArray().filter((a) => abs(a) > 0.35).length;
    for (let j = 0; j < 3; j++)
      if (abs(v.getComponent(j)) > 0.35) parts[j] += (Math.sign(parts[j]) * [x, y, z][j]) / sqrt(n);
    p.setXYZ(i, ...parts);
  }
  g.computeVertexNormals();
  return g;
}
const stepStone = chamfer(0.008, 0.092, 0.036),
  plank = chamfer(0.004, 0.063, 0.033),
  block = chamfer(0.031, 0.032, 0.029);
const beam = (a, b, w, c = wood, m = timber, l = 52) => line(a, b, w, c, m, l, boxG);
function coil(x, y, z, radius, tube, c, m, angle = [PI / 2, 0, 0], limit = 46) {
  let key = "loop" + tube / radius;
  if (!turned.has(key)) turned.set(key, new T.TorusGeometry(1, tube / radius, 6, 20));
  put(turned.get(key), m, c, x, y, z, radius, radius, radius, angle, limit);
}
function board(x, y, z, w, h, d, c, m = timber, a = 0, l = 0) {
  put(plank, m, c, x, y, z, w, h, d, a, l);
}
function step(x, y, z, w, h, d, c = grey, a = 0) {
  put(stepStone, pavingMat, c, x, y, z, w, h, d, a);
}
function pedestal(x, y, z, w, h) {
  put(block, stone, 0x716f63, x, y + 0.06, z, w, 0.12, w);
  put(moulding, stone, 0xa6a398, x, y + 0.12, z, w * 0.84, h - 0.12, w * 0.84);
  cy(x, y + h - 0.024, z, w * 0.77, 0.05, brassDark, brass, 55);
}

const paper = new T.MeshStandardMaterial({
    map: plaster.map,
    emissive: 0xfda653,
    emissiveIntensity: 0.105,
    roughness: 1,
  }),
  frameBrown = 0x633422;
const lampBody = new T.SphereGeometry(0.5, 16, 12);
function eaveCourse(i, n, f, royal, wide, dir) {
  let pt = (t, amount, drop) => f(t / n, 1).add(V(wide ? 0 : dir * amount, drop, wide ? dir * amount : 0));
  let a = pt(i, 0, 0),
    b = pt(i + 1, 0, 0);
  beam(pt(i, 0, -0.147), pt(i + 1, 0, -0.147), 0.229, royal ? red : wood, timber, 0);
  beam(pt(i, 0.078, -0.256), pt(i + 1, 0.078, -0.256), 0.072, dark, timber, 66);
  line(a, b, 0.063, royal ? brassDark : 0x4e5650, stone, 90);
  // Glazed round end tiles, rosette boss and a scalloped drip apron.
  let end = pt(i + 1 / 6, 0.066, 0.053),
    R = wide ? [PI / 2, 0, 0] : [0, 0, PI / 2];
  put(coin, stone, 0x455254, ...end.toArray(), 0.158, 0.176, 0.158, R, 56);
  let center = pt(i + 1 / 6, 0.164, 0.053);
  put(coin, brass, royal ? 0xd6ad58 : 0x8d8b77, ...center.toArray(), 0.114, 0.018, 0.114, R, 49);
  let dot = pt(i + 1 / 6, 0.182, 0.053);
  ball(...dot.toArray(), 0.055, 0.055, 0.055, 0x554638, brass, 34);
  if (i % 2 === 0) {
    let p = pt(i + 0.62, 0.02, -0.315);
    let q = f((i + 0.62) / n, 0.72);
    q.y -= 0.275;
    beam(p, q, 0.107, royal ? 0x7e3825 : wood, timber, 52);
    let pin = pt(i + 0.62, 0.08, -0.315);
    ball(...pin.toArray(), 0.089, 0.089, 0.089, royal ? gold : brassDark, brass, 40);
  }
}
function finial(x, y, z, s, royal) {
  let p = V(x, y, z);
  for (let i = 1; i <= 8; i++) {
    let a = i / 8,
      q = V(x + s * (0.47 * sin(a * 1.99) + 0.12 * a), y + a * a * 0.78, z);
    line(p, q, 0.28 - 0.189 * a, royal ? 0xc59a57 : 0x526362, stone);
    p = q;
  }
  for (let j of [-1, 1]) {
    ball(x + 0.23 * s, y + 0.28, z + 0.17 * j, 0.19, 0.19, 0.072, gold, brass, 65);
  }
}
function tassel(x, y, z, k) {
  cy(x, y - 0.418 * k, z, 0.216 * k, 0.06 * k, brassDark, brass, 60);
  ball(x, y - 0.51 * k, z, 0.088 * k, 0.123 * k, 0.088 * k, gold, brass, 53);
  put(tasselG, timber, 0xa42717, x, y - 0.71 * k, z, 0.124 * k, 0.319 * k, 0.124 * k, 0, 54);
  for (let s of [-1, 1]) cy(x + s * 0.042 * k, y - 0.756 * k, z, 0.012 * k, 0.28 * k, 0xe18a3d, plain, 34);
}
const tasselG = new T.CylinderGeometry(0.245, 0.5, 1, 10);

// Carved railing bays. A stepped lattice repeats between two substantial rails.
function rail(x, y, z, dx, dz, n, c = grey) {
  let stonework = c === grey,
    m = stonework ? stone : timber,
    cap = stonework ? 0xc4bdae : 0x512b22;
  let len = hypot(dx, dz),
    step = len / n,
    A = dz ? PI / 2 : 0;
  for (let i = 0; i <= n; i++) {
    let p = V(x + (dx * i) / n, y, z + (dz * i) / n),
      X = p.x,
      Z = p.z;
    box(X, y + 0.55, Z, 0.155, 1.1, 0.155, c, m);
    for (let [h, w] of [
      [0.14, 0.24],
      [0.93, 0.204],
      [1.07, 0.246],
    ])
      box(X, y + h, Z, w, 0.089, w, cap, m);
    cy(X, y + 1.17, Z, 0.141, 0.126, stonework ? grey : brassDark, stonework ? stone : brass, 64);
    ball(X, y + 1.27, Z, 0.186, 0.205, 0.186, stonework ? grey : gold, stonework ? stone : brass, 64);
    if (i === n) break;
    let q = (u, h) => V(X + (dx * u) / len, y + h, Z + (dz * u) / len);
    for (let [h, w, col] of [
      [0.25, 0.12, c],
      [0.78, 0.084, c],
      [0.899, 0.106, cap],
    ])
      beam(q(0, h), q(step, h), w, col, m, 0);
    for (let j of [-1, 1]) {
      let u = step / 2 + j * min(0.174, step * 0.18),
        a = step / 2 + j * (step * 0.5 - 0.083);
      beam(q(u, 0.28), q(u, 0.76), 0.046, c, m);
      beam(q(a, 0.415), q(u, 0.415), 0.04, c, m);
      beam(q(a, 0.64), q(u, 0.64), 0.04, c, m);
    }
    box(...q(step / 2, 0.52).toArray(), 0.232, 0.232, 0.063, c, m, [0, -A, 0.785, "YXZ"], 52);
    box(
      ...q(step / 2, 0.52).toArray(),
      0.14,
      0.14,
      0.077,
      stonework ? 0x8d8e83 : brassDark,
      m,
      [0, -A, 0.785, "YXZ"],
      52,
    );
  }
}
function lattice(x, y, z, w, h) {
  const num = max(2, Math.round(w / 0.85)),
    L = w / num,
    sceneRed = y > 30,
    frame = sceneRed ? 0x703227 : 0x553321;
  box(x, y + h / 2, z, w, h, 0.127, dark);
  box(x, y + 0.49, z, w, 0.98, 0.217, frame);
  for (let j = 0; j < num; j++) {
    let X = x - w / 2 + L * (j + 0.5),
      Y = y + 1.065,
      H = h - 1.12;
    box(X, Y + H * 0.5, z + 0.074, L - 0.096, H, 0.026, sceneRed ? 0xf6ddb2 : 0xffebb8, paper);
    box(X, y + 0.507, z + 0.126, L - 0.11, 0.79, 0.045, dark, timber, 0, 60);
    box(X, y + 0.507, z + 0.15, L - 0.186, 0.705, 0.058, wood, timber, 0, 60);
    box(X, y + 0.507, z + 0.19, (L - 0.22) * 0.6, (L - 0.22) * 0.6, 0.031, frame, timber, [0, 0, PI / 4], 60);
    ball(X, y + 0.507, z + 0.215, 0.095, 0.095, 0.053, gold, brass, 42);
    for (let a of [-1, 1]) {
      box(X + a * (L / 2 - 0.035), y + h / 2, z + 0.14, 0.068, h, 0.125, frame, timber, 0, 90);
      box(X + a * (L / 2 - 0.093), Y + H / 2, z + 0.117, 0.029, H, 0.048, dark, timber, 0, 49);
    }
    for (let i = -1; i < 2; i++)
      box(X + (i * (L - 0.18)) / 4, Y + H / 2, z + 0.115, 0.032, H, 0.05, dark, timber, 0, 70);
    let count = max(2, Math.round(H / 0.568));
    for (let k = 0; k < count; k++) {
      let p = Y + ((k + 0.5) * H) / count,
        b = min(L * 0.23, (H / count) * 0.43);
      box(X, Y + (k * H) / count, z + 0.14, L, 0.035, 0.054, dark, timber, 0, 70);
      for (let s of [-1, 1])
        for (let t of [-1, 1])
          beam(V(X + b * s, p, z + 0.155), V(X, p + b * t, z + 0.155), 0.031, frame, timber, 47);
      if (k === 0 || k === count - 1)
        box(X, p, z + 0.178, 0.096, 0.096, 0.037, brassDark, brass, [0, 0, 0.785], 44);
    }
  }
  for (let p of [0.066, 1, 1.097, h - 0.076]) box(x, y + p, z + 0.174, w + 0.05, 0.087, 0.152, frame, timber);
  box(x, y + 0.968, z + 0.209, w + 0.185, 0.082, 0.22, wood);
  wall(x, y, z, w, 0.18, h);
}
function entry(x, y, z, w, h, name) {
  // Sliding doors retracted against the jambs. Leave the walking path free.
  for (let a of [-1, 1]) {
    let X = x + a * 1.21;
    box(X, y + (h - 1.15) / 2, z - 0.37, 0.165, h - 1.15, 0.26, wood);
    box(X + a * 0.193, y + 1.26, z - 0.199, 0.37, 2.52, 0.078, 0x52281e);
    for (let b of [-1, 1]) box(X + a * 0.193 + 0.145 * b, y + 1.26, z - 0.15, 0.028, 2.46, 0.046, brassDark);
    for (let j of [0.38, 1.31, 2.24]) {
      box(X + a * 0.193, y + j, z - 0.123, 0.25, 0.15, 0.044, iron, brass, 0, 36);
      ball(X + a * 0.193, y + j, z - 0.085, 0.063, 0.063, 0.064, gold, brass, 35);
    }
    coil(X + a * 0.193, y + 1.22, z - 0.071, 0.087, 0.013, brassDark, brass, [0, 0, 0]);
    box(x + a * 1.04, y + 0.04, z - 0.2, 0.32, 0.084, 0.46, grey, stone);
  }
  board(x, y + 0.033, z - 0.39, 2.28, 0.064, 0.28, 0x855d3d);
  box(x, y + h - 1.32, z - 0.37, 2.65, 0.14, 0.34, wood);
  // Timber bay windows recessed into the lime gables.
  for (let a of [-1, 1]) {
    let X = x + a * (w * 0.5 + 0.118),
      Z = z - 3.5;
    for (let b of [-1, 1]) {
      let sub = Z + b * 1.16;
      box(X, y + 1.86, sub, 0.128, 1.64, 1.78, dark);
      box(X + a * 0.074, y + 1.86, sub, 0.03, 1.41, 1.53, 0xf6d69c, paper);
      for (let j = -4; j <= 4; j++)
        box(X + a * 0.113, y + 1.86, sub + j * 0.175, 0.057, 1.49, 0.045, frameBrown, timber, 0, 65);
      for (let j of [-1, 1]) {
        box(X + a * 0.12, y + 1.86 + j * 0.51, sub, 0.074, 0.08, 1.65, frameBrown, timber, 0, 65);
        box(X + a * 0.14, y + 1.86 + j * 0.84, sub, 0.23, 0.117, 1.99, wood);
      }
    }
  }
}
function intricateColumn(x, y, z, h, k, royal) {
  let c = royal ? red : wood;
  put(roundPost, timber, c, x, y + h * 0.5, z, k, h, k);
  wall(x, y, z, k, k, h);
  pedestal(x, y, z, k * 1.83, 0.53);
  for (let p of [0.58, 0.635, h - 1.09, h - 0.95]) cy(x, y + p, z, k * 1.039, 0.034, brassDark, brass, 60);
  shade(x, y, z, 1.52, 1.52);
  for (let j = 0; j < 3; j++) {
    let Y = y + h - 0.86 + j * 0.208,
      L = 0.74 + j * 0.405;
    box(x, Y, z, L, 0.131, 0.21, j === 1 ? jade : c);
    box(x, Y + 0.08, z, 0.216, 0.128, L, j === 2 ? jade : c);
    for (let s of [-1, 1]) {
      let u = s * (L * 0.5 - 0.105);
      box(x + u, Y + 0.132, z, 0.195, 0.162, 0.28, brassDark, timber, 0, 70);
      box(x, Y + 0.194, z + u, 0.251, 0.124, 0.217, brassDark, timber, 0, 70);
      if (j < 2) {
        beam(V(x + u, Y, z), V(x + u + s * 0.26, Y + 0.24, z), 0.12, c, timber, 48);
        beam(V(x, Y + 0.09, z + u), V(x, Y + 0.33, z + u + s * 0.26), 0.12, c, timber, 48);
      }
      box(x, Y + 0.118, z + s * L * 0.5, 0.148, 0.074, 0.034, 0xf8d78a, timber, 0, 48);
    }
  }
}

function wind(mat, strength) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.seasonTime = clock;
    s.vertexShader =
      "uniform float seasonTime;\n" +
      s.vertexShader.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
 #ifdef USE_INSTANCING
 vec3 anchor=instanceMatrix[3].xyz;
 transformed.x+=${strength.toFixed(4)}*sin(1.7*seasonTime+anchor.x*.7+anchor.z*.42+position.y)*(.56+position.y);
 #endif`,
      );
  };
  mat.customProgramCacheKey = () => "" + strength;
  return mat;
}
wind(silk, 0.09);
wind(lamp, 0.014);
lamp.map = tex(256, (g, n) => {
  let grad = g.createLinearGradient(0, 0, 0, n);
  ["#69251b", "#d37141", "#fffda0", "#fef597", "#d06b3b", "#671c15"].forEach((c, i) =>
    grad.addColorStop(i / 5, c),
  );
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  g.fillStyle = "#48131366";
  for (let i = 0; i < n; i += 10) g.fillRect(0, i, n, 1);
  for (let i = 0; i < n; i += 16) g.fillRect(i, 0, 1, n);
});
const halo = tex(128, (g) => {
    let f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, "white");
    f.addColorStop(0.3, "rgba(255,255,255,.38)");
    f.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = f;
    g.fillRect(0, 0, 128, 128);
  }),
  glow = new T.SpriteMaterial({
    map: halo,
    color: 0xff8428,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }),
  ao = new T.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false, opacity: 0.66 });
function shade(x, y, z, w, d) {
  put(plane, ao, 0x170f0a, x, y + 0.025, z, w, d, 1, [-PI / 2, 0, 0], 110);
}
function lantern(x, y, z, k = 1, drop = 1.45) {
  cy(x, y + (0.352 + drop) * k * 0.5, z, 0.024, (drop - 0.352) * k, dark);
  put(lampBody, lamp, 0xffffff, x, y, z, 0.63 * k, 0.78 * k, 0.63 * k);
  tassel(x, y, z, k);
  for (let a of [-1, 1]) {
    cy(x, y + a * 0.37 * k, z, 0.36 * k, 0.09, gold, brass);
    cy(x, y + a * 0.27 * k, z, 0.48 * k, 0.025, red);
  }
  cy(x, y - 0.59 * k, z, 0.029 * k, 0.4 * k, red);
  let m = new T.Sprite(glow);
  m.position.set(x, y, z);
  m.scale.setScalar(2.6 * k);
  scene.add(m);
  lod.push([m, 85]);
}
function sign(x, y, z, str, w, h, vertical = false, bg = "#232724", fg = "#f8d38b") {
  if (!vertical && w > 1.2) {
    board(x, y, z - 0.089, w + 0.116, h + 0.116, 0.149, dark);
    for (let a of [-1, 1]) {
      box(x + a * (w * 0.5 + 0.008), y, z - 0.003, 0.058, h + 0.137, 0.061, brassDark, brass);
      box(x, y + a * (h * 0.5 + 0.014), z - 0.003, w + 0.135, 0.064, 0.066, brassDark, brass);
      for (let b of [-1, 1])
        box(
          x + a * (w * 0.5 - 0.045),
          y + b * (h * 0.5 - 0.039),
          z + 0.026,
          0.09,
          0.09,
          0.026,
          gold,
          brass,
          [0, 0, PI / 4],
          45,
        );
    }
  }
  let map = tex(512, (g, n) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, n, n);
    g.strokeStyle = fg;
    g.lineWidth = 3;
    g.strokeRect(12, 12, 488, 488);
    g.textAlign = "center";
    g.textBaseline = "middle";
    let count = str.length;
    g.fillStyle = fg;
    g.font = "bold 350px KaiTi, STKaiti, serif";
    g.scale(vertical ? 1 : 1 / count, vertical ? 1 / count : 1);
    [...str].forEach((s, i) => g.fillText(s, 256 + (vertical ? 0 : i * 512), 266 + (vertical ? i * 512 : 0)));
  });
  let m = new T.Mesh(plane, new T.MeshLambertMaterial({ map, side: T.DoubleSide }));
  m.position.set(x, y, z);
  m.scale.set(w, h, 1);
  scene.add(m);
}

const tiles = tex(256, (g) => {
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        let x = i * 32,
          y = j * 32,
          l = g.createLinearGradient(x, 0, x + 32, 0);
        ["#696969", "#eeeeee", "#999999", "#777777", "#cccccc", "#aaaaaa"].forEach((c, k) =>
          l.addColorStop(k / 5, c),
        );
        g.fillStyle = l;
        g.fillRect(x, y, 32, 32);
        g.fillStyle = "rgba(0,0,0,.4)";
        g.fillRect(x, y, 32, 3);
        g.fillStyle = "rgba(255,255,255,.25)";
        g.fillRect(x, y + 30, 32, 2);
      }
  }),
  tileMat = new T.MeshStandardMaterial({ map: tiles, side: T.DoubleSide, roughness: 0.62, vertexColors: true });

// Each field of pantiles follows the local hip and the lifting corner.
// Adjacent courses lap. Dark lips remain visible from the street.
const roofCache = new Map(),
  ceramic = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, side: T.DoubleSide });
function tileField(x, y, z, w, d, h, n, f, wide, dir) {
  let key = [w, d, h, wide, dir].join("/");
  if (!roofCache.has(key)) {
    let xyz = [],
      shade = [],
      tri = [],
      origin = V(x, y, z),
      rows = Math.ceil(d / 0.84);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < rows; j++) {
        let v = j / rows,
          q = (j + 1) / rows,
          base = xyz.length / 3;
        let c = C(0x475760)
          .lerp(C(0x86765c), max(0, N(i * 0.13, j * 0.24) - 0.55) * 0.74)
          .multiplyScalar(0.65 + 0.42 * N(i * 11.5, j * 16.33) + 0.26 * N(i * 0.4, j * 0.3));
        for (let a = 0; a < 3; a++)
          for (let b = 0; b <= 6; b++) {
            let k = f((i + b / 6) / n, a === 0 ? v : a === 1 ? q + 0.06 / rows : q + 0.061 / rows).sub(origin);
            k.y += [0.026, 0.091, 0.036, 0.005, 0.001, 0.012, 0.026][b] + [0.016, 0.062, 0.001][a];
            xyz.push(k.x, k.y, k.z);
            shade.push(
              ...c
                .clone()
                .multiplyScalar((a === 2 ? 0.44 : 1) * [0.79, 1.24, 0.9, 0.77, 0.83, 0.91, 0.79][b])
                .toArray(),
            );
            if (a * b) {
              let l = base + a * 7 + b;
              tri.push(l - 8, l - 1, l, l - 8, l, l - 7);
            }
          }
      }
    let g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(xyz, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(shade, 3));
    g.setIndex(tri);
    g.computeVertexNormals();
    roofCache.set(key, g);
  }
  let m = new T.Mesh(roofCache.get(key), ceramic);
  m.position.set(x, y, z);
  m.receiveShadow = true;
  scene.add(m);
  m.layers.set(1);
  lod.push([m, w > 11 ? 46 : 35]);
}
let savedSeed = seed;
let friezeMap = tex(512, (g, n) => {
  g.fillStyle = "#235251";
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 12500; i++) {
    g.fillStyle = rand() > 0.5 ? "#ead8a222" : "#18100533";
    g.fillRect(rand() * n, rand() * n, r(1, 6), r(1, 12));
  }
  for (let y of [12, 46, 466, 500]) {
    g.fillStyle = "#c79852";
    g.fillRect(0, y, 512, 10);
  }
  g.strokeStyle = "#ceaf71";
  g.lineWidth = 11;
  for (let a of [-1, 1])
    for (let b of [-1, 1]) {
      g.save();
      g.translate(256, 256);
      g.scale(a, b);
      g.beginPath();
      g.moveTo(0, 13);
      g.bezierCurveTo(56, 159, 181, -72, 250, 163);
      g.lineTo(250, 33);
      g.stroke();
      g.beginPath();
      g.moveTo(11, 167);
      g.bezierCurveTo(50, 31, 234, 53, 158, 168);
      g.bezierCurveTo(98, 203, 93, 97, 136, 142);
      g.stroke();
      g.restore();
    }
});
seed = savedSeed;
const frieze = new T.MeshLambertMaterial({ map: friezeMap });
function trim(X, Y, Z, W, H) {
  box(X, Y + H - 1.23, Z + 0.03, W, 0.34, 0.29, dark);
  let count = Math.ceil(W / 1.24);
  for (let i = 0; i < count; i++)
    put(
      plane,
      frieze,
      0xffffff,
      X - W / 2 + ((i + 0.5) * W) / count,
      Y + H - 1.23,
      Z + 0.186,
      W / count,
      0.32,
      1,
      0,
      87,
    );
  for (let a of [-1, 1])
    for (let j = 0; j < 3; j++) {
      let z = Z + 0.24 + j * 0.22;
      box(X, Y + H - 0.61 + j * 0.17, z, W + 0.83, 0.095, 0.11, [gold, jade, red][j]);
    }
}
function portal(X, Y, Z, W, H) {
  let panels = Math.round(W / 0.97);
  for (let i = 0; i < panels; i++) {
    let x = X - W / 2 + ((i + 0.5) * W) / panels,
      k = W / panels;
    box(x, Y + H * 0.5, Z, k - 0.02, H, 0.24, red);
    for (let [b, h] of [
      [0.81, 1.14],
      [2.56, 2.01],
    ]) {
      box(x, Y + b, Z + 0.134, k - 0.16, h, 0.04, wood);
      for (let a of [-1, 1]) {
        box(x + a * (k / 2 - 0.097), Y + b, Z + 0.169, 0.044, h, 0.042, gold);
        box(x, Y + b + h * 0.485 * a, Z + 0.173, k - 0.18, 0.037, 0.042, gold);
      }
      if (b > 1) {
        box(x, Y + b, Z + 0.16, k - 0.24, h - 0.12, 0.045, 0xe2ae6c, stone);
        for (let j = 0; j < 6; j++) box(x + ((j - 2.5) * (k - 0.24)) / 6, Y + b, Z + 0.2, 0.042, h, 0.05, dark);
        for (let j = 0; j < 7; j++) box(x, Y + b + (j - 3) * 0.28, Z + 0.225, k - 0.16, 0.043, 0.06, dark);
      } else {
        box(x, Y + b, Z + 0.171, 0.39, 0.39, 0.06, jade, timber, [0, 0, PI / 4]);
        ball(x, Y + b, Z + 0.21, 0.25, 0.25, 0.13, gold, brass);
      }
    }
    for (let j = 0; j < 3; j++)
      ball(x + (j - 1) * 0.26, Y + 1.46, Z + 0.17, 0.065, 0.065, 0.08, gold, brass, 40);
  }
  wall(X, Y, Z, W, 0.25, H);
}

function canopy(x, y, z, w, d, h, royal = false) {
  let W = w / 2,
    D = d / 2,
    R = max(0.12, W - D * 0.84),
    rise = min(1.75, d * 0.13);
  function point(a, b, t) {
    return V(
      x + a * (R + (W - R) * t),
      y +
        h * pow(max(0, 1 - t), 1.82) +
        rise * (0.68 * pow(abs(a * b), 4.5) + 0.34 * abs(a * b) ** 2) * t * t -
        0.067 * sin(PI * t),
      z + b * D * t,
    );
  }
  for (let side = 0; side < 4; side++) {
    let dir = side < 2 ? 1 : -1,
      wide = side % 2 === 0;
    let f = (u, v) => (wide ? point(u * 2 - 1, dir, v) : point(dir, u * 2 - 1, v));
    let n = Math.ceil((wide ? w : d) / 0.27);
    tileField(x, y, z, w, d, h, n, f, wide, dir);
    let m = meshGrid(
      n,
      10,
      (u, v) => [...f(u, v).toArray(), C(roof).multiplyScalar(0.76 + rand() * 0.42)],
      tileMat,
    );
    let uv = m.geometry.attributes.uv;
    for (let j = 0; j <= 10; j++) for (let i = 0; i <= n; i++) uv.setXY(j * (n + 1) + i, i / 8, (j * D) / 26);
    for (let i = 0; i < n; i++) {
      eaveCourse(i, n, f, royal, wide, dir);
    }
    let ridge = (t) => point(dir, wide ? dir : -dir, t).add(V(0, 0.11, 0));
    for (let j = 0; j < 12; j++) line(ridge(j / 12), ridge((j + 1) / 12), 0.24, royal ? gold : 0x627478, stone);
    if (royal)
      for (let j = 0; j < 4; j++) {
        let b = ridge(0.68 + j * 0.076);
        cy(b.x, b.y + 0.14, b.z, 0.19, 0.27, 0xb18545, brass, 67);
        ball(b.x + dir * 0.06, b.y + 0.32, b.z, 0.2, 0.22, 0.21, gold, brass, 67);
        line(
          b.clone().add(V(0, 0.14, 0)),
          b.clone().add(V(-dir * 0.26, 0.36, (wide ? -dir : dir) * 0.22)),
          0.067,
          gold,
          brass,
          67,
        );
      }
    let p = ridge(1),
      end = p.clone().add(V(dir * 0.4, 0.6, (wide ? dir : -dir) * 0.4));
    line(p, end, 0.155, royal ? gold : 0x5f6c69, brass);
    ball(...end.toArray(), 0.15, 0.19, 0.15, royal ? gold : 0x6c766a, brass);
    if (royal) {
      const k = point(dir, wide ? dir : -dir, 0.958);
      line(k, k.clone().add(V(0, -0.56, 0)), 0.022, brassDark, brass, 54);
      put(tasselG, brass, 0xab874a, k.x, k.y - 0.61, k.z, 0.218, 0.205, 0.218, 0, 54);
      ball(k.x, k.y - 0.755, k.z, 0.084, 0.095, 0.084, brassDark, brass, 54);
    }
  }
  box(x, y + h + 0.12, z, R * 2 + 0.55, 0.34, 0.4, 0x566365, stone);
  box(x, y + h + 0.32, z, R * 2 + 0.74, 0.09, 0.45, gold, brass);
  for (let a of [-1, 1]) finial(x + a * R, y + h + 0.22, z, a, royal);
  box(x, y - 0.28, z, w - 2.3, 0.24, d - 2.3, dark);
}

function hall(x, y, z, w, d, levels, name = "", open = false, royal = false) {
  let H = royal
      ? 5.6
      : name === "煙雨樓"
        ? 4.46
        : name === "布莊"
          ? 3.88
          : name === "聽雨茶舍"
            ? 4.23
            : name === "米行"
              ? 3.71
              : name === "百草堂"
                ? 4.42
                : 4,
    base = y + 0.46;
  box(x, y - 0.43, z, w + 1.6, 1.7, d + 1.6, grey, stone);
  box(x, y + 0.4, z, w + 1.86, 0.12, d + 1.86, 0xd2cdb9, stone);
  floor(x, base, z, w + 1.86, d + 1.86);
  for (let a = 0; a < 3; a++) {
    step(x, y + 0.07 + a * 0.14, z + d / 2 + 1.74 - 0.35 * a, 3.7, 0.14, 0.4, 0xb3aa94);
    floor(x, y + 0.14 + a * 0.14, z + d / 2 + 1.74 - 0.35 * a, 3.7, 0.4);
  }
  shade(x, base, z, w * 1.52, d * 1.6);
  for (let j = 0; j < levels; j++) {
    let Y = base + j * (H + 1.12),
      W = w - j * 1.25,
      D = d - j * 1.25,
      n = max(3, 2 * Math.round((W / 3.25 - 1) / 2) + 1);
    if (j) {
      box(x, Y - 0.4, z, W + 0.8, 0.82, D + 0.8, royal ? red : wood);
      for (let side of [-1, 1]) {
        let A = z + side * (D * 0.5 + 0.42);
        box(x, Y - 0.13, A, W + 1.13, 0.13, 0.145, dark);
        box(x, Y - 0.21, A, W + 1.23, 0.039, 0.153, brassDark);
        for (let i = 0; i < 2 * n + 1; i++) {
          let X = x - W * 0.5 + (W * i) / (2 * n);
          box(X, Y - 0.326, A, 0.17, 0.21, 0.42, royal ? red : wood);
          box(X, Y - 0.32, A + side * 0.22, 0.126, 0.128, 0.032, brassDark, brass);
        }
      }
      for (let a of [-1, 1])
        rail(x + a * (W / 2 + 0.07), Y, z - D / 2, D * 0, D + 0.25, Math.ceil(D * 0.76), royal ? red : wood);
      rail(x - W / 2, Y, z + D / 2 + 0.26, W, 0, n * 2, royal ? red : wood);
    }
    for (let a of [-1, 1]) {
      let Z = z + (a * D) / 2;
      for (let i = 0; i <= n; i++) intricateColumn(x - W / 2 + (i * W) / n, Y, Z, H, royal ? 0.5 : 0.32, royal);
      box(x, Y + H - 0.88, Z, W + 0.7, 0.38, 0.36, royal ? jade : wood);
      box(x, Y + H - 1.08, Z, W + 0.82, 0.066, 0.4, gold);
      box(x + (a * W) / 2, Y + H - 0.8, z, 0.36, 0.4, D + 0.5, wood);
      if (a > 0) trim(x, Y, Z, W, H);
      for (let i = 0; i < n; i++) {
        let px = x - W / 2 + ((i + 0.5) * W) / n;
        for (let s of [-1, 1]) {
          let u = px + s * 0.52;
          line(
            V(u, Y + H - 0.95, Z),
            V(u + s * 0.32, Y + H - 0.39, Z + a * 0.45),
            0.124,
            red,
            timber,
            53,
            boxG,
          );
          box(u, Y + H - 0.66, Z, 0.4, 0.14, 0.61, jade, timber, 0, 68);
          box(u, Y + H - 0.46, Z, 0.62, 0.14, 0.84, wood, timber, 0, 68);
          box(u, Y + H - 0.31, Z + a * 0.39, 0.28, 0.16, 0.25, gold, timber, 0, 68);
        }
      }
      if (!open || j) {
        box(x + (a * W) / 2, Y + H / 2, z, 0.19, H, D, 0xe7dfc9, plaster);
        wall(x + (a * W) / 2, Y, z, 0.21, D, H);
        for (let i = 1; i < 3; i++)
          box(x + (a * W) / 2, Y + H / 2, z - D / 2 + (i * D) / 3, 0.28, H, 0.24, wood);
        lattice(x + (a * (W + 2.5)) / 4, Y, z + D / 2 - 0.61, (W - 2.5) / 2, H - 0.5);
      }
      lantern(x + a * (W / 2 - 0.56), Y + H - 1.62, z + D / 2 + 0.74, royal ? 1.45 : 1);
    }
    if (!open || j) {
      box(x, Y + H / 2, z - D / 2, W, H, 0.21, wood);
      if (!royal) {
        for (let k of [-1, 1]) {
          let X = x + k * W * 0.267;
          box(X, Y + 1.749, z - D / 2 - 0.125, W * 0.358, 1.758, 0.114, dark);
          box(X, Y + 1.749, z - D / 2 - 0.187, W * 0.32, 1.493, 0.053, ivory, paper);
          for (let b = -6; b <= 6; b++)
            box(X + W * 0.024 * b, Y + 1.749, z - D / 2 - 0.242, 0.047, 1.58, 0.063, wood, timber, 0, 66);
          for (let b of [-1, 1])
            box(X, Y + 1.749 + b * 0.562, z - D / 2 - 0.276, W * 0.339, 0.057, 0.061, dark);
        }
      }
      wall(x, Y, z - D / 2, W, 0.2, H);
      if (royal && !j) portal(x, Y, z + D / 2 - 0.52, 3, H - 0.57);
      else if (j) lattice(x, Y, z + D / 2 - 0.61, 2.5, H - 0.56);
    }
    canopy(
      x,
      Y + H,
      z,
      W + 3.5,
      D + 3.5,
      j === levels - 1 ? min(4, D * (name === "煙雨樓" ? 0.49 : name === "聽雨茶舍" ? 0.38 : 0.42)) : 1.48,
      royal,
    );
  }
  if (!open && !royal) entry(x, base, z + d * 0.5, w, H, name);
  if (name && name !== "青雲劍宗")
    sign(x, base + H - 1.05, z + d / 2 + 0.34, name, min(w * 0.57, name.length * 1.05), 1.05);
}
function paving(x, y, z, w, d) {
  box(x, y - 1.11, z, w, 2.1, d, 0x68675f, stone);
  floor(x, y, z, w, d);
  for (let j = 0; j < d; j++) {
    let a = -w / 2,
      b = 0;
    while (a < w / 2 - 0.02) {
      let len = min(w * 0.5 - a, b === 0 && j % 2 ? 0.99 : 2);
      let damp = z > 10 ? smooth((z + j - d / 2 - 17) / 11) : 0;
      put(
        z > 0 ? stepStone : boxG,
        pavingMat,
        C(z > 0 ? 0xa9a69c : 0xc1bba9).multiplyScalar((0.85 + 0.3 * N(j * 4, b * 3)) * (1 - damp * 0.18)),
        x + a + len / 2,
        y - 0.07,
        z - d * 0.5 + j + 0.5,
        len - 0.019,
        0.14,
        0.987,
        0,
        104,
      );
      a += len;
      b++;
    }
  }
}

paving(0, 45.6, -89, 52, 46);
hall(0, 45.6, -100, 19, 12, 3, "青雲劍宗", false, true);
for (let s of [-1, 1]) {
  hall(s * 18, 45.6, -83, 10, 8, 2, s < 0 ? "藏經閣" : "劍閣", false, true);
  hall(s * 21, 45.6, -105, 6, 6, 1, "", true, true);
  rail(26 * s, 45.6, -111, 0, 44, 22);
  rail(s * 4, 45.6, -66.5, s * 22, 0, 11);
  for (let z of [-70, -76, -88, -94]) {
    let x = s * 9;
    cy(x, 49, z, 0.13, 7, dark);
    ball(x, 52.6, z, 0.28, 0.45, 0.28, gold, brass);
    box(x, 52, z, 2, 0.1, 0.1, gold);
    box(x, 50, z, 1.45, 3.9, 0.042, red, silk);
    for (let a of [-1, 1]) box(x + a * 0.65, 50, z, 0.05, 3.9, 0.055, gold, silk);
    sign(x, 50, z + 0.11, "青雲", 0.93, 2, true, "#8f2819");
  }
}
for (let i = 0; i < 148; i++) {
  let z = -9 - (57.4 * i) / 148,
    y = 1.52 + (44.08 * i) / 147,
    x = stair(z);
  box(x, y - 1.05, z, 7.3, 2.1, 0.41, grey, stone);
  floor(x, y, z, 7.3, 0.44);
  for (let a of [-1, 1]) {
    let X = x + a * 3.28;
    box(X, y + 0.07, z, 0.56, 0.31, 0.41, 0x858987, stone);
    if (i % 5 === 0) {
      box(X, y + 0.75, z, 0.3, 1.4, 0.3, grey, stone);
      ball(X, y + 1.5, z, 0.38, 0.44, 0.38, grey, stone);
      let Z = z - (57.4 * 5) / 148;
      if (i < 145) line(V(X, y + 1.21, z), V(stair(Z) + a * 3.28, y + 2.71, Z), 0.17, grey, stone);
    }
  }
}
for (let a of [-1, 1]) {
  let x = a * 3.25;
  box(x, 5.5, -10, 0.94, 9, 0.94, grey, stone);
  box(x, 2.24, -10, 1.53, 1.9, 1.55, 0x787973, stone);
  sign(x, 6, -9.51, a < 0 ? "一劍霜寒十四州" : "半山雲氣入青冥", 0.71, 5, true, "#807d71");
}
box(0, 9, -10, 10, 0.94, 1, red);
canopy(0, 10, -10, 12, 4.3, 2, true);
sign(0, 9, -9.34, "青雲山", 3.8, 1.25);
for (let x of [-4.6, 4.6]) lantern(x, 8.2, -10, 1.6);

const inlayMap = tex(1024, (g, n) => {
  g.translate(512, 512);
  g.fillStyle = "#434a45";
  g.strokeStyle = "#e1cf9c";
  g.beginPath();
  g.arc(0, 0, 509, 0, tau);
  g.fill();
  for (let radius of [501, 485, 456, 341, 323, 263, 244, 201, 176]) {
    g.lineWidth = radius === 456 ? 8 : 4;
    g.beginPath();
    g.arc(0, 0, radius, 0, tau);
    g.stroke();
  }
  for (let i = 0; i < 8; i++) {
    g.fillStyle = "#d7c28c";
    for (let j = 0; j < 3; j++) {
      if ((i >> j) & 1) g.fillRect(-92, 357 + j * 31, 184, 18);
      else for (let a of [-1, 1]) g.fillRect(55 * a - 36, 357 + j * 31, 72, 18);
    }
    g.beginPath();
    g.moveTo(0, 216);
    g.lineTo(53, 280);
    g.lineTo(0, 309);
    g.lineTo(-53, 280);
    g.closePath();
    g.stroke();
    g.rotate(PI / 4);
  }
  for (let i = 0; i < 2; i++) {
    g.fillStyle = i ? "#313938" : "#e8dcbc";
    g.beginPath();
    g.arc(0, 0, 172, -PI / 2, PI / 2);
    g.arc(0, 86, 86, PI / 2, -PI / 2);
    g.arc(0, -86, 86, PI / 2, -PI / 2, true);
    g.fill();
    g.rotate(PI);
  }
  for (let i = 0; i < 2; i++) {
    g.fillStyle = i ? "#313938" : "#e8dcbc";
    g.beginPath();
    g.arc(0, -86, 21, 0, tau);
    g.fill();
    g.rotate(PI);
  }
});
let compass = new T.Mesh(
  plane,
  new T.MeshStandardMaterial({ map: inlayMap, alphaTest: 0.46, transparent: true, opacity: 0.8 }),
);
compass.rotation.x = -PI / 2;
compass.position.set(0, 45.63, -80);
compass.scale.setScalar(12);
compass.receiveShadow = true;
scene.add(compass);
for (let s of [-1, 1]) {
  for (let j = 0; j < 5; j++) {
    let x = s * (3.6 + 0.53 * j);
    box(x, 46.14, -92.52, 0.3, 0.92, 0.33, grey, stone);
    ball(x, 46.66, -92.52, 0.35, 0.35, 0.35, 0xc6c5ac, stone);
  }
  box(s * 4.66, 46.42, -92.52, 2.65, 0.14, 0.39, grey, stone);
  for (let j = 0; j < 2; j++) {
    let x = s * (6.3 + 1.31 * j);
    box(x, 47.98, -93.77, 0.25, 3.93, 0.34, red);
    sign(x, 48, -93.57, j ? "氣吞萬里山河" : "心似一潭秋水", 0.33, 3.61, true);
  }
  for (let z of [-69, -81, -93, -105]) {
    let x = 24 * s;
    box(x, 46.08, z, 0.41, 1, 0.41, grey, stone);
    box(x, 46.65, z, 0.88, 0.18, 0.88, 0x626960, stone);
    box(x, 47, z, 0.49, 0.61, 0.49, 0xffffff, lit);
    for (let a of [-1, 1]) for (let b of [-1, 1]) box(x + a * 0.25, 47, z + b * 0.25, 0.065, 0.67, 0.065, dark);
    for (let j = 0; j < 4; j++)
      box(x, 47.35 + j * 0.11, z, 1.02 - 0.21 * j, 0.14, 1.02 - 0.21 * j, 0x57635a, stone);
    ball(x, 47.87, z, 0.21, 0.32, 0.21, gold, brass);
  }
}

// Layered portal and painted lintel facing the practice ground.
savedSeed = seed;
for (let s of [-1, 1]) {
  let x = s * 2.87;
  intricateColumn(x, 46.02, -91.63, 4.39, 0.42, true);
  lantern(s * 2.7, 49.15, -90.92, 0.88);
  for (let z of [-91.68, -93.45]) box(x, 49.78, z, 0.67, 0.15, 1.2, gold, brass);
  box(x, 49.6, -92.66, 0.26, 0.26, 2.91, jade);
}
box(0, 45.82, -92.15, 6.74, 0.45, 3.1, grey, stone);
floor(0, 46.05, -92.15, 6.74, 3.1);
for (let i = 0; i < 3; i++) {
  box(0, 45.66 + i * 0.14, -89.75 - i * 0.34, 4.96, 0.14, 0.36, 0xbdb7a8, stone);
  floor(0, 45.73 + i * 0.14, -89.75 - i * 0.34, 4.96, 0.37);
}
trim(0, 46.04, -91.6, 6.22, 4.44);
canopy(0, 50.41, -92.32, 8.64, 5.3, 1.6, true);
sign(0, 49.38, -91.18, "青雲劍宗", 3.4, 0.91);
for (let s of [-1, 1]) {
  let x = 13 * s;
  for (let j = 0; j < 2; j++) {
    let Z = -83,
      Y = 48.34 + 5.6 * j,
      X = x + s * j * 0.625;
    box(X, Y, Z, 0.25, 2.55, 4.58, dark);
    box(X - s * 0.14, Y, Z, 0.08, 2.26, 4.32, 0xcdab76, stone);
    for (let i = -10; i <= 10; i++) box(X - s * 0.21, Y, Z + i * 0.21, 0.07, 2.3, 0.053, wood);
    for (let i of [-1, 1]) box(X - s * 0.23, Y + i * 0.81, Z, 0.1, 0.085, 4.56, red);
  }
}
seed = savedSeed;

const smoke = [];
for (let x of [-5, 5]) {
  let y = 45.6,
    z = -88;
  shade(x, y, z, 4, 4);
  for (let a of [-1, 1]) {
    cy(x + a * 0.52, y + 0.48, z, 0.2, 0.96, 0x525043, brass);
    ball(x + a * 1.12, y + 1.46, z, 0.14, 0.19, 0.25, gold, brass);
  }
  ball(x, y + 1, z, 2.2, 1.32, 2.2, 0x415347, brass);
  for (let r of [0.556, 0.772]) {
    coil(x, y + 1.091, z, 1.079, 0.037, brassDark, brass);
    coil(x, y + r, z, r === 0.556 ? 0.826 : 1.024, 0.041, brassDark, brass);
  }
  for (let s of [-1, 1]) {
    coil(x + 1.11 * s, y + 1.478, z, 0.329, 0.073, 0x826030, brass, [0, 0, 0]);
    ball(x + s * 0.535, y + 0.102, z, 0.291, 0.153, 0.284, brassDark, brass, 58);
  }
  cy(x, y + 1.56, z, 2.12, 0.15, gold, brass);
  for (let j = -2; j <= 2; j++) cy(x + j * 0.11, y + 1.95, z, 0.035, 0.84, red);
  smoke.push([x, y + 2.3, z]);
}

// Turned stoneware, willow baskets and shop fittings. All dimensions in metres.
const jarShapes = [
  [
    [0.006, 0],
    [0.26, 0],
    [0.265, 0.058],
    [0.244, 0.082],
    [0.342, 0.25],
    [0.374, 0.48],
    [0.35, 0.655],
    [0.279, 0.758],
    [0.163, 0.795],
    [0.143, 0.845],
    [0.173, 0.857],
    [0.174, 0.901],
    [0.128, 0.901],
    [0.122, 0.81],
  ],
  [
    [0, 0],
    [0.217, 0],
    [0.22, 0.06],
    [0.272, 0.19],
    [0.304, 0.565],
    [0.3, 0.723],
    [0.267, 0.815],
    [0.204, 0.851],
    [0.205, 0.89],
    [0.228, 0.906],
    [0.228, 0.958],
    [0.184, 0.958],
    [0.18, 0.8],
  ],
  [
    [0, 0],
    [0.331, 0],
    [0.32, 0.07],
    [0.381, 0.106],
    [0.44, 0.404],
    [0.452, 0.591],
    [0.419, 0.7],
    [0.365, 0.753],
    [0.388, 0.77],
    [0.388, 0.84],
    [0.341, 0.84],
    [0.33, 0.65],
  ],
].map((p) => lathe(p, 22));
const seaGreen = 0x699b8c,
  indigo = 0x2a5360,
  ivory = 0xf5e5bc,
  terra = 0x9c5335;
const cupG = lathe(
  [
    [0.01, 0],
    [0.29, 0],
    [0.29, 0.097],
    [0.25, 0.143],
    [0.415, 0.36],
    [0.5, 0.78],
    [0.456, 0.79],
    [0.37, 0.349],
    [0.24, 0.145],
    [0.01, 0.145],
  ],
  16,
);
function pot(x, y, z, k = 1, c = terra, type = 0, sealed = false) {
  let h = [0.901, 0.958, 0.84][type],
    rim = [0.174, 0.227, 0.387][type];
  put(jarShapes[type], glaze, c, x, y, z, k, k, k, 0, 64);
  cy(x, y + (h - 0.089) * k, z, rim * 1.65, 0.009, 0x211d16, plain, 53);
  coil(x, y + (h - 0.005) * k, z, rim * k, 0.014 * k, c === ivory ? indigo : brassDark, glaze);
  if (sealed) {
    cy(x, y + (h + 0.017) * k, z, 2.32 * rim * k, 0.074 * k, 0x8f4625, timber, 54);
    put(tasselG, silk, 0x9d3622, x, y + (h - 0.03) * k, z, 2.85 * rim * k, 0.141 * k, 2.85 * rim * k, 0, 56);
    cy(x, y + (h - 0.036) * k, z, rim * 2.72 * k, 0.026 * k, cream, plain, 48);
  }
  if (k > 0.44) {
    shade(x, y, z, k * 1.57, k * 1.57);
    for (let j of [-1, 1]) {
      let ring = type === 1 ? 0.302 : type === 2 ? 0.448 : 0.37;
      coil(x, y + (0.52 + j * 0.024) * k, z, ring * k, 0.014 * k, c === ivory ? indigo : 0xcdac6d, glaze);
      if (type === 0) coil(x + j * 0.277 * k, y + 0.706 * k, z, 0.087 * k, 0.023 * k, c, glaze, [0, 0, 0], 29);
    }
  }
}
function teaBowl(x, y, z, k = 0.14) {
  put(cupG, glaze, ivory, x, y, z, k, k, k, 0, 34);
  cy(x, y + k * 0.53, z, k * 0.78, 0.009, 0x8b4c1f, glaze, 34);
  cy(x, y + k * 0.72, z, k * 1.01, 0.01, indigo, glaze, 34);
}
function teaService(x, y, z) {
  board(x, y + 0.025, z, 0.91, 0.042, 0.51, dark);
  for (let i = -5; i <= 5; i++) box(x + 0.073 * i, y + 0.058, z, 0.055, 0.028, 0.423, cedar, timber, 0, 33);
  let c = 0x83513b;
  ball(x, y + 0.183, z, 0.321, 0.218, 0.29, c, glaze, 48);
  cy(x, y + 0.299, z, 0.208, 0.042, c, glaze, 42);
  ball(x, y + 0.343, z, 0.062, 0.062, 0.062, c, glaze, 42);
  coil(x - 0.164, y + 0.21, z, 0.093, 0.019, c, glaze, [0, 0, 0]);
  line(V(x + 0.09, y + 0.142, z), V(x + 0.212, y + 0.213, z), 0.074, c, glaze, 39);
  line(V(x + 0.209, y + 0.211, z), V(x + 0.246, y + 0.292, z), 0.046, c, glaze, 39);
  for (let a of [-1, 1]) for (let b of [-1, 1]) teaBowl(x + 0.327 * a, y + 0.074, z + 0.119 * b);
}
function table(x, y, z, w = 2, d = 1) {
  for (let i = -1; i <= 1; i++)
    board(x, y + 0.86, z + (i * d) / 3, w, 0.104, d / 3 - 0.008, i === 0 ? cedar : wood);
  for (let a of [-1, 1]) {
    box(x, y + 0.735, z + a * (d / 2 - 0.13), w - 0.23, 0.122, 0.092, wood);
    box(x, y + 0.69, z + a * (d / 2 - 0.13), w - 0.22, 0.024, 0.105, brassDark);
    for (let b of [-1, 1]) {
      let X = x + a * (w / 2 - 0.13),
        Z = z + b * (d / 2 - 0.13);
      box(X, y + 0.421, Z, 0.102, 0.84, 0.102, frameBrown);
      box(X, y + 0.062, Z, 0.125, 0.124, 0.125, iron, brass, 0, 42);
      beam(V(X, y + 0.54, Z), V(X - a * 0.24, y + 0.78, Z), 0.072, wood);
    }
    box(x + a * (w / 2 - 0.13), y + 0.268, z, 0.086, 0.062, d - 0.22, wood);
  }
  shade(x, y, z, w * 1.7, d * 2.1);
}
function tea(x, y, z, serving = true) {
  table(x, y, z);
  for (let a of [-1, 1]) {
    board(x, y + 0.46, z + a, 1.58, 0.1, 0.373, wood);
    for (let b of [-1, 1]) {
      box(x + b * 0.578, y + 0.23, z + a, 0.14, 0.45, 0.28, dark);
      box(x, y + 0.315, z + a + b * 0.088, 1.34, 0.121, 0.062, cedar);
    }
    shade(x, y, z + a, 2, 0.72);
  }
  if (serving) teaService(x, y + 0.916, z);
}
const reed = 0xc7995c,
  hemp = 0xb8925c;
let weave = tex(256, (g, n) => {
  for (let i = 0; i < 32; i++)
    for (let j = 0; j < 26; j++) {
      let v = Math.round(158 + N(i, j) * 81);
      g.fillStyle = "rgb(" + [v, v, v] + ")";
      g.fillRect(i * 8, j * 10, 8, 10);
      g.fillStyle = "#220d0573";
      g.fillRect(i * 8, j * 10, (i + j) % 2 ? 8 : 1, (i + j) % 2 ? 2 : 10);
    }
});
const wicker = new T.MeshStandardMaterial({ map: weave, side: T.DoubleSide });
const hamper = lathe(
  [
    [0, 0],
    [0.336, 0],
    [0.407, 0.135],
    [0.495, 0.541],
    [0.493, 0.629],
  ],
  18,
);
function basket(x, y, z, k = 0.72, crop = 0, handle = false) {
  put(hamper, wicker, reed, x, y, z, k, k, k, 0, 57);
  for (let h of [0.1, 0.545, 0.623])
    cy(x, y + h * k, z, k * (h < 0.2 ? 0.809 : 1.04), 0.042 * k, 0x92663b, timber, 46);
  shade(x, y, z, k * 1.61, k * 1.61);
  if (handle)
    for (let j = 0; j < 12; j++) {
      let p = (t) => V(x + cos((t * PI) / 12) * 0.457 * k, y + (0.61 + 0.488 * sin((t * PI) / 12)) * k, z);
      line(p(j), p(j + 1), 0.038 * k, reed, timber, 35);
    }
  if (crop)
    for (let j = 0; j < 21; j++) {
      let a = j * 2.4,
        b = 0.081 * sqrt(j);
      ball(
        x + k * b * cos(a),
        y + k * (0.826 - b * 0.46 + sin(a) * 0.026),
        z + k * b * sin(a),
        0.207 * k,
        0.209 * k,
        0.197 * k,
        C(crop).multiplyScalar(0.69 + 0.49 * N(j, x)),
        plain,
        41,
      );
    }
}
function crate(x, y, z, k = 1) {
  for (let j = 0; j < 5; j++)
    box(
      x,
      y + (0.063 + j * 0.137) * k,
      z,
      k * 0.99,
      k * 0.127,
      k * 0.712,
      j % 2 ? 0x9d6e48 : 0xac8050,
      dockMat,
      0,
      58,
    );
  for (let a of [-1, 1]) {
    for (let b of [-1, 1])
      box(
        x + 0.424 * k * a,
        y + 0.34 * k,
        z + b * 0.364 * k,
        k * 0.088,
        k * 0.68,
        k * 0.074,
        0x66432a,
        timber,
        0,
        55,
      );
    beam(
      V(x - 0.358 * k, y + 0.044 * k, z + 0.376 * k * a),
      V(x + 0.358 * k, y + 0.635 * k, z + 0.376 * k * a),
      0.069 * k,
      0x6c492d,
    );
  }
  shade(x, y, z, 1.64 * k, 1.52 * k);
}
function sack(x, y, z, k) {
  put(sackGeo, wicker, 0xd5ba88, x, y, z, k, k, k, 0, 56);
  cy(x, y + 0.71 * k, z, 0.211 * k, 0.066 * k, 0x725338, timber, 48);
  shade(x, y, z, k * 1.44, k * 1.54);
}
const sackGeo = lathe(
  [
    [0, 0],
    [0.269, 0],
    [0.337, 0.11],
    [0.374, 0.41],
    [0.31, 0.587],
    [0.077, 0.721],
    [0.17, 0.839],
    [0, 0.82],
  ],
  17,
);
for (let i = 0, p = sackGeo.attributes.position; i < p.count; i++) {
  let a = p.getX(i),
    b = p.getY(i),
    d = p.getZ(i);
  p.setXYZ(i, a * (0.943 + 0.11 * sin(d * 51)) + b * b * 0.13, b + 0.044 * sin(a * 42) * b, d * 0.86);
}
sackGeo.computeVertexNormals();

// Ink on silk, displayed between the tea cabinets.
const inkPainting = tex(512, (g, n) => {
  g.fillStyle = "#decbaa";
  g.fillRect(0, 0, n, n);
  for (let j = 0; j < 6; j++) {
    g.fillStyle = ["#a5a593", "#879388", "#78867b", "#576963", "#374f4d", "#1d3336"][j];
    g.beginPath();
    g.moveTo(0, n);
    for (let x = 0; x <= n; x++) {
      let y = 129 + 63 * j + (N(x * 0.016, j + 2) - 0.5) * 162 + N(x * 0.12, j) * 31 + N(x * 0.58, j) * 8;
      g.lineTo(x, y);
      if (j > 2 && x % 11 === 0) {
        g.fillRect(x, y - 20, 1, 22);
        for (let t = 0; t < 6; t++) g.fillRect(x - t, y - 21 + 3 * t, t * 2 + 1, 3);
      }
    }
    g.lineTo(n, n);
    g.fill();
    let fog = g.createLinearGradient(0, 130 + j * 65, 0, 270 + j * 65);
    fog.addColorStop(0, "#ecdfbb00");
    fog.addColorStop(1, "#ecdfbbb2");
    g.fillStyle = fog;
    g.fillRect(0, 0, n, n);
  }
  g.fillStyle = "#99372e";
  g.beginPath();
  g.arc(368, 91, 33, 0, tau);
  g.fill();
  g.fillRect(55, 144, 20, 21);
  g.fillStyle = "#2d3332";
  g.font = "34px KaiTi,serif";
  [..."遠山雲"].forEach((v, i) => g.fillText(v, 49, 57 + i * 35));
  for (let i = 0; i < 11; i++) {
    let x = 133 + 27 * i,
      y = 88 + N(i, 21) * 51;
    g.beginPath();
    g.moveTo(x - 9, y - 4);
    g.lineTo(x, y);
    g.lineTo(x + 8, y - 5);
    g.lineTo(x, y + 2);
    g.fill();
  }
});
const scrollMat = new T.MeshBasicMaterial({ map: inkPainting, color: 0xddcfb1 });
function scroll(x, y, z, w, h) {
  box(x, y, z, w, h, 0.054, 0x72613e);
  put(plane, scrollMat, 0xffffff, x, y, z + 0.038, w - 0.176, h - 0.382, 1, 0, 68);
  for (let a of [-1, 1])
    line(V(x - w * 0.58, y + a * h * 0.5, z), V(x + w * 0.58, y + a * h * 0.5, z), 0.082, dark, timber, 55);
}
function shelves(x, y, z, apothecary) {
  box(x, y + 1.25, z, 2.5, 2.53, 0.079, 0x45281e);
  for (let j of [-1, 0, 1]) box(x + j * 1.192, y + 1.25, z + 0.23, 0.091, 2.5, 0.511, 0x75482d);
  for (let j = 0; j < 5; j++) {
    let Y = y + 0.2 + j * 0.565;
    box(x, Y, z + 0.198, 2.57, 0.082, 0.588, cedar);
    if (j === 4) break;
    for (let i = 0; i < 6; i++) {
      let X = x + (i - 2.5) * 0.381;
      if (apothecary || j === 0) {
        box(X, Y + 0.277, z + 0.206, 0.363, 0.462, 0.385, wood);
        box(X, Y + 0.368, z + 0.408, 0.207, 0.098, 0.028, cream);
        ball(X, Y + 0.207, z + 0.426, 0.091, 0.082, 0.106, gold, brass, 46);
      } else {
        let c = [seaGreen, terra, ivory, indigo][(i + j) % 4];
        if ((i + j) % 4 === 1) {
          for (let k = 0; k < 3; k++)
            board(X, Y + 0.083 + 0.081 * k, z + 0.264, 0.302, 0.069, 0.311, k % 2 ? indigo : cream);
        } else pot(X, Y + 0.042, z + 0.254, 0.347 + 0.109 * N(i, j), c, i % 2, i % 3 === 0);
      }
    }
  }
}
function shop(x, z, name) {
  let y = 1.98,
    teaRoom = ["煙雨樓", "聽雨茶舍", "雲來客棧", "春"].includes(name);
  if (name !== "鐵鋪") {
    for (let i = -11; i <= 11; i++) {
      let Z = z + i * 0.286;
      box(x, y + 0.013, Z, 8.8, 0.021, 0.28, C(0x885338).multiplyScalar(0.73 + 0.33 * N(i, x)), dockMat, 0, 59);
    }
  }
  if (teaRoom || name === "酒") {
    for (let a of [-1, 1]) {
      for (let b of [-1, 1])
        tea(x + a * 2.38, y + 0.03, z + b * 1.43, !(x === 11 && z === 3 && a === -1 && b === 1));
      shelves(x + a * 2.738, y, z - 3.274, false);
      lantern(x + a * 2.29, y + 2.402, z - 0.2, 0.72, 2.931);
    }
    scroll(x, y + 1.715, z - 3.224, 2.02, 2.463);
    board(x, y + 0.5, z - 2.92, 2.582, 0.1, 0.667, wood);
    for (let a of [-1, 1]) box(x + a * 1.07, y + 0.264, z - 2.92, 0.105, 0.53, 0.559, dark);
    pot(x - 0.84, y + 0.55, z - 2.92, 0.49, ivory, 1);
  } else if (name !== "鐵鋪") {
    for (let a of [-1, 1]) {
      shelves(x + a * 2.54, y, z - 3.28, name === "百草堂");
      table(x + a * 2.59, y, z + 1.17, 2.91, 1.19);
      for (let k = -1; k <= 1; k++) {
        let X = x + a * 2.59 + k * 0.84;
        if (name === "布莊")
          for (let j = 0; j < 5; j++)
            board(
              X,
              y + 0.99 + j * 0.128,
              z + 1.2,
              0.737,
              0.12,
              0.864,
              [indigo, cream, red, jade, 0xe4a754][(j + 1 + k) % 5],
            );
        else if (name === "米行" || name === "漁" || name === "百草堂")
          basket(X, y + 0.934, z + 1.17, 0.704, [0x934c33, 0xdec487, 0xd49643][k + 1]);
        else pot(X, y + 0.93, z + 1.14, 0.74, k ? ivory : jade, k + 1);
      }
      for (let i = 0; i < 3; i++) crate(x + a * 3.34, y + 0.04, z - 1.69 + i * 0.773);
    }
    scroll(x, y + 1.654, z - 3.24, 1.79, 2.45);
  }
  for (let a of [-1, 1]) {
    let X = x + a * 3.49,
      Z = z + 4.96;
    if (name === "米行" || name === "渡口") {
      sack(X, 1.52, Z, 1.113);
      sack(X - a * 0.8, 1.52, Z + 0.07, 0.91);
      crate(X + a * 0.81, 1.52, Z, 0.86);
    } else if (name === "酒" || name === "陶坊") {
      pot(X, 1.52, Z, 1.22, 0x64321e, 2, true);
      pot(X - a * 0.87, 1.52, Z, 0.82, 0x522719, 0, true);
    } else if (teaRoom || name === "百草堂") {
      pot(X, 1.52, Z, 0.86, ivory, 2);
      if (a < 0) basket(X + 0.87, 1.52, Z, 0.7, 0xb64721, true);
      else pot(X - 0.71, 1.52, Z + 0.028, 0.59, seaGreen, 1);
    } else {
      crate(X, 1.52, Z, 0.816);
      basket(X, 2.078, Z, 0.67, 0xd58d3f, true);
      basket(X - a * 0.81, 1.52, Z, 0.71, 0x769253);
    }
  }
}
const awningCloth = tex(256, (g, n) => {
  g.fillStyle = "#e7e3d9";
  g.fillRect(0, 0, n, n);
  g.fillStyle = "#76695241";
  for (let i = 0; i < n; i += 4) {
    g.fillRect(i, 0, 1, n);
    g.fillRect(0, i, n, 1);
  }
  g.fillStyle = "#f9edc9";
  for (let y of [6, 15, 236, 247]) g.fillRect(0, y, n, 3);
});
const linen = new T.MeshLambertMaterial({ map: awningCloth, side: T.DoubleSide });
wind(linen, 0.013);
const clothG = new T.PlaneGeometry(1, 1, 16, 5);
for (let p = clothG.attributes.position, i = 0; i < p.count; i++) {
  let x = p.getX(i),
    y = p.getY(i);
  p.setZ(i, 0.048 * sin(x * tau * 3) + 0.04 * cos(x * 13 + y));
}
clothG.computeVertexNormals();
function awning(x, y, z, w, n, c) {
  let l = w / n;
  for (let j = 0; j < n; j++) {
    let X = x - w * 0.5 + (j + 0.5) * l;
    put(
      clothG,
      linen,
      C(c).multiplyScalar(0.88 + 0.18 * N(x, j)),
      X,
      y,
      z + 0.596,
      l + 0.02,
      1.26,
      1,
      [-1.22, 0, 0],
    );
    put(clothG, linen, c, X, y - 0.41, z + 1.186, l - 0.017, 0.416, 0.68);
    box(X, y - 0.562, z + 1.244, l * 0.95, 0.016, 0.013, cream, timber, 0, 48);
  }
  for (let h of [-0.215, 0.205]) box(x, y + h, z + (h < 0 ? 1.175 : 0.021), w + 0.37, 0.071, 0.081, dark);
  for (let a of [-1, 1])
    beam(V(x + a * 0.478 * w, y - 0.73, z), V(x + a * 0.478 * w, y - 0.19, z + 1.2), 0.072, wood);
}
function pennant(x, y, z, text, c, ink) {
  let h = text.length * 0.406 + 0.32;
  box(x, y + h * 0.5 + 0.17, z - 0.61, 0.09, 0.091, 1.64, dark);
  box(x, y + h * 0.5 + 0.093, z, 0.78, 0.076, 0.086, cedar);
  for (let a of [-1, 1]) cy(x + a * 0.241, y + h * 0.5 + 0.085, z, 0.038, 0.253, brassDark, brass, 50);
  box(x, y, z, 0.627, h + 0.11, 0.042, c, linen);
  sign(x, y, z + 0.034, text, 0.587, h, true, "#" + c.toString(16).padStart(6, "0"), ink);
  box(x, y - h * 0.5 - 0.042, z, 0.718, 0.058, 0.055, brassDark);
  for (let a of [-1, 1])
    put(tasselG, timber, 0xb23322, x + a * 0.28, y - h * 0.5 - 0.151, z, 0.079, 0.243, 0.079, 0, 53);
}
for (let [X, Z, caption, c, ink] of [
  [11, 3, "龍井新茶", 0xe4c78d, "#333922"],
  [-11, 3, "雲來客棧", 0x7c2722, "#f4d697"],
  [-23, 3, "本草", 0x293c35, "#ebe4b4"],
  [11, 22, "煙雨樓", 0x662b21, "#ffd889"],
  [-11, 22, "陳年佳釀", 0xe5c486, "#3d2c2b"],
  [23, 22, "江南香米", 0x345357, "#ffe6a7"],
  [-23, 22, "綾羅綢緞", 0x60445b, "#eadfc9"],
]) {
  pennant(X - 4.41, 4.19, Z + 5.18, caption, c, ink);
  if ([11, -11, -23].includes(X)) {
    for (let s of [-1, 1]) {
      let x = X + s * (Z === 22 && X === 11 ? 3.647 : 3.4);
      lantern(x, 3.817, Z + 4.72, 0.586);
      box(x, 4.67, Z + 4.72, 0.069, 0.734, 0.066, brassDark);
    }
  }
  if ((X === 11 && Z === 22) || (X === -11 && Z === 3)) {
    for (let side of [-1, 1]) {
      let x = X + side * 2.658,
        h = X === 11 ? 9.94 : 9;
      awning(x, h, Z + 3.21, 2.113, 4, X === 11 ? 0x475f57 : 0xb47844);
      for (let i of [-1, 1]) lantern(x + 0.642 * i, h - 0.927, Z + 4.388, 0.66, 1.08);
    }
  }
  if (X === 23 || X === -23 || (X === -11 && Z === 22))
    for (let a of [-1, 1]) awning(X + a * 2.834, 4.412, Z + 3.59, 2.32, 4, c);
  if (X === 11 && Z === 3) {
    for (let a of [-1, 1]) awning(X + a * 2.867, 4.741, Z + 3.29, 1.81, 4, 0x39645d);
  }
}

paving(0, 1.52, 12, 64, 32);
paving(0, 1.52, 58, 60, 14);
for (let [x, z, n, name] of [
  [-23, 3, 1, "百草堂"],
  [-11, 3, 2, "雲來客棧"],
  [11, 3, 1, "聽雨茶舍"],
  [23, 3, 1, "鐵鋪"],
  [-23, 22, 2, "布莊"],
  [-11, 22, 1, "酒"],
  [11, 22, 2, "煙雨樓"],
  [23, 22, 1, "米行"],
  [-22, 56, 1, "漁"],
  [-10, 56, 2, "渡口"],
  [11, 56, 1, "春"],
  [23, 56, 1, "陶坊"],
]) {
  hall(
    x,
    1.52,
    z,
    name === "煙雨樓" ? 9.66 : name === "米行" ? 8.1 : name === "酒" ? 7.95 : 9,
    7,
    n,
    name,
    name === "鐵鋪",
  );
  shop(x, z, name);
}
// Bamboo painted in ink on a round silk panel by the game table.
const bambooStudy = tex(512, (g, n) => {
  g.fillStyle = "#ddc9a3";
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = i % 2 ? "#fff2c61c" : "#39251710";
    g.fillRect(N(i, 26) * n, N(i, 27) * n, 1 + N(i, 28) * 4, 0.9);
  }
  for (let j = 0; j < 5; j++) {
    let start = [64, 190, 0, 82, 52][j],
      slope = [0.55, -0.16, 0.63, 0.42, -0.027][j];
    g.fillStyle = g.strokeStyle = ["#929079", "#787a66", "#505c4c", "#233b33", "#354438"][j];
    for (let k = 0; k < 6; k++) {
      let x = start + slope * 100 * k,
        y = 525 - 100 * k - 18 * N(k, j);
      g.lineWidth = 5 + j * 0.71;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 100 * slope, 428 - 100 * k - 18 * N(k + 1, j));
      g.stroke();
      g.lineWidth = 2;
      for (let i of [-1, 1]) {
        let dx = 102 * N(k, 6 + j) + 53,
          dy = 66 * N(j, 8 + k);
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + i * dx * 0.6, y - dy, x + i * dx, y - dy + 6);
        g.stroke();
        for (let b = 0; b < 10; b++) {
          let u = 0.34 + 0.063 * b,
            X = x + i * dx * u * (1.2 - 0.2 * u),
            Y = y - dy * u * (2 - u) + 6 * u * u;
          let a = N(b + 2 * k, j * 11 + b) * 2.7 - 1.1;
          g.save();
          g.translate(X, Y);
          g.rotate(i * a);
          g.scale(i * (0.49 + N(b, j) * 0.6), 1);
          g.beginPath();
          g.moveTo(0, 0);
          g.quadraticCurveTo(42, -13, 74, 18);
          g.quadraticCurveTo(34, 3, 0, 0);
          g.fill();
          g.restore();
        }
      }
    }
  }
  g.fillStyle = "#31352f";
  g.font = "36px KaiTi,serif";
  for (let [i, v] of [..."清風"].entries()) g.fillText(v, 367, 139 + i * 40);
  g.fillStyle = "#a13825";
  g.fillRect(373, 193, 20, 20);
  g.fillStyle = "#dbc7a1";
  g.font = "16px KaiTi,serif";
  g.fillText("竹", 375, 208);
});
const silkPanel = new T.MeshLambertMaterial({ map: bambooStudy });
put(new T.CircleGeometry(0.697, 48), silkPanel, 0xffffff, 6.668, 3.907, 3, 1, 1, 1, PI / 2, 48);
for (let [r, t, c, m] of [
  [0.731, 0.059, dark, timber],
  [0.683, 0.011, brassDark, brass],
  [0.757, 0.014, cedar, timber],
])
  coil(6.681, 3.907, 3, r, t, c, m, [0, PI / 2, 0], 46);
for (let a of [-1, 1]) {
  let X = 11 + a * 4.365;
  for (let y of [2.1, 2.635, 2.733, 5.066]) box(X, y, 3, 0.134, y === 2.1 ? 0.121 : 0.055, 6.69, dark);
  for (let i = 0; i < 21; i++)
    board(X, 2.379, -0.211 + 0.319 * i, 0.086, 0.42, 0.306, i % 2 ? wood : cedar, timber, 0, 40);
}

// The unfinished game by the teahouse window.
const goBoard = tex(512, (g, n) => {
  g.fillStyle = "#d5a465";
  g.fillRect(0, 0, n, n);
  for (let i = 0; i < 250; i++) {
    g.fillStyle = "#56241113";
    g.fillRect(0, N(i, 1) * n, n, 1);
  }
  g.fillStyle = "#421f0f";
  for (let j = 0; j < 13; j++) {
    g.fillRect(27 + 38 * j, 27, 2, 458);
    g.fillRect(27, 27 + 38 * j, 458, 2);
  }
  for (let x of [3, 6, 9]) for (let z of [3, 6, 9]) g.fillRect(x * 38 + 24, z * 38 + 24, 8, 8);
});
const goMat = new T.MeshLambertMaterial({ map: goBoard });
const stoneBowl = lathe(
  [
    [0.01, 0],
    [0.287, 0],
    [0.317, 0.085],
    [0.441, 0.21],
    [0.486, 0.37],
    [0.47, 0.52],
    [0.41, 0.611],
    [0.412, 0.686],
    [0.364, 0.686],
    [0.366, 0.602],
    [0.411, 0.477],
    [0.374, 0.287],
    [0.224, 0.126],
    [0.001, 0.123],
  ],
  24,
);
function gameBoard(x, y, z) {
  board(x, y + 0.04, z, 0.777, 0.077, 0.777, 0xac7538);
  put(plane, goMat, 0xffffff, x, y + 0.081, z, 0.762, 0.762, 1, [-PI / 2, 0, 0], 42);
  for (let j = 0; j < 13; j++)
    for (let i = 0; i < 13; i++) {
      if (N(j * 4, i + 61) < 0.72) continue;
      ball(
        x + (j - 6) * 0.0565,
        y + 0.093,
        z + (i - 6) * 0.0565,
        0.05,
        0.027,
        0.05,
        N(i, j) > 0.52 ? 0xe8e1cb : 0x171b19,
        glaze,
        33,
      );
    }
  for (let s of [-1, 1]) {
    put(stoneBowl, glaze, 0x744022, x + s * 0.591, y, z + 0.16 * s, 0.279, 0.21, 0.279, 0, 33);
    coil(x + s * 0.591, y + 0.142, z + 0.16 * s, 0.111, 0.007, brassDark, brass);
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++)
        ball(
          x + s * 0.591 + j * 0.05,
          y + 0.14,
          z + 0.16 * s + i * 0.05,
          0.051,
          0.034,
          0.051,
          s > 0 ? 0xf6edda : 0x181616,
          glaze,
          31,
        );
  }
}
for (let a of [-1, 1]) {
  // Thin projecting wooden couplets below the lintel.
  for (let [z, name] of [
    [3, a === 1 ? "一簾春雨半窗山" : "兩袖清風一盞茶"],
    [22, a === 1 ? "一江煙雨入樓來" : "兩岸青山隨水去"],
  ]) {
    let X = 11 + a * (z === 22 ? 1.61 : 1.5);
    board(X, 3.588, z + 3.691, 0.314, 2.06, 0.096, 0x38251c);
    sign(X, 3.588, z + 3.747, name, 0.281, 2.008, true, "#613126", "#efe2ac");
  }
  if (a === 1)
    for (let j = 0; j < 3; j++) {
      let Y = 2.137 + j * 0.126;
      board(11.74, Y, 0.11, 0.531, 0.112, 0.394, j === 1 ? cream : indigo);
      box(11.74, Y, 0.314, 0.476, 0.082, 0.02, cream);
    }
  // The lower blind is tied to a dowel above the open balcony.
  for (let x of [11, -11]) {
    let Y = x === 11 ? 10.351 : 9.48,
      Z = x === 11 ? 25.014 : 6.018;
    for (let i = 0; i < 12; i++) {
      box(x + a * 1.972, Y - i * 0.046, Z, 1.856, 0.042, 0.066, i % 2 ? 0x9a693e : 0xac814d, timber, 0, 52);
    }
    for (let b of [-1, 1])
      box(x + a * 1.972 + b * 0.611, Y - 0.249, Z + 0.038, 0.03, 0.591, 0.023, dark, timber, 0, 49);
  }
}
gameBoard(8.62, 2.931, 4.435);
for (let s of [-1, 1]) {
  board(13.325, 2.948, 4.42 + s * 0.323, 1.03, 0.022, 0.221, cream);
  for (let j = 0; j < 3; j++)
    box(13.12 + 0.068 * j, 2.961, 4.42 + s * 0.323, 0.024, 0.006, 0.146, 0x43332a, timber, 0, 24);
}
// Waiting bench beside the ferry steps.
for (let x of [4.734, -6.32]) {
  board(x, 1.863, 29.699, 2.38, 0.106, 0.529, cedar);
  for (let a of [-1, 1]) {
    box(x + a * 0.832, 1.579, 29.699, 0.152, 0.437, 0.383, wood);
    box(x + a * 1.031, 1.85, 29.891, 0.11, 0.864, 0.124, dark);
  }
  board(x, 2.224, 29.891, 2.26, 0.134, 0.121, cedar);
  basket(x - 0.721, 1.92, 29.697, 0.412, 0, true);
}

seed = 3741541335;
for (let x of [-26, -17, -7, 7, 17, 26]) {
  let z = 15;
  table(x, 1.52, z, 3.7, 1.63);
  for (let a of [-1, 1]) cy(x + a * 1.76, 2.89, z, 0.096, 2.8);
  let c = x < 0 ? 0x9b5339 : 0x3d6963;
  awning(x, 4.03, z - 0.052, 3.99, 7, c);
  board(x, 4.078, z - 0.622, 3.96, 0.065, 1.29, c, linen, [-0.241, 0, 0]);
  for (let i = -3; i <= 3; i++) put(clothG, linen, c, x + i * 0.56, 3.727, z - 1.241, 0.546, 0.386, 0.692);
  box(x, 3.881, z - 1.206, 4.124, 0.066, 0.094, dark);
  for (let a of [-1, 1]) beam(V(x + 1.738 * a, 3.489, z), V(x + 1.738 * a, 3.903, z - 1.26), 0.063, wood);
  for (let i = -2; i <= 2; i++)
    basket(x + i * 0.686, 2.447, z, 0.655, [0x82a64b, 0xb64521, 0xf3a940, 0xc9af68, 0xa73723][i + 2]);
  crate(x - 1.41, 1.52, z);
  sack(x + 1.18, 1.52, z, 0.797);
}

seed = 1951458021;
for (let i = -3; i <= 3; i++) {
  let x = i * 7,
    y = 6.1 - 1.3 * cos(i * 0.57);
  lantern(x, y - 0.65, 11, 1, 0.65);
  if (i < 3) line(V(x, y, 11), V(x + 7, 6.1 - 1.3 * cos((i + 1) * 0.57), 11), 0.044, dark);
}
for (let x of [-21, 21]) cy(x, 4.06, 11, 0.18, 5.15);
// A fitted arch with a dark soffit, a projecting ring of voussoirs and laid flagstones.
function moonBridge(x, z, len) {
  const H = (t) => 1.52 + 2.76 * (1 - (t / 12) ** 2),
    S = (t) => 3.27 - 3.27 * (t / 9) ** 2;
  const masonry = [],
    uv = [],
    colors = [],
    indices = [];
  function face(a, b, c, d, C0) {
    let i = masonry.length / 3;
    for (let p of [a, b, c, d]) {
      masonry.push(...p);
      colors.push(...C0.toArray());
    }
    let w = V(...a).distanceTo(V(...b)),
      h = V(...a).distanceTo(V(...d));
    uv.push(0, 0, w, 0, w, h, 0, h);
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  function ashlar(a, b, l, r, low, high, c) {
    let vertices = (t) => [
      [l, low(t), t],
      [r, low(t), t],
      [r, high(t), t],
      [l, high(t), t],
    ];
    let A = vertices(a),
      B = vertices(b);
    face(...A, c);
    face(...B.reverse(), c);
    B.reverse();
    for (let j = 0; j < 4; j++)
      face(A[j], B[j], B[(j + 1) % 4], A[(j + 1) % 4], c.clone().multiplyScalar([0.58, 1, 1.04, 1][j]));
  }
  for (let i = 0; i < 35; i++) {
    let a = -12 + (24 * i) / 35,
      b = a + 24 / 35;
    let c = C(0x938f82).multiplyScalar(0.71 + 0.36 * N(i, 3));
    ashlar(a, b, -2.18, 2.18, S, (t) => H(t) - 0.18, C(0x676a69));
    for (let sign of [-1, 1]) {
      ashlar(a + 0.01, b - 0.01, sign * 2.165, sign * 2.288, S, (t) => H(t) - 0.19, c);
      ashlar(
        a + 0.012,
        b - 0.012,
        sign * 2.205,
        sign * 2.378,
        S,
        (t) => S(t) + (i === 17 ? 0.79 : 0.5),
        C(i === 17 ? 0xc2ad86 : 0xb4b09f).multiplyScalar(0.84 + 0.24 * N(3, i)),
      );
    }
  }
  let g = new T.BufferGeometry();
  for (let [key, list, k] of [
    ["position", masonry, 3],
    ["color", colors, 3],
    ["uv", uv, 2],
  ])
    g.setAttribute(key, new T.Float32BufferAttribute(list, k));
  g.setIndex(indices);
  g.computeVertexNormals();
  let shell = new T.Mesh(g, archMat);
  shell.position.set(x, 0, z);
  shell.castShadow = shell.receiveShadow = true;
  scene.add(shell);
  for (let i = 0; i < 64; i++) {
    let t = -12 + (i + 0.5) * 0.375,
      Y = H(t);
    let c = C(0xafa999).multiplyScalar(0.9 + 0.25 * N(i, 5));
    for (let j = -1; j <= 1; j++) step(x + 1.54 * j, Y - 0.112, z + t, 1.533, 0.225, 0.372, c);
    floor(x, Y, z + t, 4.62, 0.38);
  }
  for (let a of [-1, 1]) {
    let X = x + a * 2.168;
    const v = (t, b) => V(X, H(t) + b, z + t);
    for (let i = 0; i <= 16; i++) {
      let t = -12 + i * 1.5,
        Y = H(t),
        Z = z + t;
      let major = i % 4 === 0;
      put(block, stone, 0x838579, X, Y + 0.53, Z, 0.288, 1.24, 0.288);
      for (let [j, w, c] of [
        [0.19, 0.417, 0x999786],
        [0.91, 0.341, 0xa7a294],
        [1.08, 0.41, 0xc3bcaa],
      ])
        put(block, stone, c, X, Y + j, Z, w, 0.127, w);
      put(moulding, stone, 0xbdb9a7, X, Y + 1.12, Z, 0.34, 0.235, 0.34, 0, 57);
      if (major && i !== 8) stoneLamp(X, Y + 1.27, Z, 0.78);
      else ball(X, Y + 1.39, Z, 0.244, 0.308, 0.244, 0xb7b09e, stone);
      if (i === 16) break;
      for (let j of [0.135, 0.38, 0.895])
        beam(v(t, j), v(t + 1.5, j), j === 0.135 ? 0.273 : 0.136, 0xb6b2a3, stone, 0);
      for (let h of [0.515, 0.76]) beam(v(t, h), v(t + 1.5, h), 0.053, 0x8e9187, stone, 58);
      for (let k of [0.306, 0.75, 1.194]) {
        let q = v(t + k, 0.635);
        box(...q.toArray(), 0.122, 0.487, 0.079, 0x9b9d90, stone);
        if (k === 0.75) {
          box(...q.toArray(), 0.183, 0.307, 0.307, 0xbcb6a4, stone, [PI / 4, 0, 0]);
          ball(...q.toArray(), 0.236, 0.171, 0.171, 0x757b73, stone, 54);
        }
      }
    }
    for (let b of [-1, 1]) {
      let Z = z + b * 10.64;
      for (let i = 0; i < 5; i++) {
        put(block, stone, i < 2 ? 0x565c4c : 0x797e73, X, -0.25 + i * 0.384, Z, 0.65, 0.389, 2.52);
      }
      for (let j = 0; j < 23; j++) {
        let zz = z + b * (9.18 + 2.68 * N(9, j));
        rock(X + a * 0.265, 0.034, zz, 0.457, 0.26 + 0.174 * sin(j), 0.46, 0x475436);
      }
    }
    put(coin, stone, 0x726957, x + a * 2.41, 3.7, z, 0.55, 0.115, 0.55, [0, 0, PI / 2]);
    coil(x + a * 2.479, 3.7, z, 0.222, 0.026, 0xc0b598, stone, [0, PI / 2, 0]);
    for (let i = 0; i < 8; i++)
      ball(
        x + a * 2.48,
        3.7 + 0.115 * sin((i * PI) / 4),
        z + 0.115 * cos((i * PI) / 4),
        0.11,
        0.083,
        0.083,
        brassDark,
        brass,
        44,
      );
  }
}
const archMat = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, map: stone.map });
function stoneLamp(x, y, z, k) {
  put(moulding, stone, 0x7f8479, x, y, z, k * 0.47, k * 0.3, k * 0.47);
  box(x, y + 0.326 * k, z, k * 0.66, k * 0.081, k * 0.66, 0x686f63, stone);
  box(x, y + 0.586 * k, z, k * 0.378, k * 0.486, k * 0.378, 0xffd8a1, lit);
  for (let a of [-1, 1])
    for (let b of [-1, 1])
      box(x + a * k * 0.208, y + 0.59 * k, z + b * k * 0.208, 0.058 * k, 0.47 * k, 0.058 * k, iron);
  for (let i = 0; i < 3; i++)
    box(
      x,
      y + k * (0.85 + i * 0.096),
      z,
      k * (0.79 - 0.226 * i),
      k * 0.105,
      k * (0.79 - 0.226 * i),
      i ? 0x646c64 : 0x4d554c,
      stone,
    );
  ball(x, y + 1.204 * k, z, k * 0.187, k * 0.28, k * 0.187, brassDark, brass, 64);
  let m = new T.Sprite(glow);
  m.position.set(x, y + 0.6 * k, z);
  m.scale.setScalar(1.93 * k);
  scene.add(m);
  lod.push([m, 80]);
}

function bridge(x, z, len, alongZ) {
  const width = 1.42,
    n = Math.ceil(len / 0.42),
    d = len / n;
  const pos = (t, h, u) => V(x + (alongZ ? u : t), h, z + (alongZ ? t : u));
  for (let j = 0; j < n; j++) {
    let t = (j + 0.5) * d - len / 2,
      p = pos(t, 1.42, 0);
    board(
      p.x,
      p.y,
      p.z,
      2 * width,
      0.236,
      d - 0.009,
      C(0x835038).multiplyScalar(0.72 + 0.41 * N(x, j)),
      dockMat,
      alongZ ? 0 : PI / 2,
    );
    floor(p.x, 1.54, p.z, alongZ ? width * 2 : d + 0.018, alongZ ? d + 0.018 : width * 2);
  }
  let count = Math.ceil(len / 1.745);
  for (let a of [-1, 1]) {
    let u = a * 1.306;
    for (let i = 0; i <= count; i++) {
      let t = -len / 2 + (i * len) / count;
      let p = pos(t, 1.54, u);
      if (i % 2 === 0 || i === count) {
        cy(p.x, 0.151, p.z, 0.295, 2.821, frameBrown);
        for (let y of [0.24, 1.177]) cy(p.x, y, p.z, 0.317, 0.133, iron, brass, 68);
      }
    }
    for (let v of [-0.278, -0.124])
      beam(pos(-len / 2, 1.54 + v, u), pos(len / 2, 1.54 + v, u), 0.188, dark, timber, 0);
    // Keep the inside of the right-angle junction open.
    let L = len / 2,
      R = len / 2;
    if (x === 45 && a > 0) R -= 1.758;
    if (x === 53 && a < 0) L -= 1.744;
    let A = pos(-L, 1.54, u),
      B = pos(R, 1.54, u);
    rail(A.x, A.y, A.z, B.x - A.x, B.z - A.z, count, wood);
  }
}

for (let x of [0, -26]) moonBridge(x, 39.5, 24);
function rope(a, b, sag, w = 0.032, c = hemp) {
  let p = a;
  for (let i = 1; i <= 12; i++) {
    let t = i / 12,
      q = a.clone().lerp(b, t);
    q.y -= 4 * t * (1 - t) * sag;
    line(p, q, w, c, timber, 52);
    p = q;
  }
}
const ropeTex = tex(256, (g, n) => {
  g.strokeStyle = "#eed6a4";
  g.lineWidth = 2;
  for (let i = -16; i <= 16; i++)
    for (let d of [-1, 1]) {
      g.beginPath();
      g.moveTo(i * 16, 0);
      g.lineTo(i * 16 + d * 256, 256);
      g.stroke();
    }
});
const netMaterial = new T.MeshLambertMaterial({ map: ropeTex, alphaTest: 0.27, side: T.DoubleSide });
const netG = new T.PlaneGeometry(1, 1, 22, 19);
for (let p = netG.attributes.position, i = 0; i < p.count; i++) {
  let u = p.getX(i),
    v = p.getY(i);
  p.setY(i, v - 0.137 * (1 - 4 * u * u) + 0.06 * sin(19 * u) * (0.5 - v));
  p.setZ(i, (0.5 - v) * 0.28 + 0.068 * cos(29 * u));
}
netG.computeVertexNormals();
function dock(x) {
  let base = 1.482;
  for (let i = 0; i < 23; i++) {
    let z = 27 + 0.39 * i;
    board(
      x,
      1.36,
      z,
      3.707 + 0.058 * sin(i * 45),
      0.22,
      0.374,
      C(0x856047).multiplyScalar(0.68 + 0.51 * N(i, x)),
      dockMat,
    );
    for (let s of [-1, 1]) cy(x + 1.418 * s, 1.471, z, 0.045, 0.023, iron, brass, 33);
  }
  for (let s of [-1, 1]) {
    let X = x + s * 1.68;
    box(X, 1.124, 31.298, 0.23, 0.304, 9.042, 0x47392a);
    for (let j = 0; j <= 3; j++) {
      let Z = 27.194 + j * 2.779;
      cy(X, 0.332, Z, 0.282, 3.376, 0x5b4233);
      cy(X, 0.17, Z, 0.291, 0.423, 0x3e4431, stone);
      cy(X, 1.953, Z, 0.298, 0.081, iron, brass, 63);
      for (let i = 0; i < 4; i++) coil(X, 1.658 + i * 0.057, Z, 0.159, 0.03, hemp, timber);
      if (j < 3 && j > 0) rope(V(X, 1.794, Z), V(X, 1.81, Z + 2.779), 0.256, 0.045);
    }
  }
  floor(x, 1.47, 31.232, 3.7, 9.07);
  // The fishing gear stays clear of the central gangway.
  for (let j = 0; j < 5; j++)
    coil(x - 0.642, base + 0.04 + 0.016 * j, 33.31, 0.283 - 0.044 * j, 0.026, hemp, timber);
  crate(x + 0.962, base, 29.51, 0.91);
  crate(x + 0.962, base, 30.23, 0.79);
  basket(x + 0.961, base + 0.616, 29.51, 0.617, 0, true);
  basket(x - 0.999, base, 31.664, 0.758);
  basket(x - 0.914, base, 30.891, 0.56, x === 17 ? 0xbd6730 : 0x97a151, true);
  sack(x + 0.954, base, 31.113, 0.868);
  if (x !== 31) {
    for (let Z of [31.46, 34.18]) {
      cy(x + 1.428, 2.482, Z, 0.091, 2.101, wood);
      for (let j = 0; j < 3; j++) cy(x + 1.428, 3.223 + 0.042 * j, Z, 0.125, 0.035, hemp);
    }
    box(x + 1.428, 3.273, 32.818, 0.107, 0.127, 3.247, 0x776047);
    put(netG, netMaterial, 0xe1c498, x + 1.426, 2.603, 32.837, 2.657, 1.253, 1, PI / 2, 56);
    rope(V(x + 1.431, 3.263, 31.474), V(x + 1.431, 3.263, 34.166), 0.17, 0.031);
    for (let j = 0; j < 12; j++) {
      let t = j / 11;
      ball(
        x + 1.43,
        3.268 - t * (1 - t) * 0.694,
        31.474 + 2.69 * t,
        0.124,
        0.115,
        0.112,
        j % 3 ? 0xd4b278 : 0xb14329,
        plain,
        46,
      );
    }
  }
  cy(x - 1.569, 2.848, 28.978, 0.122, 2.867, wood);
  box(x - 1.453, 4.185, 28.978, 1.231, 0.119, 0.104, wood);
  lantern(x - 1.121, 3.516, 28.978, 0.738, 0.901);
  beam(V(x - 1.569, 3.786, 28.978), V(x - 1.103, 4.182, 28.978), 0.078, dark);
}
for (let x of [-17, 17, 31]) dock(x);
const wakes = [];
// Build a sampan as continuous curved strakes around a narrow keel. The moving
// local pieces are grouped by material so the boat and its gear rock together.
function boat(x, z, a, k) {
  const group = new T.Group(),
    items = new Map();
  scene.add(group);
  group.rotation.order = "YXZ";
  group.scale.setScalar(k);
  function piece(g, c, pos, scale, rot = [0, 0, 0], m = timber) {
    dummy.position.copy(pos);
    dummy.scale.copy(scale);
    if (rot.isQuaternion) dummy.quaternion.copy(rot);
    else dummy.rotation.set(...rot);
    dummy.updateMatrix();
    let id = g.id + "/" + m.id;
    if (!items.has(id)) items.set(id, { g, m, list: [] });
    items.get(id).list.push([dummy.matrix.clone(), C(c)]);
  }
  function rib(A, B, w, c, m = timber) {
    let d = B.clone().sub(A);
    piece(
      cylG,
      c,
      A.clone().lerp(B, 0.5),
      V(w, d.length() + 0.013, w),
      new T.Quaternion().setFromUnitVectors(up, d.normalize()),
      m,
    );
  }
  const length = 3.56;
  let profile = (u, v, side) =>
    V(length * u, 0.52 * pow(abs(u), 3) + 0.735 * v - 0.272, side * (0.605 + 0.333 * v) * (1 - 0.773 * u * u));
  function strip(n, m, f, c, mat) {
    let p = [],
      uv = [],
      idx = [];
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        let b = p.length / 3;
        p.push(...f(i / n, j / m).toArray());
        uv.push(i / n, j / m);
        if (i * j) idx.push(b - n - 2, b - 1, b, b - n - 2, b, b - n - 1);
      }
    let g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    let material = mat.clone();
    material.side = T.DoubleSide;
    material.color.set(c);
    let mesh = new T.Mesh(g, material);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    group.add(mesh);
  }
  for (let side of [-1, 1]) {
    for (let j = 0; j < 4; j++)
      strip(
        28,
        1,
        (t, s) => profile(2 * t - 1, (j + s) / 4, side),
        [0x3e3026, 0x65422b, 0x713c20, 0x944f2f][j],
        timber,
      );
    for (let i = 0; i < 22; i++) {
      let u = i / 11 - 1;
      for (let j of [0.49, 0.93, 1.035])
        rib(
          profile(u, j, side),
          profile(u + 1 / 11, j, side),
          j > 1 ? 0.082 : 0.046,
          j === 0.93 ? 0xd8b176 : 0x422b23,
        );
    }
    for (let j of [-1, 1]) rib(profile(j, 0, side), profile(j, 1.18, side), 0.093, dark);
  }
  for (let j = -10; j <= 10; j++) {
    let u = j * 0.094;
    piece(
      boxG,
      0x825537,
      V(length * u, 0.51 * abs(u) ** 3 + 0.083, 0),
      V(0.346, 0.09, 1.288 * (1 - 0.827 * u * u)),
      [0, 0, Math.sign(u) * 0.418 * u * u],
    );
    if (j % 5 === 0)
      piece(
        boxG,
        0x976742,
        V(length * u, 0.51 * abs(u) ** 3 + 0.37, 0),
        V(0.255, 0.087, 1.448 * (1 - 0.821 * u * u)),
      );
  }
  for (let u of [-1, 1]) piece(boxG, 0x6b4027, V(u * 3.51, 0.582, 0), V(0.124, 0.737, 0.38));
  let roofPoint = (t, j) => V(t, 0.473 + 1.255 * cos(j), 0.908 * sin(j));
  strip(12, 32, (u, v) => roofPoint(u * 2.75 - 1.375, (v - 0.5) * PI), 0xb5864f, wicker);
  for (let X of [-1.396, -0.735, 0, 0.735, 1.396])
    for (let j = -10; j < 10; j++)
      rib(roofPoint(X, (j * PI) / 20), roofPoint(X, ((j + 1) * PI) / 20), 0.056, 0x563c24);
  for (let j of [-1, 1]) {
    rib(V(-1.408, 0.47, 0.914 * j), V(1.408, 0.47, 0.914 * j), 0.066, 0x725334);
    rib(V(0.74, 0.48, 0.663 * j), V(3.06, 0.94, 1.18 * j), 0.059, 0xcc995b);
    piece(plank, 0xb98446, V(2.984, 0.938, 1.18 * j), V(0.917, 0.056, 0.208), [0, -j * 0.21, 0.2]);
  }
  rib(V(1.421, 1.71, 0), V(1.421, 1.418, 0), 0.034, dark);
  piece(lampBody, 0xffffff, V(1.425, 1.213, 0), V(0.34, 0.436, 0.34), [0, 0, 0], lamp);
  for (let j of [-1, 1]) piece(cylG, brassDark, V(1.425, 1.213 + j * 0.21, 0), V(0.189, 0.057, 0.189));
  piece(hamper, reed, V(2.34, 0.251, 0), V(0.58, 0.58, 0.58), [0, 0, 0], wicker);
  for (let { g, m, list } of items.values()) {
    let mesh = new T.InstancedMesh(g, m, list.length);
    list.forEach(([a, c], i) => {
      mesh.setMatrixAt(i, a);
      mesh.setColorAt(i, c);
    });
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  let tied = x === 13,
    wake = new T.Vector2(x, z);
  wakes.push(wake);
  let segment;
  if (tied) {
    segment = new T.InstancedMesh(cylG, new T.MeshLambertMaterial({ color: hemp }), 14);
    segment.frustumCulled = false;
    scene.add(segment);
  }
  updates.push((t) => {
    group.position.set(
      x + sin(t * 0.13 + x) * (tied ? 0.21 : 1.29),
      0.063 + 0.046 * sin(t * 1.7 + x),
      z + (tied ? 0.163 : 0.528) * cos(t * 0.19 + x),
    );
    group.rotation.set(
      0.034 * sin(0.89 * t + x),
      a + 0.029 * cos(0.36 * t + x),
      0.018 * cos(0.7 * t + z),
      "YXZ",
    );
    wake.set(group.position.x, group.position.z);
    if (tied) {
      let start = group.localToWorld(V(3.54, 1, 0)),
        end = V(15.32, 1.805, 35.531),
        p = start;
      for (let j = 1; j <= 14; j++) {
        let u = j / 14,
          q = start.clone().lerp(end, u);
        q.y -= 0.374 * 4 * u * (1 - u);
        dummy.position.copy(p).lerp(q, 0.5);
        dummy.scale.set(0.046, p.distanceTo(q) + 0.009, 0.046);
        dummy.quaternion.setFromUnitVectors(up, q.clone().sub(p).normalize());
        dummy.updateMatrix();
        segment.setMatrixAt(j - 1, dummy.matrix);
        p = q;
      }
      segment.instanceMatrix.needsUpdate = true;
    }
  });
}

boat(13, 38, 0.26, 0.92);
boat(-13, 41, -0.45, 0.8);
boat(75, 33, 0.64, 1.15);
boat(97, 47, -0.37, 0.94);
bridge(53, 43, 17, false, false);
bridge(45, 35, 16, true, false);
// Mirror Moon. A moon gate faces the open bay across an inlaid cypress floor.
function drapery(x, y, z, s, turn = false) {
  let g = new T.PlaneGeometry(1, 1, 14, 22),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let u = p.getX(i) + 0.5,
      t = 0.5 - p.getY(i),
      tie = Math.exp(-(((t - 0.681) * 6) ** 2));
    p.setXYZ(
      i,
      s * (0.061 + u * (0.975 - 0.37 * t - 0.431 * tie) + 0.132 * sin(t * 5.72)),
      -3.13 * t - 0.128 * u * t,
      0.078 * sin(u * 25.13 + t * 3) + 0.18 * t * t,
    );
  }
  g.computeVertexNormals();
  let map = tex(128, (g, n) => {
    g.fillStyle = "#ddcfaa";
    g.fillRect(0, 0, n, n);
    g.fillStyle = "#946341";
    for (let u of [4, 10, 118, 124]) g.fillRect(u, 0, 2, n);
    for (let v of [112, 121]) g.fillRect(0, v, n, 2);
  });
  let mat = new T.MeshLambertMaterial({
    map,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  let mesh = new T.Mesh(g, mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = turn ? -PI / 2 : 0;
  scene.add(mesh);
  let a = turn ? 0 : s * 0.091,
    b = turn ? s * 0.091 : 0;
  box(x + a, y - 2.14, z + b, turn ? 0.206 : 0.254, 0.085, turn ? 0.254 : 0.206, 0xa84424);
  put(tasselG, timber, 0xab482e, x + a, y - 2.32, z + b, 0.075, 0.332, 0.075, 0, 47);
}
function mirrorHouse() {
  const x = 65,
    z = 43,
    Y = 1.405,
    H = 4.63;
  // Large wet footings and recessed dark mortar between courses.
  box(x, 0.27, z, 8.864, 1.09, 8.864, 0x394644, stone);
  for (let j = 0; j < 4; j++)
    for (let a of [-1, 1])
      for (let i = 0; i < 7; i++) {
        let b = (i - 3) * 1.28,
          W = j === 0 ? 4.501 : 4.407;
        let c = C([0x4d594b, 0x646855, 0x827e6e, 0x948e78][j]).multiplyScalar(0.87 + 0.22 * N(j, i));
        put(block, stone, c, x + b, j * 0.301 - 0.036, z + a * W, 1.27, 0.305, 0.267);
        put(block, stone, c, x + a * W, j * 0.301 - 0.036, z + b, 0.267, 0.305, 1.27);
      }
  box(x, 1.047, z, 9.36, 0.148, 9.36, 0x737467, stone);
  box(x, 1.213, z, 9.08, 0.215, 9.08, 0xaca596, stone);
  for (let a of [-1, 1]) {
    for (let i = -4; i <= 4; i++) {
      step(x + i * 1.034, 1.345, z + a * 4.238, 1.024, 0.14, 0.783, grey);
      step(x + a * 4.238, 1.345, z + i * 0.85, 0.776, 0.14, 0.841, grey);
    }
  }
  for (let i = -12; i <= 12; i++)
    board(
      x,
      Y - 0.053,
      z + i * 0.309,
      7.766,
      0.126,
      0.304,
      C(0x965e40).multiplyScalar(0.71 + N(i, 8) * 0.45),
      dockMat,
    );
  floor(x, Y, z, 9.25, 9.25);
  for (let j = 0; j < 5; j++) {
    let Z = z + 4.815 + 0.377 * j;
    step(x, 1.254 - 0.232 * j, Z, 3.31 + 0.095 * j, 0.282, 0.426, j < 3 ? 0xa7a390 : 0x626958);
    floor(x, 1.389 - 0.232 * j, Z, 3.33, 0.401);
    box(x, 0.577 - j * 0.103, Z, 3.15, 1.39 - 0.202 * j, 0.386, 0x596054, stone);
  }
  for (let a of [-1, 1]) {
    let X = x + 3.63 * a,
      Z = z + 3.63 * a;
    for (let side of [-1, 1]) intricateColumn(x + side * 3.63, Y, Z, H, 0.438, true);
    box(x, Y + H - 1, Z, 7.93, 0.392, 0.39, 0x76412f);
    box(X, Y + H - 1, z, 0.39, 0.392, 7.93, 0x76412f);
    trim(x, Y, Z, 7.29, H);
    for (let k of [-1, 1]) {
      let mx = x + 1.52 * k;
      intricateColumn(mx, Y, Z, H, 0.306, true);
      rail(x + 1.55 * k, Y, Z, k * 2.081, 0, 2, red);
      if (a > 0) drapery(x + 3.45 * k, Y + H - 0.986, Z, -k);
      lantern(x + 2.742 * k, Y + H - 1.86, Z + a * 0.828, 1.08);
      box(x + 2.742 * k, Y + H - 0.583, Z + a * 0.412, 0.114, 0.166, 1.65, wood);
      let zz = z + k * 2.494;
      intricateColumn(X, Y, z + k * 1.398, H, 0.332, true);
      rail(X, Y, z + k * 1.434, 0, k * 2.156, 2, red);
      box(X, Y + H - 1.24, zz, 0.34, 0.255, 2.143, jade);
      for (let j = 0; j < 9; j++)
        box(X, Y + H - 1.442, zz + (j - 4) * 0.205, 0.108, 0.473, 0.039, gold, timber, [0.553, 0, 0], 44);
    }
    for (let h of [Y + H - 0.28, Y + H - 0.62]) box(X, h, z, 0.536, 0.116, 8.62, red);
    if (a > 0)
      for (let i = 0; i < 4; i++) {
        let w = 8.53 - 0.446 * i;
        box(x, Y + H - 0.75 + 0.146 * i, z, w, 0.136, w, i % 2 ? dark : jade);
      }
  }
  // East-facing tea bench. West bay connects to the covered walk.
  rail(68.63, Y, 41.608, 0, 2.793, 3, red);
  board(68.19, Y + 0.45, 43, 0.596, 0.099, 2.78, cedar);
  for (let k of [-1, 1]) box(68.19, Y + 0.24, 43 + k * 1.16, 0.446, 0.464, 0.143, wood);
  for (let k of [-1, 1]) {
    stoneLamp(x + 2.12 * k, Y, z + 4.171, 0.973);
    pot(x + 3.96 * k, Y, z + 4.131, 0.635, seaGreen, 2);
  }
  for (let k of [-1, 1])
    coil(
      x,
      Y + 1.569,
      z - 3.556,
      1.514 + 0.105 * k,
      k === 1 ? 0.069 : 0.031,
      k === 1 ? wood : gold,
      k === 1 ? timber : brass,
      [0, 0, 0],
      96,
    );
  rail(x - 1.496, Y, z - 3.64, 2.992, 0, 3, red);
  board(x, Y + 0.363, z - 0.407, 2.311, 0.117, 0.912, 0x582c24);
  for (let a of [-1, 1]) {
    box(x + a * 0.932, Y + 0.208, z - 0.407, 0.181, 0.411, 0.637, frameBrown);
    cy(x + a * 1.641, Y + 0.123, z - 0.437, 0.67, 0.194, 0x966946, wicker);
    cy(x + a * 1.641, Y + 0.22, z - 0.437, 0.68, 0.051, 0xbea065, wicker);
  }
  teaService(x + 0.355, Y + 0.422, z - 0.41);
  for (let a of [-1, 1])
    line(
      V(x - 0.61 + a * 0.291, Y + 0.471, z - 0.66),
      V(x - 0.61 + a * 0.291, Y + 0.471, z - 0.19),
      0.065,
      dark,
      timber,
      53,
    );
  box(x - 0.61, Y + 0.44, z - 0.445, 0.547, 0.019, 0.407, cream);
  sign(x, Y + H - 1.102, z + 3.962, "鏡月", 2.028, 0.905);
  lantern(x, Y + H - 1.751, z - 0.36, 1.244);
  canopy(x, Y + H, z, 10.87, 10.87, 2.298, true);
  // A smaller lantern drum between the two roof tiers.
  box(x, Y + H + 1.91, z, 4.374, 1.499, 4.374, wood);
  for (let a of [-1, 1]) {
    let p = Y + H + 2.058;
    box(x, p, z + a * 2.195, 4, 0.907, 0.106, 0xe3bf7e, paper);
    box(x + a * 2.195, p, z, 0.106, 0.907, 4, 0xe3bf7e, paper);
    for (let j = -10; j <= 10; j++) {
      box(x + 0.2 * j, p, z + a * 2.276, 0.069, 0.94, 0.11, wood);
      box(x + a * 2.276, p, z + 0.2 * j, 0.11, 0.94, 0.069, wood);
    }
    for (let j of [-1, 1]) cy(x + j * 2.19, p, z + a * 2.191, 0.313, 1.64, red);
  }
  canopy(x, Y + H + 2.934, z, 6.75, 6.75, 2.157, true);
  cy(x, Y + H + 5.79, z, 0.104, 1.35, brassDark, brass);
  for (let j = 0; j < 5; j++)
    ball(x, Y + H + 5.6 + j * 0.196, z, 0.51 - j * 0.08, 0.201, 0.51 - j * 0.08, gold, brass);
}
const pavilionSeed = seed;
mirrorHouse();
seed = pavilionSeed;

seed = 1262885573;
// Lotus leaves are pleated discs with a radial notch. The petals cup toward
// the center and grade from ivory to rose at their tips.
function blossomMesh(isFlower) {
  let p = [],
    idx = [],
    cs = [];
  function grid(n, m, fn) {
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        let k = p.length / 3;
        let [x, y, z, c] = fn(i / n, j / m);
        p.push(x, y, z);
        cs.push(...c.toArray());
        if (i * j) idx.push(k - n - 2, k - 1, k, k - n - 2, k, k - n - 1);
      }
  }
  if (!isFlower) {
    grid(40, 4, (u, v) => {
      let a = u * 6.07,
        rad = 0.493 * v * (1 + 0.051 * sin(a * 6) + 0.027 * cos(a * 11));
      let h = 0.009 + v * v * (0.041 + 0.021 * cos(a * 5) + 0.016 * sin(a * 8)) + 0.019 * sin(a) * v;
      let c = C(0x8eaf50)
        .lerp(C(0x3b754a), v * 0.84)
        .multiplyScalar(0.824 + 0.28 * pow(abs(cos(a * 9)), 6));
      return [rad * cos(a), h, rad * sin(a), c];
    });
  } else {
    for (let j = 0; j < 14; j++) {
      let a = j * 2.4,
        t = j / 14;
      grid(4, 5, (u, v) => {
        let side = (u * 2 - 1) * (0.046 + 0.042 * t) * (0.05 + sin(v * PI) ** 0.79);
        let w = (0.051 + 0.172 * t) * v + 0.052 * sin(PI * v) + 0.032 - 0.033 * cos(u * PI * 2) * sin(v * PI);
        let h = v * (0.294 - 0.172 * t) + 0.059 * sin(v * PI);
        return [
          cos(a) * w - sin(a) * side,
          h,
          sin(a) * w + cos(a) * side,
          C(0xffeed0)
            .lerp(C(0xea6281), v ** 2)
            .multiplyScalar(0.76 + 0.27 * sin(u * PI)),
        ];
      });
    }
  }
  let g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(cs, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const petalGeo = blossomMesh(true),
  padGeo = blossomMesh(false);
const padMat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide });
const contact = new T.MeshBasicMaterial({ map: halo, transparent: true, depthWrite: false, opacity: 0.9 });
function lotus(x, z, k, flower) {
  let t = r(0, tau),
    Y = 0.023 + r(0.002, 0.024);
  put(padGeo, padMat, pick([0xccdfb3, 0xd3da84, 0xffffff, 0xadcebb]), x, Y, z, k, k * 0.79, k, t, 82);
  put(plane, contact, 0x082d29, x, 0.017, z, k * 1.44, k * 1.44, 1, [-PI / 2, 0, 0], 74);
  if (flower) {
    let h = r(0.14, 0.36) * k,
      f = r(0.75, 1.25) * k;
    put(petalGeo, padMat, pick([0xfedada, 0xffffff, 0xffe8f6]), x, h, z, f, f, f, t, 70);
    cy(x, h / 2, z, 0.021, h, 0x52793c, plain, 50);
    ball(x, h + 0.199 * f, z, 0.101 * f, 0.054 * f, 0.101 * f, 0xf9ca62, plain, 40);
  }
}
function bed(x, z, n, size) {
  let points = [];
  for (let i = 0; i < n; i++) {
    let a = i * 2.3995,
      b = sqrt(i) * 0.49 * size,
      X = x + b * cos(a) * 1.34,
      Z = z + b * sin(a),
      k = size * r(0.356, 0.923);
    if (
      height(X, Z) > -0.28 ||
      (abs(X - 65) < 5 && abs(Z - 43) < 5) ||
      (abs(X - 65) < 2 && Z < 50 && Z > 46) ||
      points.some(([u, v, l]) => hypot(X - u, Z - v) < (l + k) * 0.485)
    )
      continue;
    points.push([X, Z, k]);
    lotus(X, Z, k, k > 0.43 && (i % 5 === 0 || rand() < 0.22));
  }
}
for (let [x, z, n, size] of [
  [58, 48, 32, 0.85],
  [68.5, 51, 27, 0.91],
  [73.5, 56.3, 32, 1.13],
  [61, 55, 18, 0.94],
  [69.5, 40, 18, 0.79],
  [80, 45, 19, 1],
  [74, 32, 13, 0.81],
  [63.5, 35, 22, 0.84],
  [92, 52, 22, 0.86],
  [95, 29, 18, 1],
  [107, 35, 22, 0.76],
  [84, 21, 33, 0.89],
  [78, 59, 13, 0.77],
  [62, 28, 21, 0.72],
  [6, 33.02, 18, 0.65],
  [-8, 31, 13, 0.74],
  [20.9, 35.66, 12, 0.69],
])
  bed(x, z, n, size);

seed = 1483016317;
bridge(-77, 0, 11, false, false);
hall(-91, 1.33, 0, 7, 6, 1, "聽泉", true);
hall(-68, 1.35, -26, 6, 5, 1, "竹舍");
paving(-82, 8.21, -72, 26, 22);
for (let i = 0; i < 12; i++) {
  let x = r(-93, -72),
    z = r(-81, -67),
    h = r(1.4, 5);
  box(x, 8.21 + h / 2, z, 1, h, 0.83, 0x848477, stone, [0, 0, 0]);
  sign(
    x,
    8.25 + h * 0.5,
    z + 0.43,
    pick(["心如止水", "大道無形", "萬法歸一"]),
    0.53,
    h * 0.82,
    true,
    "#686a59",
    "#c2b995",
  );
  for (let j = 0; j < 6; j++) rock(x + r(-1, 1), 8.4, z + r(-1, 1), r(0.4, 1.2), r(0.48, 0.98), 0.84, 0x666a4c);
}
for (let i = 0; i < 40; i++) {
  let x = r(-94, -70),
    z = r(-76, -62),
    v = V(r(-0.49, 0.49), 1, r(-0.3, 0.3)),
    p = V(x, 8.13, z),
    tip = p.clone().add(v);
  line(p, tip, 0.095, 0xacb4ad, brass, 90, boxG);
  line(tip, tip.clone().addScaledVector(v, 0.38), 0.075, dark);
  box(tip.x, tip.y, tip.z, 0.5, 0.07, 0.08, gold, brass);
}
for (let s of [-1, 1]) {
  let x = -82 + s * 9;
  cy(x, 9, -78, 2.4, 1.6, grey, stone);
  ball(x, 11, -78, 2.26, 3.45, 1.73, grey, stone);
  ball(x, 13, -78, 1.36, 1.62, 1.37, grey, stone);
  for (let a of [-1, 1]) line(V(x + a * 0.93, 12, -78), V(x + a * 0.24, 11.3, -77.1), 0.62, grey, stone);
}
for (let j = 0; j < 10; j++) {
  let a = (PI * j) / 9;
  rock(-85 + 5 * cos(a), 8 + 6 * sin(a), -82.7, 4, 5, 3.6, 0x56584d);
}
ball(-85, 8, -82.71, 8.5, 10.82, 1.53, 0x101619);
for (let i = 0; i < 23; i++) {
  let z = -61 + i * 0.58,
    y = 8.21 - i * 0.28;
  box(-72, y - 0.65, z, 4, 1.31, 0.59, grey, stone);
  floor(-72, y, z, 4, 0.6);
}
for (let [x, z, y] of [
  [51, -95, 73],
  [-31, -130, 109],
  [66, -132, 118],
]) {
  peak(x, z, 21, y + 5);
  for (let j = 0; j < 6; j++)
    rock(x + cos(j * 1.047) * 1.65, y - 7, z + sin(j * 1.047) * 1.65, 8, 14, 8, 0x59625a);
  box(x, y - 0.55, z, 9, 1.1, 9, grey, stone);
  hall(x, y, z, 7, 7, 1, "", true, true);
}
for (let i = 0; i < 68; i++) {
  let t = i / 68,
    x = 25 + 26 * t,
    y = 45.6 + 27.85 * t - 5 * sin(PI * t);
  box(x, y - 0.14, -95, 0.38, 0.28, 2.6);
  floor(x, y, -95, 0.4, 2.6);
  for (let a of [-1, 1]) {
    let z = -95 + a * 1.24;
    if (i % 4 === 0) cy(x, y + 0.5, z, 0.09, 1.22);
    line(V(x, y + 1, z), V(x + 0.39, y + 1 + (0.41 - 0.23 * cos(t * PI)), z), 0.087, dark);
  }
}

function leaves(bamboo) {
  let map = tex(512, (g) => {
    for (let i = 0; i < (bamboo ? 24 : 185); i++) {
      let a = r(0, tau),
        d = sqrt(rand()) * (bamboo ? 185 : 154 + 39 * sin(7 * a) + 21 * sin(a * 13)),
        x = 256 + d * cos(a),
        y = 256 + d * sin(a) * 0.82;
      g.strokeStyle = "#929292";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(256, 300);
      g.lineTo(x, y);
      g.stroke();
      for (let j = 0; j < (bamboo ? 9 : 46); j++) {
        let v = Math.floor(r(134, 237) + (256 - y) * 0.15);
        g.fillStyle = "rgb(" + [v, v, v] + ")";
        g.beginPath();
        g.ellipse(
          x + r(-39, 39),
          y + r(-38, 38),
          bamboo ? 4 : r(2, 7),
          bamboo ? 34 : r(5, 13),
          a + 1.5 + r(-1, 1),
          0,
          tau,
        );
        g.fill();
      }
    }
  });
  return wind(new T.MeshLambertMaterial({ map, side: T.DoubleSide, alphaTest: 0.31 }), bamboo ? 0.065 : 0.026);
}
const needles = leaves(false),
  leaf = leaves(true);
function cluster(x, y, z, w, h, c, m = needles) {
  let a = r(0, PI);
  for (let j = 0; j < 3; j++)
    put(plane, m, c, x, y, z, w, h, 1, [j === 2 ? 1.38 : r(-0.42, 0.42), a + j * 1.6, 0, "YXZ"]);
}
// Willow fronds are painted as trailing stems and pointed, paired leaves.
// Different lengths leave small windows through the canopy toward the signs.
const floraSeed = seed;
const trailMat = wind(
  new T.MeshLambertMaterial({
    side: T.DoubleSide,
    alphaTest: 0.31,
    map: tex(512, (g, n) => {
      for (let j = 0; j < 19; j++) {
        let x = r(51, 461),
          len = r(262, 490),
          a = r(0, 6),
          u = (t) => x + 27 * sin(t * 4 + a) + 18 * sin(t * 8 + a) * t;
        g.beginPath();
        g.moveTo(u(0), 0);
        for (let i = 1; i < 34; i++) g.lineTo(u(i / 33), (len * i) / 33);
        g.strokeStyle = "#89876a";
        g.lineWidth = 2;
        g.stroke();
        for (let i = 0; i < 43; i++) {
          let t = i / 43,
            side = i % 2 ? 1 : -1,
            m = u(t),
            y = t * len,
            w = r(12, 29) * side;
          let l = r(16, 40),
            v = ~~r(138, 251);
          g.fillStyle = "rgb(" + [v, v, v - 5] + ")";
          g.beginPath();
          g.moveTo(m, y);
          g.quadraticCurveTo(m + w, y + 4, m + w, y + l);
          g.quadraticCurveTo(m + 0.32 * w, y + 7, m, y);
          g.fill();
        }
      }
    }),
  }),
  0.049,
);
seed = floraSeed;
function tree(x, y, z, h, flower = false, willow = false) {
  let p = V(x, y - 0.48, z),
    q = V(x + r(-0.14, 0.14) * h, y + 0.64 * h, z + 0.05 * h),
    b = q.clone().add(V(-0.08 * h, 0.26 * h, 0));
  line(p, q, 0.081 * h, dark);
  line(q, b, 0.042 * h, dark);
  let col = flower
    ? pick([0xf59086, 0xffc4b6, 0xffe3d0])
    : willow
      ? 0x92ae56
      : pick([0x376750, 0x4d6e46, 0x244f40, 0x68783c]);
  for (let j = 0; j < 8; j++) {
    let a = j * 2.4 + x,
      t = j / 8,
      v = p.clone().lerp(q, 0.58 + t * 0.76),
      u = v.clone().add(V(0.31 * h * (1 - t * 0.55) * cos(a), h * 0.11, 0.29 * h * (1 - t * 0.6) * sin(a)));
    line(v, u, h * 0.024, dark, timber, 140);
    cluster(
      ...u.toArray(),
      h * r(0.48, 0.78),
      h * (flower ? 0.48 : 0.31),
      C(col).multiplyScalar(0.65 + t * 0.78),
    );
    if (willow)
      for (let i = 0; i < 6; i++)
        put(
          plane,
          trailMat,
          flower ? 0x8a983e : col,
          u.x + r(-1, 1),
          u.y - h * 0.21,
          u.z + r(-1, 1),
          1.1,
          h * r(0.44, 0.73),
          1,
          r(0, PI),
          95,
        );
  }
}
seed = 1597086516;
for (let i = 0; i < 1800; i++) {
  let x = r(-151, 151),
    z = r(-141, 105),
    y = height(x, z);
  if (
    y < 0.96 ||
    (abs(x) < 35 && z > -115 && z < 68) ||
    abs(x - trail(z)) < 4 ||
    (x < -55 && x > -104 && z < 22 && z > -95) ||
    (abs(z + 2) < 4 && x < 0) ||
    (abs(z - 43) < 5 && x > 35 && x < 75)
  )
    continue;
  let h = r(4, 13);
  if (i < 625 && abs(x) < 125) tree(x, y, z, h, rand() < 0.08, x > 45 && y < 3);
  else {
    line(V(x, y - 1, z), V(x, y + h * 0.71, z), 0.47, dark);
    cluster(x, y + h * 0.64, z, h * 0.92, h, 0x365740);
  }
}
for (let a of [-1, 1]) {
  // Keep the regional random streams independent of the hand-built plum replacement.
  for (let i = 0; i < 27; i++) rand();
  for (let z of [-91, -99]) tree(a * (z === -99 ? 13 : 20), 45.6, z, r(6.4, 9));
  for (let z = -14; z > -65; z -= 6)
    tree(stair(z) + a * r(5, 9), height(stair(z) + a * 5, z) - 0.25, z, r(6, 11), rand() < 0.31);
  for (let x of [5, 17, 29]) tree(x * a, 1.52, 26.691, x === 17 ? 5.447 : 6.06, x === 17, x !== 17);
}
for (let [x, z] of [
  [50, 49],
  [54, 26],
  [59, 16],
  [84, 4],
  [110, 61],
])
  tree(x, height(x, z), z, 10, false, true);
seed = 4089666764;
for (let i = 0; i < 880; i++) {
  let x = r(-102, -51),
    z = r(-35, 22),
    y = height(x, z);
  if (
    y < 0.65 ||
    (abs(x + 78) < 4 && z < -9) ||
    abs(x - trail(z)) < 1.85 ||
    abs(z) < 2.1 ||
    (abs(x + 91) < 6 && abs(z) < 6) ||
    (abs(x + 68) < 5 && z < -20)
  )
    continue;
  let h = r(6, 15),
    dx = r(-1, 1),
    p = V(x, y - 0.14, z),
    q = V(x + dx, y + h, z);
  line(p, q, 0.122, pick([0x779043, 0x496b31, 0x72844a]), plain);
  for (let j = 1; j < 14; j++) {
    let b = p.clone().lerp(q, j / 14);
    cy(...b.toArray(), 0.144, 0.055, 0x374c25, plain, 28);
    if (j > 9) cluster(b.x + r(-0.92, 0.92), b.y, z, r(2.3, 4), 2.5, 0x739443, leaf);
  }
}
const grass = wind(
  new T.MeshLambertMaterial({
    map: tex(128, (g) => {
      for (let i = 0; i < 59; i++) {
        let x = r(15, 113);
        g.fillStyle = "#ddd";
        g.beginPath();
        g.moveTo(x, 128);
        g.lineTo(x + r(-25, 25), r(0, 93));
        g.lineTo(x + 5, 128);
        g.fill();
      }
    }),
    side: T.DoubleSide,
    alphaTest: 0.4,
  }),
  0.12,
);
for (let i = 0; i < 23500; i++) {
  let x = r(-122, 124),
    z = r(-111, 80),
    y = height(x, z);
  if (y < -0.39 || (abs(x) < 32 && z < 66 && z > -113) || abs(x - trail(z)) < 1.6) continue;
  if (i % 15 === 0 && y > 0.1)
    rock(x, y - 0.23, z, r(0.5, 3.6), r(0.6, 2.55), r(0.8, 3), pick([0x667155, 0x64665a, 0x777873]));
  let h = y < 0.62 ? r(0.8, 2.1) : r(0.29, 0.94);
  put(plane, grass, pick([0x879645, 0xa8ab60, 0x506535]), x, y + h * 0.38, z, h * 1.62, h, 1, r(0, PI), 65);
}
batch();
// The market, pilgrims, and remnants of the western sanctuary.
seed = 3239419851;
function littlePine(x, y, z, k) {
  const root = V(x, y, z),
    joint = V(x + 0.18 * k, y + 0.49 * k, z + 0.13 * k);
  line(root, joint, 0.11 * k, dark, timber, 56);
  for (let j = 0; j < 7; j++) {
    let p = V(x + 0.455 * k * sin(j * 2.4), y + k * (0.495 + j * 0.113), z + 0.317 * k * cos(j * 2.4));
    let q = joint
      .clone()
      .lerp(p, 0.64)
      .add(V(0.12 * k, -0.08 * k, 0));
    line(joint, q, 0.044 * k, dark, timber, 54);
    line(q, p, 0.035 * k, wood, timber, 54);
    cluster(...p.toArray(), 0.791 * k, 0.426 * k, pick([0x537539, 0x79934e, 0x436449]));
  }
}
function spray(x, y, z, k) {
  for (let i = 0; i < 6; i++) {
    let a = 2.4 * i;
    let q = V(x + sin(a) * 0.367 * k, y + r(0.46, 1.09) * k, z + cos(a) * 0.29 * k);
    line(V(x, y, z), q, 0.014 * k, 0x3c592a, plain, 41);
    cluster(...q.toArray(), k * 0.54, k * 0.63, 0x7a953d, leaf);
    if (i % 2)
      for (let j = 0; j < 7; j++)
        ball(
          q.x + r(-0.13, 0.13),
          q.y + r(0.04, 0.19),
          q.z + r(-0.13, 0.13),
          0.069 * k,
          0.063 * k,
          0.073 * k,
          0xffb4a9,
          plain,
          41,
        );
  }
}
for (let a of [-1, 1]) {
  spray(65 + a * 3.96, 1.85, 47.131, 0.845);
  for (let [x, z] of [
    [11, 3],
    [-11, 3],
    [11, 22],
    [-23, 3],
    [11, 56],
  ]) {
    if (a < 0) littlePine(x + a * 3.49, 2.132, z + 4.96, 1.16);
    else spray(x + a * 3.49, 2.118, z + 4.96, 1.117);
  }
}
spray(10.16, 2.902, 0.08, 0.765);
for (let i = 0; i < 86; i++) {
  let x = r(5.68, 16.4),
    z = 7.68 + rand() ** 2 * 2.712;
  let y = 1.542;
  if (abs(x - 11) < 1.93 && z < 8.444) y = z < 7.9 ? 1.968 : z < 8.115 ? 1.812 : 1.673;
  put(plane, plain, pick([0xbb7840, 0x827031, 0xa79950]), x, y, z, 0.039, 0.132, 1, [-1.569, 0, r(0, 6)], 34);
}
// Waterfront terraces. Narrow landings under the river windows break up the bank.
// The unloading stair fans out between the old bank and the raised promenade.
for (let s of [-1, 1]) {
  let dir = s > 0 ? 1 : -1;
  let X = s * 10.139;
  for (let j = 0; j < 7; j++) {
    let z = 28.862 + j * 0.508,
      Y = 1.405 - j * 0.203;
    for (let l = -1; l <= 1; l++) {
      let w = 1.48 + j * 0.048;
      step(X + l * w, Y - 0.138, z, w - 0.019, 0.283, 0.536, C(0xada99c).multiplyScalar(0.89 + 0.15 * N(l, j)));
      floor(X + l * w, Y, z, w, 0.556);
    }
    box(X, Y * 0.5 - 0.31, z, 4.36 + j * 0.127, Y + 0.29, 0.508, 0x6b7169, stone);
    for (let a of [-1, 1]) {
      put(block, stone, 0x858674, X + a * (2.329 + j * 0.071), Y - 0.073, z, 0.284, 0.437, 0.514);
    }
  }
  for (let j = 0; j < 7; j++) {
    let x = s * (3.066 + 1.346 * j + (j >= 4 ? 4.324 : 0));
    if (j === 4) continue;
    let w = j === 3 ? 0.536 : 1.329;
    if (j === 3) x -= s * 0.409;
    for (let i = 0; i < 4; i++) {
      put(
        block,
        stone,
        C([0x58604a, 0x676c61, 0x777c70, 0x8c887b][i]).multiplyScalar(0.88 + N(i, j) * 0.214),
        x,
        0.05 + 0.37 * i,
        30.088,
        w,
        0.368,
        3.058,
      );
    }
    step(x, 1.338, 30.171, w, 0.114, 3.314, 0xa5a297);
    floor(x, 1.39, 30.117, w, 3.313);
  }
  for (let i = 0; i < 66; i++) {
    let a = pick([-1, 1]),
      x = X + a * r(3.02, 5.77),
      z = r(31.77, 32.42);
    if (abs(x) > 14.91) continue;
    let k = r(0.37, 1.01),
      y = max(0.14, height(x, z));
    rock(x, y - 0.211, z, k, k * 0.77, k * 0.84, 0x737763);
    put(plane, grass, 0x899851, x, y + 0.24, z, k * 1.312, 0.713, 1, r(0, PI), 50);
  }
  for (let i = 0; i < 12; i++) {
    let x = X + s * r(-5, -3),
      z = r(28.83, 31.32);
    if (i < 6) cluster(x, 1.67, z, 0.91, 0.642, 0x49672f, leaf);
  }
}

for (let i = 0; i < 156; i++) {
  let x = r(-31, 31),
    z = river(x) - r(6.72, 8.628),
    y = height(x, z);
  if (
    abs(x) < 2.8 ||
    abs(x + 26) < 2.8 ||
    abs(abs(x) - 17) < 2 ||
    (abs(abs(x) - 10.139) < 2.6 && z < 31.77) ||
    y < -0.7
  )
    continue;
  let k = r(0.569, 1.2);
  for (let a of [0, 1.17, 2.43])
    put(
      plane,
      grass,
      pick([0xb4ad60, 0x95a14d, 0x5a743c]),
      x,
      max(y, 0.02) + k * 0.323,
      z,
      k * 1.47,
      k,
      1,
      a,
      84,
    );
  if (i % 6 === 0) cluster(x, y + 0.355, z, 1.18, 0.902, 0x688043, leaf);
}
for (let i = 0; i < 450; i++) {
  let a = r(0, tau),
    x = 86 + cos(a) * r(36, 39.62),
    z = 37 + sin(a) * r(31, 34),
    y = height(x, z);
  if (y < -0.35 || y > 1.34 || (x < 62 && abs(z - 43) < 4.3)) continue;
  let k = r(0.556, 1.542);
  for (let j = 0; j < 2; j++)
    put(
      plane,
      grass,
      pick([0x6b8249, 0xb1ac55, 0x898548]),
      x,
      max(0, y) + k * 0.27,
      z,
      k * 1.26,
      k,
      1,
      r(0, 3),
      82,
    );
  if (i % 3 === 0) {
    let p = V(x + r(-0.22, 0.22), max(0, y) + k * 1.15, z);
    line(V(x, y - 0.1, z), p, 0.018, 0x606431, plain, 60);
    ball(...p.toArray(), 0.082, 0.346, 0.082, 0x95582d, plain, 60);
  }
}
// Break up exposed slopes below the willow roots with clusters of basalt.
for (let i = 0; i < 154; i++) {
  let x = r(50, 114),
    z = r(2, 30);
  if ((x > 61 && z > 14) || height(x, z) < 1 || height(x, z) > 7) continue;
  let y = height(x, z);
  rock(x, y - 0.276, z, r(1.44, 4.21), r(1.59, 3.62), r(1.5, 4), 0x5f6658);
  cluster(x, y + 0.927, z, 2.96, 1.46, 0x587042);
}
seed = floraSeed;

function barrel(x, y, z) {
  cy(x, y + 0.55, z, 0.83, 1.1, wood);
  for (let j of [0.12, 0.84, 1.06]) cy(x, y + j, z, 0.87, 0.062, dark, brass);
  for (let j = 0; j < 10; j++)
    cy(x + 0.41 * sin(j * 0.628), y + 0.55, z + 0.41 * cos(j * 0.628), 0.028, 1.05, 0xab6f45, timber, 45);
  shade(x, y, z, 1.7, 1.7);
}
for (let x of [-27, -14, 14, 27]) {
  barrel(x, 1.52, 18);
  barrel(x + 0.91, 1.52, 18.27);
  barrel(x + 0.56, 1.52, 17.2);
}
box(23, 2.56, 1, 2.7, 1.25, 2.1, 0x4a4542, stone);
box(23, 3.21, 1, 2.54, 0.14, 2, 0xffffff, lamp);
for (let i = 0; i < 24; i++) rock(r(21.8, 24.2), 3.34, r(0.08, 1.93), 0.43, 0.35, 0.51, 0x353432);
smoke.push([23, 3.5, 1]);
for (let z of [2, 4, 6]) barrel(19.33, 1.98, z);
for (let a of [-1, 1]) {
  let x = a * 13,
    z = -86;
  box(x, 46.5, z, 3.9, 0.18, 0.3, dark);
  for (let s of [-1, 1]) box(x + 1.72 * s, 46.35, z, 0.18, 1.58, 0.32, wood);
  for (let j = -3; j <= 3; j++) {
    box(x + j * 0.44, 46.36, z + 0.18, 0.12, 1.5, 0.07, 0xaab4b4, brass);
    box(x + j * 0.44, 47, z + 0.18, 0.43, 0.08, 0.13, gold, brass);
    cy(x + j * 0.44, 47.25, z + 0.18, 0.085, 0.46, dark);
  }
}
for (let j = 0; j < 3; j++) {
  let x = -94 + j * 2.6;
  intricateColumn(x, 8.2, -78, 4.5, 0.47, true);
  box(x + 1.7, 9.15, -73, 0.51, 6, 0.55, 0x6c3928, timber, [1.31, 0, 0.21]);
  for (let i = 0; i < 11; i++)
    put(plane, leaf, 0x507039, x + sin(i * 0.51) * 0.32, 12.64 - i * 0.36, -77.6, 1.27, 1.19, 1, 0);
}
box(-91, 12.6, -78, 8, 0.57, 0.69, wood, timber, [0, 0, 0.13]);
for (let i = 0; i < 18; i++) {
  let a = r(0, 6.28),
    p = V(-91, 9, -78);
  for (let j = 0; j < 9; j++) {
    let q = p.clone().add(V(cos(a) * 0.84, r(-0.13, 0.15), sin(a) * 0.84));
    q.y = max(8.23, q.y - 0.14);
    line(p, q, 0.32 - j * 0.03, dark);
    p = q;
    a += r(-0.58, 0.58);
  }
}
const shaftMap = tex(128, (g, n) => {
    let f = g.createLinearGradient(0, 0, n, 0);
    f.addColorStop(0, "transparent");
    f.addColorStop(0.5, "#fff5ae");
    f.addColorStop(1, "transparent");
    g.fillStyle = f;
    g.fillRect(0, 0, n, n);
  }),
  shaft = new T.MeshBasicMaterial({
    map: shaftMap,
    opacity: 0.071,
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
for (let i = 0; i < 6; i++)
  put(plane, shaft, 0xffefbb, -74 + i * 0.72, 24, -71, r(0.5, 4), 41, 1, [0.18, 0, -0.53]);
for (let i = 0; i < 7; i++)
  put(plane, shaft, 0xffed9d, -68 + i * 0.72, 7, -12, r(0.22, 1.6), 19, 1, [0.08, 0, -0.56]);
batch();

// Granite ribs and windswept trees follow actual samples on the mountain skins.
function cliffPine(x, y, z, h, a) {
  let arm = V(cos(a), 0, sin(a)),
    base = V(x, y - 0.28, z),
    joint = base
      .clone()
      .addScaledVector(arm, h * 0.29)
      .add(V(0, h * 0.37, 0)),
    top = joint
      .clone()
      .addScaledVector(arm, -0.085 * h)
      .add(V(h * 0.06, h * 0.46, 0));
  line(base, joint, h * 0.064, dark);
  line(joint, top, h * 0.04, dark);
  for (let j = 0; j < 5; j++) {
    let b = a + 2.42 * j,
      k = r(0.24, 0.42) * h,
      p = joint.clone().lerp(top, j * 0.239);
    let q = p.clone().add(V(k * cos(b), h * 0.052, k * sin(b))),
      e = q.clone().add(V(h * 0.08, h * 0.108, 0));
    line(p, q, 0.027 * h, dark);
    line(q, e, 0.017 * h, dark);
    cluster(e.x, e.y, e.z, k * 1.9, k * 0.67, pick([0x406146, 0x405f40, 0x25473c, 0x4c6241]));
  }
}
for (let m of cliffMeshes) {
  let p = m.geometry.attributes.position;
  for (let i = 0; i < 88; i++) {
    let j = Math.floor(r(0.2, 0.97) * p.count),
      x = p.getX(j),
      y = p.getY(j),
      z = p.getZ(j);
    if (
      (abs(x + 85) < 6 && abs(z + 82) < 6) ||
      y < height(x, z) + 2 ||
      (x > -28 && x < 28 && z > -113) ||
      (abs(z + 95) < 3 && x > 23 && x < 54) ||
      (abs(x + 78) < 6 && z > -39)
    )
      continue;
    let w = r(1.27, 4.7),
      h = r(1.1, 4.4) * w;
    put(rockG, stone, pick([0x646b62, 0x586460, 0x84857b, 0x788079]), x, y, z, w, h, w * 0.83, [
      r(-0.16, 0.16),
      r(0, 6),
      r(-0.23, 0.19),
    ]);
    if (i % 7 === 1) cliffPine(x, y + h * 0.26, z, r(2.7, 6), r(0, 6));
    else if (i % 2 === 0) cluster(x, y + h * 0.37, z, w * 1.36, w * 0.8, 0x455a34);
  }
}
for (let a of [-1, 1]) {
  for (let j = 0; j < 11; j++) {
    let z = -68 - j * 4,
      x = a * r(26, 29);
    rock(x, 42, z, r(4, 8), r(4, 9), r(4, 7), 0x616b60);
    if (j % 3 === 0) cliffPine(x, 45, z, r(6, 10), a > 0 ? 0 : PI);
  }
  for (let j = 0; j < 35; j++) {
    let z = r(-65, -27),
      x = stair(z) + a * r(4, 13),
      y = height(x, z);
    rock(x, y - 0.58, z, r(1, 4), r(1, 4), r(1, 4), 0x6a7058);
  }
}
for (let i = 0; i < 56; i++) {
  let x = r(-125, 117),
    z = river(x) + pick([-1, 1]) * r(7.5, 10);
  if (abs(x) < 34 || height(x, z) < -0.6) continue;
  rock(x, 0.12, z, r(1, 4), r(1, 3), r(1, 3), 0x656454);
}

// Old flowering plums frame the flagstone court.
function plum(x, y, z, h) {
  let bark = 0x402a29;
  let start = V(x, y - 0.11, z),
    mid = V(x - 0.12 * h, y + h * 0.24, z),
    elbow = V(x + 0.012 * h, y + h * 0.42, z - 0.44);
  line(start, mid, 0.106 * h, bark);
  line(mid, elbow, 0.079 * h, bark);
  for (let i = 0; i < 7; i++) {
    let a = i * 2.4,
      dx = cos(a) * h,
      dz = sin(a) * h;
    line(start.clone().add(V(0, 0.58, 0)), V(x + dx * 0.14, y, z + dz * 0.14), 0.24, bark);
    let top = elbow.clone().add(V(dx * r(0.17, 0.29), h * (0.08 + 0.044 * i), dz * 0.22));
    line(elbow, top, 0.22, bark);
    for (let j = 0; j < 5; j++) {
      let b = a + j * 1.2,
        tip = top.clone().add(V(cos(b) * 1.25, r(0.36, 1.45), sin(b) * 1.17));
      line(top, tip, 0.089, bark);
      let color = C(i < 3 ? 0xe18c7a : 0xffb59d).multiplyScalar(r(0.78, 1.21));
      for (let k = 0; k < 6; k++) {
        let p = tip.clone().add(V(r(-0.95, 0.95), r(-0.4, 0.44), r(-0.95, 0.95)));
        put(plane, needles, color, ...p.toArray(), r(1.32, 2.17), r(1, 1.54), 1, [
          r(-1.2, 1.2),
          r(-PI, PI),
          r(-1, 1),
        ]);
      }
      for (let k = 0; k < 35; k++) {
        let p = tip.clone().add(V(r(-1, 1), r(-0.49, 0.66), r(-1, 1)));
        put(plane, petalMat, color, ...p.toArray(), 0.094, 0.111, 1, [r(0, 3), r(0, 3), r(0, 3)], 68);
      }
    }
  }
  for (let i = 0; i < 200; i++) {
    let a = r(0, tau),
      d = r(0.7, 4.7);
    put(
      plane,
      petalMat,
      0xffb49e,
      x + d * cos(a),
      y + 0.034,
      z + d * sin(a),
      r(0.045, 0.101),
      0.071,
      1,
      [-PI / 2, 0, a],
      58,
    );
  }
  shade(x, y, z, 5, 5);
}
const petalMat = wind(new T.MeshLambertMaterial({ side: T.DoubleSide }), 0.22);
for (let a of [-1, 1]) {
  plum(a * 20, 45.6, -71, a < 0 ? 7 : 8);
  for (let i = 0; i < 150; i++) {
    let z = r(-65, -10),
      x = stair(z) + a * r(5, 27),
      y = height(x, z);
    if (y < 2) continue;
    let k = r(1, 5.5);
    rock(x, y - 0.45, z, k, r(1, 5.2), k * 0.79, 0x626851);
    if (i % 4 === 0) cliffPine(x, y, z, r(4, 8), a > 0 ? 0 : PI);
    else if (i % 3 === 0) cluster(x, y + 1.44, z, k * 1.24, 2.2, 0x5a7438);
  }
  for (let j = 0; j < 52; j++) {
    let x = a * r(5, 26),
      z = r(-67, -61),
      y = height(x, z);
    rock(x, y - 0.6, z, r(1, 3), r(0.9, 3), r(1, 3), 0x6b7054);
    cluster(x, y + 0.68, z, 2.1, 1.28, 0x667734);
  }
}

batch();
const robe = new T.CylinderGeometry(0.17, 0.34, 1, 12),
  hat = new T.ConeGeometry(0.46, 0.28, 16);
function villager(x, z, length, angle, color) {
  let root = new T.Group();
  scene.add(root);
  function part(g, c, X, Y, Z, w, h, d) {
    let m = new T.Mesh(g, new T.MeshLambertMaterial({ color: c }));
    m.position.set(X, Y, Z);
    m.scale.set(w, h, d);
    m.castShadow = true;
    root.add(m);
    return m;
  }
  let arms = [],
    feet = [];
  for (let s of [-1, 1]) {
    arms.push(part(cylG, color, 0.27 * s, 1.13, 0, 0.21, 0.61, 0.21));
    feet.push(part(cylG, dark, 0.13 * s, 0.22, 0, 0.14, 0.44, 0.14));
  }
  part(robe, color, 0, 0.87, 0, 1, 1.18, 1);
  part(cylG, dark, 0, 0.98, 0, 0.53, 0.12, 0.53);
  part(ballG, 0xbc845a, 0, 1.6, 0, 0.33, 0.39, 0.34);
  part(ballG, dark, 0, 1.69, -0.043, 0.35, 0.29, 0.33);
  part(hat, 0xbe8f53, 0, 1.84, 0, 1, 1, 1);
  lod.push([root, 80]);
  updates.push((t) => {
    let u = (t * 1.12) / max(1, length) + x,
      offset = length * sin(u),
      walk = length ? sin(t * 6 + x) * cos(u) : 0.08 * sin(t * 2);
    root.position.set(x + offset * sin(angle), 1.54 + abs(walk) * 0.05, z + offset * cos(angle));
    root.rotation.y = angle + (length ? PI * smooth(0.5 - 6 * cos(u)) : 0);
    for (let j = 0; j < 2; j++) {
      let a = walk * (j ? 1 : -1);
      arms[j].rotation.x = a * 0.48;
      feet[j].position.z = a * 0.21;
    }
  });
}
for (let x of [-26, -17, 7, 17]) villager(x, 16.24, 0, PI, pick([jade, red, wood]));
villager(-14, 12.42, 10, PI / 2, 0x477283);
villager(14, 9.8, 10, PI / 2, 0x924834);
villager(1.4, 18, 8, 0, 0x494754);
const gullG = new T.BufferGeometry();
gullG.setAttribute(
  "position",
  new T.Float32BufferAttribute([0, 0, 0, 0.49, 0.16, -0.18, 1, 0, -0.36, 0, 0, -0.24], 3),
);
gullG.setIndex([0, 1, 2, 0, 2, 3]);
let birdM = new T.MeshBasicMaterial({ color: 0x293338, side: T.DoubleSide });
for (let i = 0; i < 22; i++) {
  let g = new T.Group();
  scene.add(g);
  let wings = [];
  for (let a of [-1, 1]) {
    let w = new T.Mesh(gullG, birdM);
    w.scale.x = a;
    g.add(w);
    wings.push(w);
  }
  updates.push((t) => {
    let a = t * 0.135 + i * 0.12,
      R = 36 + i * 0.74;
    g.position.set(R * cos(a), 59 + sin(a) * 4 + i * 0.42, -72 + R * sin(a));
    g.rotation.y = -a;
    wings[0].rotation.z = 0.14 + 0.4 * sin(t * 4 + i);
    wings[1].rotation.z = -wings[0].rotation.z;
  });
}
let petals = new T.InstancedMesh(
  new T.CircleGeometry(0.5, 6),
  new T.MeshLambertMaterial({ side: T.DoubleSide }),
  530,
);
petals.frustumCulled = false;
scene.add(petals);
for (let i = 0; i < 530; i++) {
  let x = i < 250 ? r(-94, -55) : pick([-1, 1]) * r(7, 22),
    z = i < 250 ? r(-30, 18) : r(-90, -66),
    y = height(x, z),
    phase = r(0, 12);
  petals.setColorAt(i, C(i < 250 ? 0xbfc456 : 0xffc5c3));
  updates.push((t) => {
    dummy.position.set(x + 1.6 * sin(t * 0.67 + i), y + 12 - ((phase + t * 0.78) % 12), z + cos(t + i));
    dummy.scale.set(0.084, 0.17, 1);
    dummy.rotation.set(t * 2 + i, i, t + i);
    dummy.updateMatrix();
    petals.setMatrixAt(i, dummy.matrix);
  });
}
updates.push(() => {
  petals.instanceMatrix.needsUpdate = true;
  shaft.visible = weather < 2;
});

seed = 2471850842;
const atmos = [
  [0x508195, 0xffeac5, 0xa8c7cb, 0.00385, 0xffe7b3, 3.48, 1.75, 0x326c6e],
  [0x648da4, 0xffd199, 0xe8c6a3, 0.0037, 0xffc47d, 3.1, 1.68, 0x406965],
  [0x536c79, 0xc3ced0, 0x98b4ba, 0.009, 0xc5eaff, 0.73, 1.45, 0x285562],
  [0x06122d, 0x64879c, 0x294762, 0.0054, 0x94bfff, 1.46, 1.08, 0x143348],
];
let weather = 0;
const dir = V(0.54, 0.52, -0.67).normalize(),
  uniforms = { zen: { value: C() }, hor: { value: C() }, lightDir: { value: V() }, time: clock };
const sky = new T.Mesh(
  new T.SphereGeometry(1050, 48, 32),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader:
      "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}",
    fragmentShader: `varying vec3 p; uniform vec3 zen,hor,lightDir;uniform float time;
 float hash(vec2 p){return fract(sin(dot(p,vec2(41.31,289.7)))*43271.);}
 float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
 void main(){vec3 d=normalize(p);float h=max(0.,d.y);vec2 q=d.xz/(h+.055)*2.+time*.018;
 float n=noise(q)*.55+noise(q*2.7)*.25+noise(q*6.)*.14+noise(q*16.)*.06;
 vec3 col=mix(hor,zen,pow(h,.43));col=mix(col,hor*1.24,smoothstep(.48,.8,n)*smoothstep(0.,.18,h));
 float s=max(0.,dot(d,lightDir));col+=hor*(pow(s,12.)*.35+pow(s,360.)*.84+smoothstep(.99943,.9995,s)*4.);
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`,
  }),
);
sky.renderOrder = -5;
scene.add(sky);
// Survey the same terrain used by the walker. The green channel stores
// ambient shadow under the bridges, quays, pavilion and timber landings.
const bankData = tex(768, (g, n) => {
  let im = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    let x = ((i % n) * 256) / n - 128,
      z = (((i / n) | 0) * 128) / n - 47;
    let shore = height(x, z);
    let shade = 0;
    function shadow(a, b, w, d, radius, k) {
      let dist = hypot(max(0, abs(x - a) - w), max(0, abs(z - b) - d));
      shade = max(shade, k * (1 - smooth(dist / radius)));
    }
    for (let u of [0, -26]) shadow(u, 39.5, 2, 11.95, 2.7, 0.75);
    for (let u of [-17, 17, 31]) shadow(u, 31.12, 1.89, 4.56, 1.06, 0.84);
    shadow(65, 43, 4.51, 4.51, 1.41, 0.88);
    shadow(65, 48.31, 1.756, 0.98, 0.96, 0.81);
    shadow(53, 43, 8.51, 1.57, 1.62, 0.69);
    shadow(45, 35, 1.32, 8, 1.42, 0.58);
    im.data.set([255 * cl(-shore / 2.5), shade * 255, 0, 255], i * 4);
  }
  g.putImageData(im, 0, 0);
});
bankData.colorSpace = T.NoColorSpace;
bankData.wrapS = bankData.wrapT = T.ClampToEdgeWrapping;
const mirror = cam.clone(),
  target = new T.WebGLRenderTarget(768, 432);
const waterMat = new T.ShaderMaterial({
  uniforms: {
    time: clock,
    refl: { value: target.texture },
    sea: { value: C() },
    fogTint: { value: C() },
    banks: { value: bankData },
    boats: { value: wakes },
    gleam: { value: uniforms.lightDir.value },
  },
  vertexShader: `varying vec4 clip; varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;clip=projectionMatrix*viewMatrix*vec4(p,1.);gl_Position=clip;}`,
  fragmentShader: `varying vec4 clip;varying vec3 p;uniform sampler2D refl,banks;uniform float time;uniform vec3 sea,fogTint,gleam;uniform vec2 boats[4];
 float ring(float d,float k){
 return sin(d*11.6-time*2.7+sin(d*4.6-time))*(1.-smoothstep(0.,k,d))*smoothstep(-.1,.34,d);
 }
 void main(){
 vec2 uv=clip.xy/clip.w*.5+.5;vec2 a=p.xz;
 vec3 eye=normalize(cameraPosition-p);
 vec2 survey=texture2D(banks,vec2((a.x+128.)/256.,1.-(a.y+47.)/128.)).rg;
 float oc=survey.y;
 float flow=time*.36;
 float wave=sin(2.1*a.y+1.7*sin(a.x*1.41-flow)-flow);
 float f=sin(6.*a.y+sin(a.x*1.72+flow)+time+wave)+.56*sin(15.6*a.y-3.21*a.x-time*1.84+wave*2.3)+.32*sin(37.*a.y+4.8*a.x+time*2.71+cos(a.x*5.4-a.y*5.76));
 float r=ring(length(max(vec2(0.),abs(a-vec2(65.,43.))-vec2(4.48))),4.)*.94;
 for(int i=0;i<4;i++){
 vec2 d=a-boats[i];float ang=i==0?.26:i==1?-.45:i==2?.64:-.37;
 d=mat2(cos(ang),sin(ang),-sin(ang),cos(ang))*d;
 float dist=length(d*vec2(.46,1.));
 oc=max(oc,.68*(1.-smoothstep(.52,1.62,dist)));
 r+=.79*ring(dist-.78,2.56);
 }
 f+=r;
 float b=pow(1.-max(0.,eye.y),3.);
 vec2 slope=vec2(.24*cos(a.x*6.4+a.y+time)+.2*r,f);
 vec2 coords=vec2(uv.x,1.-uv.y)+slope*vec2(.006,.0055)*(.37+smoothstep(0.,.8,survey.x));
 vec3 spec=texture2D(refl,clamp(coords,.001,.999)).rgb;
 vec3 bed=mix(sea*vec3(1.45,1.11,.754),sea*.559,smoothstep(.02,.94,survey.x));
 vec3 color=mix(bed*(.95+wave*.052+f*.078),spec,.34+.518*b);
 vec3 normal=normalize(vec3(slope.x*.08,1.,slope.y*.071));
 float sun=pow(max(0.,dot(reflect(-eye,normal),gleam)),294.);
 color+=fogTint*(.056*smoothstep(1.21,1.82,f)+.042*smoothstep(.35,.81,r)+.74*sun);
 color*=1.-.54*oc-.24*(1.-smoothstep(0.,.3,survey.x));
 gl_FragColor=vec4(mix(color,fogTint,smoothstep(70.,310.,clip.w)),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`,
});

let water = new T.Mesh(new T.PlaneGeometry(1150, 1150), waterMat);
water.rotation.x = -PI / 2;
scene.add(water);
const mistTex = tex(256, (g, n) => {
  let im = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    let x = i % n,
      y = i >> 8;
    im.data.set(
      [255, 255, 255, 255 * cl(1 - hypot(x - 128, y - 128) / 128) ** 1.7 * (0.26 + N(x * 0.028, y * 0.028))],
      i * 4,
    );
  }
  g.putImageData(im, 0, 0);
});
let mistMat = new T.SpriteMaterial({
  map: mistTex,
  opacity: 0.53,
  depthWrite: false,
  transparent: true,
  fog: false,
});
function vapor(x, y, z, w, h) {
  let m = new T.Sprite(mistMat);
  m.position.set(x, y, z);
  m.scale.set(w, h, 1);
  scene.add(m);
  updates.push((t) => (m.position.x = x + sin(t * 0.067 + z) * w * 0.12));
}
for (let i = 0; i < 165; i++)
  vapor(r(-255, 255), r(11, 104), pick([r(-230, -110), r(111, 222)]), r(70, 210), r(15, 46));
for (let i = 0; i < 36; i++) vapor(r(-115, 118), r(0.45, 1.684), r(31, 47), r(12, 34), r(1.35, 3.05));
for (let i = 0; i < 28; i++) vapor(pick([-1, 1]) * r(21, 72), r(28, 50), r(-102, -34), r(25, 67), r(6, 13));
for (let [x, y, z] of smoke)
  for (let i = 0; i < 8; i++) {
    let m = new T.Sprite(mistMat);
    scene.add(m);
    updates.push((t) => {
      let k = (t * 0.19 + i / 8) % 1;
      m.position.set(x + 0.65 * k * sin(k * 6 + t), y + k * 4, z);
      m.scale.set(1 + k, 2, 1);
    });
  }
const cascade = tex(128, (g, n) => {
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = "rgba(237,252,255,.13)";
    g.fillRect(r(0, n), r(-27, n), r(0.35, 2), r(6, 49));
  }
});
cascade.repeat.set(2, 4);
const foam = new T.MeshBasicMaterial({
  map: cascade,
  transparent: true,
  opacity: 0.53,
  side: T.DoubleSide,
  depthWrite: false,
});
for (let [x, y, z, w] of [
  [-76, 34, -29, 5],
  [51, 61, -79, 6],
]) {
  for (let j = 0; j < 19; j++) {
    let strip = new T.PlaneGeometry(1, 1, 1, 55);
    let points = strip.attributes.position;
    for (let k = 0; k < points.count; k++) {
      let t = 0.5 - points.getY(k);
      points.setZ(k, -y * 0.064 + y * 0.137 * sqrt(t + 0.005) + sin(j) * t);
      points.setX(k, points.getX(k) * (1 + t * 0.73) + sin(j * 16) * t * 0.72);
    }
    let m = new T.Mesh(strip, foam);
    m.position.set(x + r(-w / 2, w / 2), y / 2, z + rand());
    m.scale.set(r(0.26, 1), y, 1);
    scene.add(m);
    rock(x + r(-w, w), y * 0.41, z - y * 0.106, r(3, 8), y * r(0.94, 1.23), 7, 0x646960);
    if (j < 7) vapor(x, 1.4, z + 2, 10, 4);
  }
}

// Fitted masonry for the river embankment. Moss gathers along the water line.
savedSeed = seed;
for (let j = 0; j < 5; j++)
  for (let i = 0; i < 40; i++) {
    let x = -31.2 + i * 1.6 + (j % 2) * 0.46;
    box(
      x,
      j * 0.36 - 0.13,
      28.18,
      1.585,
      0.352,
      0.86,
      C(j === 0 ? 0x6b725a : 0x999488).multiplyScalar(r(0.74, 1.16)),
      stone,
    );
    if (j === 4) box(x, 1.53, 28.18, 1.586, 0.12, 1, 0xc7baa2, stone);
  }
for (let x of [-30, -8, 8, 24]) rail(x - 3.55, 1.53, 27.89, 7.1, 0, 5, wood);
for (let i = 0; i < 110; i++) {
  let x = r(-32, 32),
    z = river(x) - r(7.3, 8.63);
  if (abs(x) < 3 || abs(x + 26) < 3 || abs(abs(x) - 17) < 2.5 || x > 28) continue;
  rock(x, 0.18, z, r(0.67, 2.45), r(0.58, 1.54), r(0.62, 1.77), 0x66705a);
  for (let j = 0; j < 3; j++)
    put(plane, grass, 0x8c9858, x + r(-0.8, 0.8), 0.69, z + r(-0.5, 0.5), 1.35, r(0.83, 1.64), 1, r(0, PI), 78);
}
for (let i = 0; i < 300; i++) {
  let a = r(0, tau),
    x = 86 + 39 * cos(a),
    z = 37 + 33 * sin(a);
  if (abs(z - 43) < 3 && x < 65) continue;
  let y = height(x, z);
  if (y > 3.5) continue;
  let w = r(1.2, 4.6);
  rock(x, max(y - 0.42, 0.02), z, w, r(0.94, 2.86), w * 0.85, 0x596951);
  if (i % 4 === 1) cluster(x, max(y, 0.2) + 1, z, w * 1.31, 1.57, 0x677f39);
  for (let j = 0; j < 4; j++)
    put(plane, grass, 0x788249, x + r(-1, 1), 0.61, z + r(-1, 1), 1.44, r(0.92, 2.12), 1, r(0, PI), 80);
}
for (let [x, y, z, w] of [
  [-76, 34, -29, 5],
  [51, 61, -79, 6],
]) {
  for (let a of [-1, 1]) {
    for (let i = 0; i < 40; i++) {
      let t = rand(),
        X = x + a * r(w * 0.43, w * 1.19),
        Y = y * (1 - t),
        Z = z - y * 0.085 + r(-0.5, 1.4) + 2 * sin(t * PI);
      rock(X, Y, Z, r(2.41, 6.2), r(3, 11), r(2.62, 6), pick([0x555f56, 0x727568, 0x3c5043]));
      if (i % 6 === 0) cliffPine(X, Y, Z + 1, r(2.3, 5.43), a < 0 ? PI : 0);
      else if (i % 2 === 0) cluster(X, Y + 1.51, Z + 1.4, r(2, 4), 1.61, 0x506441);
    }
  }
  for (let j = 0; j < 18; j++) {
    let t = rand();
    rock(x + r(-4, 4), y - 1.94, z - y * 0.089, r(1.3, 3.8), r(3, 5), r(2.4, 4.7), 0x55665d);
    vapor(x + r(-3, 3), y + t * 0.54, z - y * 0.067, 6, 2.7);
  }
}
seed = savedSeed;

batch();
for (let i = 0; i < 23; i++) vapor(r(-61, 70), r(46, 70), r(-143, -112), r(40, 106), r(10, 30));
seed = 3744237670;
let rainG = new T.BufferGeometry(),
  drop = [];
for (let i = 0; i < 2800; i++) {
  let x = r(-22, 22),
    y = r(-16, 16),
    z = r(-22, 22);
  drop.push(x, y, z, x + 0.04, y - 0.54, z);
}
rainG.setAttribute("position", new T.Float32BufferAttribute(drop, 3));
let rain = new T.LineSegments(
  rainG,
  new T.LineBasicMaterial({ color: 0xc9ecff, transparent: true, opacity: 0.31 }),
);
scene.add(rain);
// Local bounce under the projecting roofs and lantern brackets. The irregular
// wet line uses world position, so the stain continues across mortar joints.
const warm = { value: 1 };
const grime = tex(256, (g, n) => {
  let img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    let x = i % 256,
      y = i >> 8,
      l =
        96 * N(x * 0.03125, y * 0.03125) +
        71 * N(x * 0.11, y * 0.11) +
        44 * N(x * 0.31, y * 0.31) +
        44 * noise[i];
    img.data.set([l, l, l, 255], i * 4);
  }
  g.putImageData(img, 0, 0);
});
grime.colorSpace = T.NoColorSpace;
function ageSurface(m, i) {
  const previous = m.onBeforeCompile;
  m.customProgramCacheKey = () => "surface" + i;
  m.onBeforeCompile = (s) => {
    previous(s);
    s.uniforms.worldStain = { value: grime };
    s.uniforms.lampStrength = warm;
    s.vertexShader =
      "varying vec3 location3;\n" +
      s.vertexShader.replace(
        "#include <project_vertex>",
        `
 #include <project_vertex>
 vec4 asset=vec4(transformed,1.);
 #ifdef USE_INSTANCING
 asset=instanceMatrix*asset;
 #endif
 location3=(modelMatrix*asset).xyz;
 `,
      );
    s.fragmentShader =
      "varying vec3 location3;uniform sampler2D worldStain;uniform float lampStrength;\n" +
      s.fragmentShader
        .replace(
          "#include <color_fragment>",
          `
 #include <color_fragment>
 vec3 p=location3;
 vec2 coord=vec2(p.x+p.z*.62,p.y-p.z*.72);
 float variation=texture2D(worldStain,coord*.24).r;
 float rough=texture2D(worldStain,coord*.92).r;
 float low=p.y-.61*variation-.13*rough;
 float wet=1.-smoothstep(-.17,.29,low);
 float moss=smoothstep(.48,.72,variation*.68+rough*.32)*(1.-smoothstep(.24,.57,low));
 diffuseColor.rgb*=mix(vec3(.819,.877,.8),vec3(1.17,1.1,1.018),variation);
 diffuseColor.rgb*=1.-.42*wet;
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.042,.074,.026)*(.58+rough),moss*.89);
 if(abs(p.x)<32.&&p.z>-4.&&p.z<65.){
 float level=smoothstep(1.4,2.1,p.y);
 diffuseColor.rgb*=.76+.24*level;
 float damp=(1.-level)*smoothstep(.469,.694,variation+.12*rough);
 diffuseColor.rgb*=1.-.31*damp;
 }
 `,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `
 #include <emissivemap_fragment>
 vec3 loc=location3;float localBounce=0.;
 if(abs(loc.x)<32.&&loc.z>-4.&&loc.z<65.){
 float side=abs(loc.x);
 float c=abs(side-11.)<abs(side-23.)?11.:23.;
 float row=loc.z<13.?3.:(loc.z<40.?22.:56.);
 vec3 d=vec3(abs(abs(side-c)-3.6),loc.y-4.29,loc.z-row-4.11);
 vec3 e=vec3(abs(abs(side-c)-2.3),loc.y-4.24,loc.z-row);
 localBounce=1.26/(1.+dot(d,d)*1.61)+1.98/(1.+dot(e,e)*1.09);
 }else if(loc.x>55.&&loc.x<77.&&abs(loc.z-43.)<11.){
 vec3 d=vec3(abs(loc.x-65.)-2.72,loc.y-4.22,abs(loc.z-43.)-4.43);
 localBounce=1.87/(1.+dot(d,d)*1.61)+.91/(1.+.58*dot(loc-vec3(65.,4.3,43.),loc-vec3(65.,4.3,43.)));
 }
 totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.476,.176)*localBounce*lampStrength;
 `,
        );
  };
}
[stone, timber, brass, plaster, pavingMat, dockMat, glaze, archMat, wicker].forEach(ageSurface);

function climate(i) {
  weather = i;
  warm.value = [0.69, 0.73, 0.84, 1.175][i];
  paper.emissiveIntensity = [0.071, 0.11, 0.15, 0.364][i];
  let [a, b, c, d, e, f, g, h] = atmos[i];
  uniforms.zen.value.set(a);
  uniforms.hor.value.set(b);
  dir.set(i === 1 ? 0.39 : -0.69, [0.75, 0.72, 0.72, 0.55][i], 0.36).normalize();
  uniforms.lightDir.value.set(0.39, [0.269, 0.2, 0.65, 0.32][i], -0.83).normalize();
  gl.shadowMap.needsUpdate = true;
  scene.fog.color.set(c);
  scene.fog.density = d;
  mistMat.color.set(c);
  mistMat.opacity = [0.25, 0.138, 0.394, 0.194][i];
  sun.color.set(e);
  sun.intensity = f;
  hemi.color.set(i === 3 ? 0x93b2dd : 0xcbeaff);
  hemi.groundColor.set(i === 3 ? 0xb28f80 : 0x8e7771);
  hemi.intensity = g;
  waterMat.uniforms.sea.value.set(h);
  waterMat.uniforms.fogTint.value.set(c);
  glow.opacity = i === 3 ? 0.64 : 0.31;
  rain.visible = i === 2;
  lamp.color.set(i === 3 ? 0xffc468 : 0xff853a);
}
const gl = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
document.body.prepend(gl.domElement);
gl.shadowMap.autoUpdate = false;
gl.shadowMap.enabled = true;
gl.shadowMap.type = T.PCFShadowMap;
sun.shadow.radius = 2;
gl.toneMapping = T.ACESFilmicToneMapping;
gl.toneMappingExposure = 1.14;
gl.localClippingEnabled = true;
climate(0);
cam.layers.enable(1);

const places = [
    ["青云剑宗", "Azure Cloud Sect", [-23, 61, -43], [0, 55, -88], [0, -70]],
    ["烟雨古镇", "Riverside Town", [19.8, 5.35, 49.51], [3, 4.86, 24.83], [0, 11]],
    ["翠竹幽谷", "Bamboo Valley", [-69, 4, 6], [-71, 4, -6], [trail(5), 5]],
    ["断剑遗迹", "Broken Sword Ruins", [-75, 13, -58], [-83, 10, -76], [-82, -64]],
    ["镜月湖", "Mirror Moon Lake", [86, 4.6, 60], [63, 4.75, 39], [65, 45]],
    ["万仞山脉", "Ten Thousand Peaks", [77, 107, 26], [0, 63, -98], [0, -79]],
  ],
  modes = ["Observe", "Walk", "Qinggong"],
  times = ["Misty morning", "Golden afternoon", "Spring rain", "Moonlit night"],
  qualities = ["Performance", "Balanced", "Fine detail"];
const shots = [
  [
    [-15, 135, 120],
    [20, 108, 86],
    [0, 65, -110],
  ],
  [
    [-34, 77, -18],
    [-18, 64, -45],
    [0, 53, -90],
  ],
  [
    [0, 3.6, -5],
    [-3, 8.15, -15],
    [-5, 14, -25],
  ],
  [
    [0, 50, -68],
    [0, 48, -81],
    [0, 54, -99],
  ],
  [
    [-23, 59, 4],
    [-15, 22, 7],
    [0, 4, 38],
  ],
  [
    [-18, 3.5, 10],
    [-6, 3.2, 10],
    [12, 4, 8],
  ],
  [
    [-69, 4, 6],
    [-70, 3.5, -1],
    [-72, 4, -8],
  ],
  [
    [-79, 3, -10],
    [-79, 4, -17],
    [-74, 6, -28],
  ],
  [
    [-78, 16, -57],
    [-79, 11, -66],
    [-85, 10, -79],
  ],
  [
    [97, 4, 58],
    [80, 3, 54],
    [65, 4, 43],
  ],
  [
    [78, 6, 35],
    [69, 4, 36],
    [64, 4, 43],
  ],
  [
    [-43, 74, 69],
    [53, 119, 132],
    [0, 32, -30],
  ],
];
let mode = 0,
  place = 0,
  quality = 1,
  focus = V(),
  transition = null,
  tour = false,
  exporting = false,
  started = 0,
  now = 0,
  fps = 30,
  keys = {},
  velocity = V(),
  jump = 0,
  ratio = 1,
  drag = null,
  menu = -1;
const $ = (s) => document.querySelector(s),
  canvas = gl.domElement,
  panel = $("#panel"),
  footer = $("footer");
cam.rotation.order = "YXZ";
function goto(i, instant = false) {
  place = i;
  let [, , p, q, [x, z]] = places[i],
    dest = V(...p),
    target = V(...q);
  if (mode === 1) {
    dest.set(x, surface(x, z) + 1.68, z);
    target = dest.clone().add(V(0, 0.04, -5));
    instant = true;
  }
  velocity.setScalar(0);
  jump = 0;
  if (instant) {
    transition = null;
    cam.position.copy(dest);
    focus.copy(target);
    cam.lookAt(focus);
  } else transition = { a: cam.position.clone(), b: dest, c: focus.clone(), d: target, t: 0 };
}
function change(i) {
  transition = null;
  mode = i;
  velocity.setScalar(0);
  if (i === 1) goto(place, true);
  if (!i) {
    document.exitPointerLock?.();
    focus = cam.position.clone().addScaledVector(cam.getWorldDirection(V()), 18);
  }
  ui();
}

// Depth-aware contact shade, highlight diffusion and a warm paper shoulder.
const postScene = new T.Scene(),
  ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const postOK = gl.capabilities.isWebGL2 && gl.extensions.has("EXT_color_buffer_float");
const frameBuffer = new T.WebGLRenderTarget(1, 1, {
  type: T.HalfFloatType,
  samples: 2,
  depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
});
const finish = new T.ShaderMaterial({
  uniforms: {
    beauty: { value: frameBuffer.texture },
    depthMap: { value: frameBuffer.depthTexture },
    px: { value: new T.Vector2() },
  },
  depthTest: false,
  depthWrite: false,
  vertexShader: "varying vec2 uv0; void main(){uv0=uv;gl_Position=vec4(position.xy*2.,0.,1.);}",
  fragmentShader: `varying vec2 uv0;
 uniform sampler2D beauty,depthMap;
 uniform vec2 px;
 float distanceAt(vec2 uv){return 162./(1800.-texture2D(depthMap,uv).r*1799.91);}
 float occ(float diff,float scale){return smoothstep(.028,.28,diff/scale)*(1.-smoothstep(.35,2.,diff/scale));}
 void main(){
 vec3 col=texture2D(beauty,uv0).rgb;
 float z=distanceAt(uv0),contact=0.;
 vec3 bloom=vec3(0.);
 vec2 ray=vec2(.87,.49);
 for(int i=0;i<8;i++){
 float s=.0019+float(i)*.00245;
 vec2 stepUV=ray*s*vec2(px.x/px.y,1.);
 float a=z-distanceAt(uv0+stepUV),b=z-distanceAt(uv0-stepUV);
 float rad=clamp(z*s,.05,1.);
 contact+=max(0.,occ(a,rad)+occ(b,rad)-.74*smoothstep(.12,.56,abs(a-b)/rad)*smoothstep(.0,.18,-min(a,b)/rad));
 bloom+=min(vec3(2.),max(vec3(0.),texture2D(beauty,uv0+stepUV).rgb-.55));
 ray=mat2(-.737,.676,-.676,-.737)*ray;
 }
 col*=1.-min(.32,contact*.065)*(1.-smoothstep(54.,180.,z));
 col+=bloom*.019;
 float l=dot(col,vec3(.22,.71,.07));
 col=mix(col,vec3(l),.072);
 col=col*vec3(1.02,.998,.954)+vec3(.002,.006,.007)*(1.-smoothstep(.05,.45,l));
 col*=1.-.44*dot(uv0-.5,uv0-.5);
 gl_FragColor=vec4(col,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`,
});
postScene.add(new T.Mesh(plane, finish));
function paint() {
  if (!postOK || quality === 0) {
    gl.render(scene, cam);
    return;
  }
  gl.setRenderTarget(frameBuffer);
  gl.render(scene, cam);
  gl.setRenderTarget(null);
  gl.render(postScene, ortho);
}

function resize() {
  cam.aspect = innerWidth / innerHeight;
  cam.updateProjectionMatrix();
  gl.setPixelRatio(ratio);
  gl.setSize(innerWidth, innerHeight);
  frameBuffer.setSize(canvas.width, canvas.height);
  finish.uniforms.px.value.set(1 / canvas.width, 1 / canvas.height);
  target.setSize(
    Math.round(quality === 2 ? 1024 : quality === 1 ? 640 : 384),
    Math.round((quality === 2 ? 1024 : quality === 1 ? 640 : 384) / cam.aspect),
  );
}
function detail(i) {
  quality = i;
  ratio = [0.75, 1, min(1.65, devicePixelRatio)][i];
  gl.shadowMap.needsUpdate = true;
  gl.shadowMap.enabled = i > 0;
  resize();
}
addEventListener("resize", resize);
function hide(on) {
  document.body.classList.toggle("hidden", on);
  panel.hidden = true;
}
function startTour() {
  document.exitPointerLock?.();
  tour = true;
  transition = null;
  started = performance.now() / 1000;
  hide(true);
}
function stop() {
  tour = false;
  exporting = false;
  hide(false);
  mode = 0;
  goto(place, true);
  ui();
}
const icons = [
  "M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 7l-2 7-7 3 3-7Z",
  "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  "M6 4l13 8-13 8Z",
  "M3 6h8m4 0h6M3 12h3m4 0h11M3 18h10m4 0h4M11 4v4h4V4ZM6 10v4h4v-4ZM13 16v4h4v-4Z",
  "M4 10a8 8 0 1 1 2 8M4 4v6h6",
  "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  "M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M3 3l18 18",
];
function button(parent, name, fn, i, txt = "") {
  let b = document.createElement("button");
  b.title = name;
  b.setAttribute("aria-label", name);
  b.innerHTML = (i == null ? "" : '<svg viewBox="0 0 24 24"><path d="' + icons[i] + '"/></svg>') + txt;
  b.onclick = fn;
  parent.append(b);
  return b;
}
function dropdown(n) {
  if (menu === n && !panel.hidden) {
    panel.hidden = true;
    return;
  }
  menu = n;
  panel.hidden = false;
  panel.innerHTML = "<small>" + ["Destinations", "Camera mode", "Atmosphere", "Graphics"][n] + "</small>";
  [places, modes, times, qualities][n].forEach((v, i) => {
    let label = n ? v : "<b>" + v[0] + "</b>" + v[1];
    button(
      panel,
      n ? v : v[1],
      () => {
        panel.hidden = true;
        [() => goto(i), () => change(i), () => climate(i), () => detail(i)][n]();
        ui();
      },
      null,
      label,
    ).classList.toggle("active", i === [place, mode, weather, quality][n]);
  });
}
function ui() {
  footer.innerHTML = "";
  [places[place][1], modes[mode], times[weather], "Play tour"].forEach((n, i) =>
    button(footer, n, () => (i === 3 ? startTour() : dropdown(i)), i, n + (i === 3 ? "" : " <em>⌄</em>")),
  );
  $("#guide").textContent = [
    "Drag to orbit   ·   Right-drag to pan   ·   Scroll to zoom",
    "Click to look   ·   WASD move   ·   Space jump   ·   Shift sprint   ·   Esc release",
    "Click to look   ·   WASD glide   ·   Space rise   ·   Q descend   ·   Shift boost",
  ][mode];
}
["Graphics", "Reset camera · R", "Fullscreen · F", "Hide interface · H"].forEach((n, i) =>
  button(
    $("#tools"),
    n,
    [
      () => dropdown(3),
      () => goto(place, true),
      () =>
        document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(),
      () => hide(true),
    ][i],
    i + 4,
  ),
);
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onpointerdown = (e) => {
  panel.hidden = true;
  if (tour) return;
  transition = null;
  if (mode) {
    let lock = canvas.requestPointerLock?.();
    lock?.catch(() => {});
    drag = e.button;
  } else drag = e.button;
};
onpointerup = () => (drag = null);
onmousemove = (e) => {
  if (tour || transition) return;
  let x = e.movementX,
    y = e.movementY;
  if (mode && (document.pointerLockElement === canvas || drag !== null)) {
    cam.rotation.y -= x * 0.002;
    cam.rotation.x = max(-1.53, min(1.53, cam.rotation.x - y * 0.002));
  } else if (!mode && drag !== null) {
    let p = cam.position.clone().sub(focus),
      s = new T.Spherical().setFromVector3(p);
    if (drag === 0) {
      s.theta -= x * 0.005;
      s.phi = min(PI - 0.05, max(0.04, s.phi - y * 0.005));
      cam.position.copy(focus).add(p.setFromSpherical(s));
    } else {
      let v = V(-x, y, 0)
        .applyQuaternion(cam.quaternion)
        .multiplyScalar(s.radius * 0.00145);
      focus.add(v);
      cam.position.add(v);
    }
    cam.lookAt(focus);
  }
};
canvas.onwheel = (e) => {
  if (!mode && !tour) {
    transition = null;
    let p = cam.position.clone().sub(focus);
    cam.position.copy(focus).add(p.setLength(max(0.6, min(565, p.length() * Math.exp(e.deltaY * 0.001)))));
  }
};
onkeydown = (e) => {
  keys[e.code] = true;
  if (e.repeat || exporting) return;
  if (tour) {
    if (["Escape", "KeyH", "KeyT"].includes(e.code)) stop();
    return;
  }
  if (e.code === "KeyH") hide(!document.body.classList.contains("hidden"));
  if (e.code === "Escape") {
    hide(false);
    panel.hidden = true;
    drag = null;
    document.exitPointerLock?.();
  }
  if (e.code === "KeyT") startTour();
  if (e.code === "KeyR") goto(place, true);
  if (e.code === "KeyF") $("#tools").children[2].click();
  if (/^Digit[123]$/.test(e.code)) change(+e.key - 1);
  if (e.code === "Space") {
    e.preventDefault();
    if (mode === 1 && cam.position.y <= surface(cam.position.x, cam.position.z) + 1.7) jump = 6.1;
  }
};
onkeyup = (e) => (keys[e.code] = false);
onblur = () => {
  keys = {};
  drag = null;
};
function move(dt) {
  let p = cam.position;
  if (transition) {
    let u = transition;
    u.t += dt * 0.51;
    let t = smooth(u.t);
    p.lerpVectors(u.a, u.b, t);
    p.y += sin(t * PI) * u.a.distanceTo(u.b) * 0.43;
    focus.lerpVectors(u.c, u.d, t);
    cam.lookAt(focus);
    if (t >= 1) transition = null;
    return;
  }
  if (!mode) return;
  let key = (k) => (keys[k] ? 1 : 0),
    f = cam.getWorldDirection(V()),
    side = f.clone().cross(up).normalize(),
    walk = mode === 1;
  if (walk) {
    f.y = 0;
    f.normalize();
  }
  let v = f.multiplyScalar(key("KeyW") - key("KeyS")).addScaledVector(side, key("KeyD") - key("KeyA"));
  if (!walk) v.y += key("Space") - key("KeyQ");
  v.normalize().multiplyScalar((walk ? 4.5 : 17) * (keys.ShiftLeft || keys.ShiftRight ? 2.4 : 1));
  velocity.lerp(v, 1 - Math.exp(-dt * (walk ? 16 : 4)));
  if (walk) {
    for (let a of ["x", "z"]) {
      let q = p.clone();
      q[a] += velocity[a] * dt;
      if (
        surface(q.x, q.z) < p.y - 0.88 &&
        !walls.some(([x, z, w, d, y, h]) => abs(q.x - x) < w && abs(q.z - z) < d && q.y > y && q.y < h + 1.55)
      )
        p[a] = q[a];
    }
    jump -= dt * 16;
    p.y += jump * dt;
    let base = surface(p.x, p.z) + 1.68;
    if (p.y <= base) {
      p.y = base;
      jump = 0;
    }
  } else {
    p.addScaledVector(velocity, dt);
    p.y = max(p.y, height(p.x, p.z) + 0.65, 0.65);
  }
  focus.copy(p).addScaledVector(cam.getWorldDirection(V()), 18);
}
function director(t) {
  t = max(0, min(t, 59.99999));
  let [a, b, c] = shots[min(11, Math.floor(t / 5))],
    u = (t % 5) / 5;
  cam.position.lerpVectors(V(...a), V(...b), u * 0.73 + smooth(u) * 0.27);
  cam.lookAt(...c);
}
function draw(t) {
  clock.value = t;
  updates.forEach((f) => f(t));
  cascade.offset.y = t * 0.61;
  rain.position.copy(cam.position);
  rain.position.y -= (t * 11) % 6;
  let p = cam.position,
    center = cam
      .getWorldDirection(V())
      .multiplyScalar(min(45, p.distanceTo(focus) * 0.6))
      .add(p);
  if (exporting || center.distanceTo(sun.target.position) > 21 || gl.shadowMap.needsUpdate) {
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(dir, 185);
    gl.shadowMap.needsUpdate = true;
  }
  refreshDetail(p);
  for (let [m, d] of lod)
    m.visible = !m.isInstancedMesh
      ? m.position.distanceTo(p) < d * (quality === 2 ? 1.53 : quality === 0 ? 0.64 : 1)
      : m.boundingSphere.distanceToPoint(p) < d * (quality === 2 ? 1.6 : quality === 0 ? 0.62 : 1);
  sky.position.copy(p);
  if (exporting || (p.y < 155 && p.z > -130 && (p.z > -32 || cam.getWorldDirection(V()).z > 0))) {
    mirror.copy(cam);
    mirror.layers.set(0);
    mirror.position.y = -p.y;
    let look = cam.getWorldDirection(V());
    look.y *= -1;
    mirror.lookAt(look.add(mirror.position));
    sky.position.copy(mirror.position);
    water.visible = false;
    gl.setRenderTarget(target);
    gl.render(scene, mirror);
    gl.setRenderTarget(null);
    water.visible = true;
    sky.position.copy(p);
  }
  paint();
}
let prev = 0,
  avg = 0,
  count = 0;
function loop(ms) {
  requestAnimationFrame(loop);
  if (exporting) return;
  let dt = min(0.06, (ms - prev) / 1000);
  prev = ms;
  now += dt;
  if (tour) {
    let t = ms / 1000 - started;
    if (t >= 60) stop();
    else director(t);
  } else move(dt);
  draw(now);
  avg += dt;
  if (++count === 75) {
    if (quality === 1 && avg > 2.4 && ratio > 0.76) {
      ratio -= 0.16;
      resize();
    }
    avg = count = 0;
  }
}
window.videoExport = {
  runs: [{ id: "jianghu", duration: 60, durationSeconds: 60 }],
  begin(id, { fps: f = 30 } = {}) {
    fps = f;
    startTour();
    exporting = true;
    focus.set(0, 35, -38);
    return { frames: 60 * fps };
  },
  frame(i) {
    director(i / fps);
    draw(i / fps);
    return canvas;
  },
  end: stop,
};
canvas.addEventListener("webglcontextrestored", () => {
  gl.shadowMap.needsUpdate = true;
  draw(now);
});
ui();
detail(1);
goto(0, true);
draw(0);
$("#loading").remove();
requestAnimationFrame(loop);
