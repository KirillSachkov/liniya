// Сцена: лаковые трубки на матовом цветном листе, следы, круги от звуков, глаза.
import * as THREE from 'three';
import { N } from './creature.js';
import { clamp, lerp } from './shape.js';

const SEG = 12, CAP = 5, RINGS = N + CAP * 2, AREA = 36;
export const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const v3 = THREE.Vector3;

export class Tube {
  constructor(stage) {
    this.stage = stage;
    const g = (this.geo = new THREE.BufferGeometry()), n = RINGS * SEG;
    this.pos = new Float32Array(n * 3); this.nor = new Float32Array(n * 3); this.col = new Float32Array(n * 4);
    for (const [k, a] of [['position', this.pos], ['normal', this.nor], ['color', this.col]]) g.setAttribute(k, new THREE.BufferAttribute(a, k === 'color' ? 4 : 3).setUsage(THREE.DynamicDrawUsage));
    if (!Tube.index) {
      const ix = [];
      for (let i = 0; i < RINGS - 1; i++) for (let j = 0; j < SEG; j++) {
        const a = i * SEG + j, b = i * SEG + ((j + 1) % SEG), c = a + SEG, d = b + SEG;
        ix.push(a, b, c, b, d, c);
      }
      Tube.index = new THREE.BufferAttribute(new Uint16Array(ix), 1);
      Tube.cs = Array.from({ length: SEG }, (_, j) => [Math.cos((j / SEG) * Math.PI * 2), Math.sin((j / SEG) * Math.PI * 2)]);
    }
    g.setIndex(Tube.index);
    this.mesh = new THREE.Mesh(g, stage.ink);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.fr = new Float32Array(N * 9);
    stage.scene.add(this.mesh);
  }
  dispose() { this.stage.scene.remove(this.mesh); this.geo.dispose(); }

