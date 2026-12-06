// Ciel, lumières, brouillard, eau et nuages
import * as THREE from 'three';
import { mulberry32 } from '../core/noise.js';
import { WORLD_HALF } from './heightfield.js';

export const SUN_DIR = new THREE.Vector3(-0.45, 0.75, -0.35).normalize();
const HORIZON = new THREE.Color(0xb9d3e8);
const ZENITH = new THREE.Color(0x3f7fcf);

export function createSky(scene) {
  scene.fog = new THREE.Fog(HORIZON.clone(), 3000, 26000);
  scene.background = HORIZON.clone();

  // Dôme de ciel (dégradé + soleil)
  const skyGeo = new THREE.SphereGeometry(32000, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      horizon: { value: HORIZON.clone() },
      zenith: { value: ZENITH.clone() },
      sunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform vec3 horizon; uniform vec3 zenith; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 d = normalize(vDir);
        float t = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizon, zenith, pow(t, 0.55));
        if (d.y < 0.0) col = mix(horizon, horizon * 0.85, clamp(-d.y * 4.0, 0.0, 1.0));
        float s = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.92, 0.75) * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.25);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);

  // Lumières
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x5a6b45, 1.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  sun.position.copy(SUN_DIR).multiplyScalar(100);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -25; sc.right = 25; sc.top = 25; sc.bottom = -25; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun);
  scene.add(sun.target);

  // Eau
  const waterGeo = new THREE.PlaneGeometry(90000, 90000, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshPhongMaterial({
    color: 0x1f5f8b, specular: 0x99bbdd, shininess: 60, transparent: true, opacity: 0.92,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = 0;
  water.renderOrder = 1;
  water.receiveShadow = true;
  scene.add(water);

  const clouds = createClouds(scene);

  return {
    sky, sun, hemi, water, clouds,
    update(camPos, focus) {
      sky.position.copy(camPos);
      water.position.x = Math.round(camPos.x / 1000) * 1000;
      water.position.z = Math.round(camPos.z / 1000) * 1000;
      // ombre portée centrée sur le point d'intérêt
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(SUN_DIR, 150);
      clouds.material.uniforms.fogColor.value.copy(scene.fog.color);
      clouds.material.uniforms.fogNear.value = scene.fog.near;
      clouds.material.uniforms.fogFar.value = scene.fog.far;
    },
  };
}

function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rnd = mulberry32(42);
  for (let i = 0; i < 14; i++) {
    const x = 34 + rnd() * 60, y = 40 + rnd() * 50, r = 18 + rnd() * 26;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createClouds(scene) {
  const rnd = mulberry32(2024);
  const quad = new THREE.PlaneGeometry(1, 1);
  const N = 1400;
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      map: { value: cloudTexture() },
      fogColor: { value: new THREE.Color() },
      fogNear: { value: 1000 },
      fogFar: { value: 20000 },
      sunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv; varying float vDepth; varying float vShade;
      void main() {
        vUv = uv;
        vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float s = length(instanceMatrix[0].xyz);
        vec4 mv = center + vec4(position.xy * s, 0.0, 0.0);
        vDepth = -mv.z;
        vShade = 0.82 + 0.18 * position.y * 2.0;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D map; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
      varying vec2 vUv; varying float vDepth; varying float vShade;
      void main() {
        #include <logdepthbuf_fragment>
        vec4 c = texture2D(map, vUv);
        float near = smoothstep(30.0, 250.0, vDepth);
        float f = smoothstep(fogNear, fogFar * 1.15, vDepth);
        vec3 col = mix(vec3(vShade), fogColor, f);
        gl_FragColor = vec4(col, c.a * near * (1.0 - f * 0.6));
        #include <colorspace_fragment>
      }`,
  });
  const im = new THREE.InstancedMesh(quad, mat, N);
  const m = new THREE.Matrix4();
  let n = 0;
  while (n < N) {
    const cx = (rnd() * 2 - 1) * WORLD_HALF * 1.2;
    const cz = (rnd() * 2 - 1) * WORLD_HALF * 1.2;
    const cy = 1500 + rnd() * 1300;
    const k = 4 + Math.floor(rnd() * 8);
    for (let i = 0; i < k && n < N; i++, n++) {
      const s = 250 + rnd() * 450;
      m.makeScale(s, s, s);
      m.setPosition(cx + (rnd() - 0.5) * 900, cy + (rnd() - 0.5) * 120, cz + (rnd() - 0.5) * 900);
      im.setMatrixAt(n, m);
    }
  }
  im.frustumCulled = false;
  im.renderOrder = 5;
  scene.add(im);
  return im;
}