  update(p, r, col, closed, flat) {
    const F = this.fr;
    // Каркас с минимальным кручением: касательная t, нормаль n, бинормаль b.
    let nx = 0, ny = 1, nz = 0;
    for (let i = 0; i < N; i++) {
      const a = (closed ? (i - 1 + N) % N : Math.max(0, i - 1)) * 3, b = (closed ? (i + 1) % N : Math.min(N - 1, i + 1)) * 3;
      let tx = p[b] - p[a], ty = p[b + 1] - p[a + 1], tz = p[b + 2] - p[a + 2];
      const l = Math.hypot(tx, ty, tz) || 1e-6; tx /= l; ty /= l; tz /= l;
      if (i === 0 && Math.abs(ty) > 0.9) { nx = 1; ny = 0; }
      let d = nx * tx + ny * ty + nz * tz;
      nx -= tx * d; ny -= ty * d; nz -= tz * d;
      let m = Math.hypot(nx, ny, nz);
      if (m < 1e-3) { nx = ty; ny = tz; nz = tx; d = nx * tx + ny * ty + nz * tz; nx -= tx * d; ny -= ty * d; nz -= tz * d; m = Math.hypot(nx, ny, nz) || 1; }
      nx /= m; ny /= m; nz /= m;
      const o = i * 9;
      F[o] = tx; F[o + 1] = ty; F[o + 2] = tz; F[o + 3] = nx; F[o + 4] = ny; F[o + 5] = nz;
      F[o + 6] = ty * nz - tz * ny; F[o + 7] = tz * nx - tx * nz; F[o + 8] = tx * ny - ty * nx;
    }
    let twist = 0;
    if (closed) { // сшить рамки на стыке кольца
      const l = (N - 1) * 9;
      const x = F[l + 3] * F[3] + F[l + 4] * F[4] + F[l + 5] * F[5], y = F[l + 6] * F[3] + F[l + 7] * F[4] + F[l + 8] * F[5];
      twist = Math.atan2(y, x);
    }
    const P = this.pos, Q = this.nor, C = this.col;
    const ring = (k, i, rad, off, lean, tw) => {
      const o = i * 9, x = p[i * 3] + F[o] * off, y = p[i * 3 + 1] + F[o + 1] * off, z = p[i * 3 + 2] + F[o + 2] * off;
      const c0 = Math.cos(tw), s0 = Math.sin(tw), cl = Math.sqrt(1 - lean * lean);
      for (let j = 0; j < SEG; j++) {
        const c = Tube.cs[j][0] * c0 - Tube.cs[j][1] * s0, s = Tube.cs[j][0] * s0 + Tube.cs[j][1] * c0, q = (k * SEG + j) * 3;
        const ax = F[o + 3] * c + F[o + 6] * s, ay = F[o + 4] * c + F[o + 7] * s, az = F[o + 5] * c + F[o + 8] * s;
        P[q] = x + ax * rad; P[q + 2] = z + az * rad;
        P[q + 1] = flat >= 1 ? y + ay * rad : lerp(0.012 + ay * 0.008, y + ay * rad, flat);
        let mx = ax * cl + F[o] * lean, my = ay * cl + F[o + 1] * lean, mz = az * cl + F[o + 2] * lean;
        if (flat < 1) { my += (1 - flat) * 6; const m = Math.hypot(mx, my, mz); mx /= m; my /= m; mz /= m; }
        Q[q] = mx; Q[q + 1] = my; Q[q + 2] = mz;
        const h = (k * SEG + j) * 4; C[h] = col[i * 3]; C[h + 1] = col[i * 3 + 1]; C[h + 2] = col[i * 3 + 2]; C[h + 3] = flat;
      }
    };
    for (let k = 0; k < CAP; k++) {
      const a = (k / CAP) * Math.PI * 0.5;
      if (closed) ring(k, 0, r[0], 0, 0, 0); else ring(k, 0, r[0] * Math.sin(a), -r[0] * Math.cos(a), -Math.cos(a), 0);
    }
    for (let i = 0; i < N; i++) ring(CAP + i, i, r[i], 0, 0, closed ? (twist * i) / N : 0);
    for (let k = 0; k < CAP; k++) {
      const a = ((k + 1) / CAP) * Math.PI * 0.5;
      if (closed) ring(CAP + N + k, 0, r[0], 0, 0, 0); else ring(CAP + N + k, N - 1, r[N - 1] * Math.cos(a), r[N - 1] * Math.sin(a), Math.sin(a), 0);
    }
    for (const k of ['position', 'normal', 'color']) this.geo.attributes[k].needsUpdate = true;
  }
}

export class Stage {
  constructor(canvas) {
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.5, 200);
    this.cam = { right: new v3(1, 0, 0), dir: new v3(0, 1, 0), pos: this.camera.position };
    this.tilt = 0; this.par = [0, 0];
    this.studio();
    this.ink = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.09, envMapIntensity: 1 });
    // Альфа вершины = «объёмность»: сырые чернила не отражают свет, живая линия – отражает.
    this.ink.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb = mix(vColor.rgb, gl_FragColor.rgb, smoothstep(0.03, 0.8, vColor.a));'); };
    this.light = new THREE.SpotLight(0xffffff, 2.6, 0, 0.85, 0.9, 0);
    this.light.position.set(-9, 17, -7); this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048); this.light.shadow.radius = 5; this.light.shadow.bias = -0.0004; this.light.shadow.normalBias = 0.03;
    this.light.shadow.camera.near = 2; this.light.shadow.camera.far = 60;
    this.scene.add(this.light, this.light.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xff0000, 0.7); this.scene.add(this.hemi);
    this.floor(); this.trackMap(); this.contacts(); this.eyes(); this.beadMesh();
    this.ray = new THREE.Raycaster(); this.tmp = new v3();
    this.resize();
  }

  // Самодельная студия с софтбоксами – от неё блики на лаке.
  studio() {
    const s = new THREE.Scene(); s.background = new THREE.Color(0x15121a);
    const box = (x, y, z, w, h, i, c = 0xffffff) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    box(-6, 7, -4, 7, 2.6, 13); box(7, 5, 3, 1.8, 7, 8); box(0, 3.4, 9, 9, 1, 5); box(3, 8, -6, 2.4, 2.4, 8); box(-9, 1.5, 3, 1, 5, 4);
    const pm = new THREE.PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(s, 0.015).texture;
  }

  floor() {
    this.rip = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 99, 0)); this.ri = 0;
    this.fu = {
      c0: { value: new THREE.Color() }, c1: { value: new THREE.Color() }, tint: { value: new THREE.Color() }, tint1: { value: new THREE.Color() },
      wipe: { value: new THREE.Vector3(0, 0, 0) }, rip: { value: this.rip }, tracks: { value: null }, lamp: { value: new THREE.Vector3(0, 0, 0) },
      dark: { value: 0 }, area: { value: AREA }, grain: { value: 1 },
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.fu,
      vertexShader: 'varying vec2 w; void main(){ vec4 p=modelMatrix*vec4(position,1.); w=p.xz; gl_Position=projectionMatrix*viewMatrix*p; }',
      fragmentShader: `
        uniform vec3 c0,c1,tint,tint1,wipe,lamp; uniform vec4 rip[24]; uniform sampler2D tracks; uniform float dark,area; varying vec2 w;
        float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          float d=length(w-wipe.xy), k=smoothstep(wipe.z,wipe.z-.05,d);
          vec3 base=mix(c0,c1,k), tn=mix(tint,tint1,k);
          float t=texture2D(tracks, w/area+.5).r;
          vec3 c=mix(base,tn,clamp(t,0.,1.)*.6);
          for(int i=0;i<24;i++){ vec4 q=rip[i]; if(q.z>1.6||q.w<=0.) continue;
            float R=q.z*(2.1+q.w), e=length(w-q.xy)-R, a=pow(max(0.,1.-q.z/1.6),1.8)*min(q.w,1.3);
            float wd=.035+.05*q.w; c=mix(c,tn,a*.75*smoothstep(wd,wd*.45,abs(e)));
            c=mix(c,tn,a*.16*smoothstep(0.,-1.2,e)*step(e,0.)); }
          float edge=smoothstep(.05,0.,abs(d-wipe.z))*step(.01,wipe.z)*step(wipe.z,38.); c=mix(c,tn,edge);
          float L=exp(-dot(w-lamp.xy,w-lamp.xy)/38.); c*=mix(1.,.09+1.25*L,dark);
          c*=1.+(h(floor(w*70.))-.5)*.018;
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), m); p.position.z = -20;
    this.shade = new THREE.ShadowMaterial({ opacity: 0.42, transparent: true });
    const s = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), this.shade); s.position.y = 0.004; s.receiveShadow = true;
    this.scene.add(p, s);
  }

  trackMap() {
    this.rt = new THREE.WebGLRenderTarget(1536, 1536, { type: THREE.HalfFloatType, depthBuffer: false });
    this.fu.tracks.value = this.rt.texture;
    this.tcam = new THREE.OrthographicCamera(-AREA / 2, AREA / 2, AREA / 2, -AREA / 2, 0, 10);
    this.tcam.position.z = 5;
    this.tscene = new THREE.Scene();
    this.stampN = 0; this.STAMPS = 900;
    this.stamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: 'varying vec2 u; void main(){ u=position.xy; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 u; void main(){ float a=smoothstep(1.,.6,length(u))*.075; gl_FragColor=vec4(a,0.,0.,a); }',
    }), this.STAMPS);
    this.stamps.frustumCulled = false; this.stamps.count = 0;
    this.fadeM = new THREE.ShaderMaterial({ transparent: true, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcAlphaFactor, uniforms: { k: { value: 0.99 } }, vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'uniform float k; void main(){ gl_FragColor=vec4(0.,0.,0.,k); }' });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fadeM); q.frustumCulled = false; q.renderOrder = -1;
    this.tscene.add(q, this.stamps);
    this.m4 = new THREE.Matrix4();
  }
  stamp(x, z, r) {
    if (this.stampN >= this.STAMPS) return;
    this.m4.makeScale(r, r, 1).setPosition(x, -z, 0); // v текстуры растёт с z – переворачиваем
    this.m4.elements[13] = z;
    this.stamps.setMatrixAt(this.stampN++, this.m4);
  }

  // Мягкая тень касания: без неё лёгкие линии кажутся парящими.
  contacts() {
    this.CON = 900; this.cN = 0;
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); this.cA = new THREE.InstancedBufferAttribute(new Float32Array(this.CON), 1); g.setAttribute('al', this.cA);
    this.con = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color() } },
      vertexShader: 'attribute float al; varying vec2 u; varying float a; void main(){ u=position.xz; a=al; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 c; varying vec2 u; varying float a; void main(){ float d=max(0.,1.-dot(u,u)); gl_FragColor=vec4(c,d*d*a);\n#include <colorspace_fragment>\n}' }), this.CON);
    this.con.frustumCulled = false; this.con.renderOrder = 1; this.scene.add(this.con);
  }
  contact(x, z, r, h, k) {
    if (this.cN >= this.CON) return; const n = clamp(1 - Math.abs(h) / 0.7, 0, 1), s = r * (1.5 + 3 * (1 - n));
    this.m4.makeScale(s, 1, s).setPosition(x, 0.008, z); this.con.setMatrixAt(this.cN, this.m4); this.cA.setX(this.cN++, 0.42 * n * n * k);
  }

  eyes() {
    this.EYES = 160;
    const g = new THREE.SphereGeometry(1, 22, 16);
    this.eLook = new THREE.InstancedBufferAttribute(new Float32Array(this.EYES * 4), 4); this.eInk = new THREE.InstancedBufferAttribute(new Float32Array(this.EYES * 3), 3);
    g.setAttribute('look', this.eLook); g.setAttribute('ink', this.eInk);
    this.eu = { cam: { value: this.camera.position }, dim: { value: 1 } };
    this.eye = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: this.eu,
      vertexShader: 'attribute vec4 look; attribute vec3 ink; varying vec3 n,p,k; varying vec4 l; void main(){ n=normalize(position); l=look; k=ink; vec4 q=instanceMatrix*vec4(position,1.); p=q.xyz; gl_Position=projectionMatrix*viewMatrix*q; }',
      fragmentShader: `
        uniform vec3 cam; uniform float dim; varying vec3 n,p,k; varying vec4 l;
        void main(){
          vec3 N=normalize(n), V=normalize(cam-p), up=normalize(vec3(0.,1.,0.)-V*V.y+vec3(0.,0.,-.001));
          float sh=.80+.2*dot(N,normalize(vec3(-.3,1.,.2)));
          vec3 c=vec3(1.,.985,.96)*sh*dim;
          float d=dot(N,normalize(l.xyz)), aa=fwidth(d);
          c=mix(c,vec3(.02,.012,.03),smoothstep(.80-aa,.80+aa,d));
          vec3 H=normalize(V+normalize(vec3(-.45,.8,.1))); c+=smoothstep(.985,.992,dot(N,H))*vec3(.95);
          float y=dot(N,up), lim=mix(-1.05,1.05,l.w), ab=fwidth(y);
          c=mix(c,k*(.7+.5*max(0.,N.y))+.02+pow(max(0.,dot(N,H)),40.)*.35,smoothstep(lim-ab,lim+ab,y));
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`,
    }), this.EYES);
    this.eye.frustumCulled = false; this.eye.castShadow = false; this.eN = 0; this.scene.add(this.eye);
  }
  addEye(x, y, z, r, look, lid, ink, squash = 1) {
    if (this.eN >= this.EYES) return;
    this.m4.makeScale(r, r * squash, r).setPosition(x, y, z); this.eye.setMatrixAt(this.eN, this.m4);
    this.eLook.setXYZW(this.eN, look[0], look[1], look[2], lid); this.eInk.setXYZ(this.eN, ink[0], ink[1], ink[2]); this.eN++;
  }
  creatureEyes(c) {
    if (!c.eyeP || c.lid <= 0) return;
    const cam = this.cam, P = this.camera.position, e = c.eyeP;
    let dx = P.x - e[0], dy = P.y - e[1], dz = P.z - e[2]; const l = Math.hypot(dx, dy, dz) || 1;
    dx = (dx / l) * 0.75; dy = (dy / l) * 0.75 + 0.35; dz = (dz / l) * 0.75; const m = Math.hypot(dx, dy, dz); dx /= m; dy /= m; dz /= m;
    const knot = c.kind === 'knot', flat = clamp(c.flat * 1.2, 0.0, 1);
    const er = clamp(c.eyeR * 1.12, 0.1, 0.27) * (knot ? 1.9 : 1) * (1 + c.wide * 0.32) * Math.min(1, c.lid * 2 + 0.4), off = knot ? c.Rb * 0.8 : c.eyeR * 0.75 + er * 0.35;
    const x = e[0] + dx * off * flat, y = lerp(er * 0.25, e[1] + dy * off, flat), z = e[2] + dz * off * flat;
    const ink = [c.col[c.head * 3], c.col[c.head * 3 + 1], c.col[c.head * 3 + 2]], sq = lerp(0.35, 1, flat);
    if (knot) return this.addEye(x, y, z, er, c.look, c.lid, ink);
    for (const s of [-1, 1]) this.addEye(x + cam.right.x * er * 0.97 * s, y, z + cam.right.z * er * 0.97 * s, er, c.look, c.lid, ink, sq);
  }

  beadMesh() {
    this.BEADS = 80;
    this.bead = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 }), this.BEADS);
    this.bead.castShadow = true; this.bead.frustumCulled = false; this.bead.count = 0;
    this.bead.setColorAt(0, new THREE.Color(1, 1, 1)); this.scene.add(this.bead); this.tc = new THREE.Color();
  }
  setBeads(list) {
    this.bead.count = Math.min(list.length, this.BEADS);
    for (let i = 0; i < this.bead.count; i++) { const b = list[i], s = b.squash; this.m4.makeScale(b.r * (2 - s), b.r * s, b.r * (2 - s)).setPosition(b.x, b.y, b.z); this.bead.setMatrixAt(i, this.m4); this.bead.setColorAt(i, this.tc.setRGB(...b.color)); }
    this.bead.instanceMatrix.needsUpdate = true; if (this.bead.instanceColor) this.bead.instanceColor.needsUpdate = true;
  }

  ripple(x, z, s) { this.rip[this.ri].set(x, z, 0, s); this.ri = (this.ri + 1) % 24; }

  sheet(s, at) {
    const u = this.fu;
    u.c0.value.copy(u.c1.value); u.tint.value.copy(u.tint1.value); u.c1.value.set(s.floor); u.tint1.value.set(s.tint);
    this.shade.color.set(s.shadow); this.con.material.uniforms.c.value.set(s.shadow); this.hemi.groundColor.set(s.floor); this.dark = s.lamp ? 1 : 0;
    u.wipe.value.set(at ? at[0] : 0, at ? at[1] : 0, at ? 0.02 : 99); this.r.setClearColor(s.floor);
  }

  resize() {
    const w = innerWidth, h = innerHeight; this.w = w; this.h = h;
    this.r.setPixelRatio(this.dpr); this.r.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.place();
  }
  place() {
    const t = Math.tan((this.camera.fov * Math.PI) / 360), a = this.camera.aspect;
    this.half = Math.max(5.6, 4.9 / a); // половина видимой высоты листа
    const d = (this.half / t) * lerp(1, 0.98, this.tilt), el = lerp(Math.PI / 2 - 0.0005, 0.84, this.tilt * this.tilt * (3 - 2 * this.tilt)), yaw = this.par[0] * 0.09 * this.tilt;
    this.el = el;
    const c = this.camera; c.position.set(Math.sin(yaw) * Math.cos(el) * d, Math.sin(el) * d, Math.cos(yaw) * Math.cos(el) * d);
    c.up.set(0, 1, 0); if (this.tilt < 0.02) c.up.set(0, 0, -1);
    c.lookAt(0, 0.35 * this.tilt, 0); c.updateMatrixWorld();
    this.cam.right.set(Math.cos(yaw), 0, -Math.sin(yaw)); this.cam.dir.copy(c.position).normalize();
  }
  hitPlane(px, py, y = 0) {
    this.tmp.set((px / this.w) * 2 - 1, 1 - (py / this.h) * 2, 0.5); this.ray.setFromCamera(this.tmp, this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction, k = (y - o.y) / Math.min(d.y, -0.02);
    return [o.x + d.x * k, o.z + d.z * k];
  }
  project(x, y, z) { this.tmp.set(x, y, z).project(this.camera); return [(this.tmp.x * 0.5 + 0.5) * this.w, (0.5 - this.tmp.y * 0.5) * this.h, this.tmp.x, this.tmp.y]; }
  unitsPerPx(x, z) { return (2 * Math.tan((this.camera.fov * Math.PI) / 360) * Math.hypot(this.camera.position.x - x, this.camera.position.y, this.camera.position.z - z)) / this.h; }

  render(dt, cursor) {
    const u = this.fu;
    if (u.wipe.value.z < 60) u.wipe.value.z += dt * (9 + u.wipe.value.z * 1.3);
    u.dark.value += ((this.dark || 0) - u.dark.value) * Math.min(1, dt * 2.5);
    const D = u.dark.value; this.lampP = this.lampP || [0, 0];
    this.lampP[0] += (cursor.x - this.lampP[0]) * Math.min(1, dt * 7); this.lampP[1] += (cursor.z - this.lampP[1]) * Math.min(1, dt * 7);
    u.lamp.value.set(this.lampP[0], this.lampP[1], 0);
    // На ночном листе свет держит рука: тени разбегаются от курсора.
    this.light.position.set(lerp(-9, this.lampP[0], D), lerp(17, 5.4, D), lerp(-7, this.lampP[1], D));
    this.light.target.position.set(this.lampP[0] * D, 0, this.lampP[1] * D);
    this.light.angle = lerp(0.85, 1.3, D); this.light.decay = D * 0.9; this.light.intensity = lerp(2.6, 26, D); this.light.shadow.camera.near = lerp(2, 0.4, D);
    this.scene.environmentIntensity = lerp(1, 0.3, D); this.eu.dim.value = lerp(1, 0.92, D); this.shade.opacity = lerp(0.42, 0.75, D);
    for (const q of this.rip) q.z += dt;
    this.stamps.count = this.stampN; this.stamps.instanceMatrix.needsUpdate = true; this.fadeM.uniforms.k.value = Math.exp(-dt / 11);
    const ac = this.r.autoClear; this.r.autoClear = false; this.r.setRenderTarget(this.rt); this.r.render(this.tscene, this.tcam); this.r.setRenderTarget(null); this.r.autoClear = ac; this.stampN = 0;
    this.con.count = this.cN; this.con.instanceMatrix.needsUpdate = true; this.cA.needsUpdate = true; this.cN = 0; this.hemi.intensity = lerp(0.7, 0.25, D);
    this.eye.count = this.eN; this.eye.instanceMatrix.needsUpdate = true; this.eLook.needsUpdate = true; this.eInk.needsUpdate = true;
    this.r.render(this.scene, this.camera); this.eN = 0;
  }
}
