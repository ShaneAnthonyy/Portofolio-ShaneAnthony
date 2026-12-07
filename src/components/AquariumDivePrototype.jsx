import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { FontLoader } from 'three/addons/loaders/FontLoader.js'
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js'
import Hero from './Hero.jsx'
import { createScrollSign } from './MinecraftScrollSign.js'
import useSectionProgress, { getSectionProgress } from '../hooks/useSectionProgress.js'

const selectDiveProgress = (s) => ({
  reduced: s.reduced,
  dive94: s.dive >= 0.94,
  reducedDive: s.reduced ? s.dive : 0,
})
import { resolveQuality, effectivePixelRatio } from '../animation/quality.js'
import { arrivalProgress } from '../animation/diveArrival.js'
import { worldTime } from '../animation/worldTime.js'
import { createMinecraftSky } from '../scenes/minecraftSky.js'

const DIVE_POS_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, 2.5, 12.0),
    new THREE.Vector3(2.4, 4.3, 9.6),
    new THREE.Vector3(1.15, 7.9, 5.1),
    new THREE.Vector3(0.0, 6.8, 1.85),
    new THREE.Vector3(0.0, 3.35, 0.75),
    new THREE.Vector3(0.0, 2.5, 0.5),
  ],
  false,
  'centripetal',
  0.5
)

const DIVE_TGT_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, 2.2, 0.0),
    new THREE.Vector3(-0.18, 2.1, -0.25),
    new THREE.Vector3(0.0, 2.0, -0.2),
    new THREE.Vector3(0.0, 0.95, -0.15),
    new THREE.Vector3(0.0, 1.8, -3.4),
    new THREE.Vector3(0.0, 2.0, -6.0),
  ],
  false,
  'centripetal',
  0.5
)

const DIVE_SEG_P = [0.0, 0.24, 0.48, 0.67, 0.82, 1.0]
const _camPos = new THREE.Vector3()
const _camTgt = new THREE.Vector3()

const smooth = (t) => t * t * (3 - 2 * t)
const lerp = (a, b, t) => a + (b - a) * t
const clampQ = (v, lo, hi) => (lo == null || hi == null ? v : Math.min(hi, Math.max(lo, v)))

function progressToSplineU(progress) {
  const p = Math.min(Math.max(progress, 0), 1)
  const n = DIVE_SEG_P.length - 1
  for (let i = 0; i < n; i++) {
    if (p <= DIVE_SEG_P[i + 1] || i === n - 1) {
      const local = (p - DIVE_SEG_P[i]) / (DIVE_SEG_P[i + 1] - DIVE_SEG_P[i] || 1)
      return (i + Math.min(Math.max(local, 0), 1)) / n
    }
  }
  return 1
}

function sampleKeys(progress) {
  const p = Math.min(Math.max(progress, 0), 1)
  const u = progressToSplineU(p)
  DIVE_POS_CURVE.getPoint(u, _camPos)
  DIVE_TGT_CURVE.getPoint(u, _camTgt)
  // Subtle buoyancy catch right after piercing the water surface (p = 0.77..0.95)
  const buoyT = Math.min(Math.max((p - 0.77) / 0.18, 0), 1)
  if (buoyT > 0 && buoyT < 1) {
    _camPos.y -= Math.sin(buoyT * Math.PI) * Math.exp(-buoyT * 1.4) * 0.34
  }
  return {
    pos: [_camPos.x, _camPos.y, _camPos.z],
    tgt: [_camTgt.x, _camTgt.y, _camTgt.z],
  }
}

function phaseOf(p) {
  if (p < 0.25) return 'FRONT'
  if (p < 0.52) return 'RISE'
  if (p < 0.72) return 'TOP'
  if (p < 0.96) return 'ENTER'
  return 'REVEAL'
}

function downscaleTextures(root, maxDim, disposables) {
  const seen = new Set()
  try {
    root.traverse((n) => {
      if (!n.isMesh || !n.material) return
      const mats = Array.isArray(n.material) ? n.material : [n.material]
      mats.forEach((m) => {
        ;['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach((key) => {
          const tex = m[key]
          if (!tex || !tex.image || seen.has(tex)) return
          seen.add(tex)
          const w = tex.image.width
          const h = tex.image.height
          if (!w || !h || (w <= maxDim && h <= maxDim)) return
          const s = maxDim / Math.max(w, h)
          const cv = document.createElement('canvas')
          cv.width = Math.max(1, Math.round(w * s))
          cv.height = Math.max(1, Math.round(h * s))
          cv.getContext('2d').drawImage(tex.image, 0, 0, cv.width, cv.height)
          const nt = new THREE.CanvasTexture(cv)
          nt.colorSpace = tex.colorSpace
          nt.flipY = tex.flipY
          nt.generateMipmaps = tex.generateMipmaps
          nt.wrapS = tex.wrapS
          nt.wrapT = tex.wrapT
          nt.magFilter = tex.magFilter
          nt.minFilter = tex.minFilter
          nt.anisotropy = tex.anisotropy
          m[key] = nt
          disposables.push(nt)
        })
      })
    })
  } catch {
  }
}

function measureRoot(root) {
  root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  box.getSize(size)
  box.getCenter(center)
  const vals = [size.x, size.y, size.z, center.x, center.y, center.z]
  if (!vals.every(Number.isFinite)) return null
  return { size, center }
}

function fitScale(dims, target) {
  const maxDim = Math.max(dims.x, dims.y, dims.z)
  const expMax = Math.max(target[0], target[1], target[2])
  if (maxDim > expMax * 4 || maxDim < expMax * 0.05) {
    return { s: 0, ok: false, reason: `scale out of range (${maxDim.toFixed(2)} vs ~${expMax})` }
  }
  return { s: Math.min(target[0] / dims.x, target[1] / dims.y, target[2] / dims.z), ok: true }
}

function inTankBounds(x, y, z) {
  return Math.abs(x) <= 7 && y >= -3 && y <= 9 && Math.abs(z) <= 7
}

function gradeSlot(root, factor) {
  root.traverse((n) => {
    if (!n.isMesh || !n.material) return
    const mats = Array.isArray(n.material) ? n.material : [n.material]
    mats.forEach((m) => {
      if (!m.transparent && m.color) m.color.multiplyScalar(factor)
    })
  })
}

const shadeU = { uTime: { value: 0 } }
const CAUSTIC_DAY = new THREE.Color(0x8ee8f8)
const CAUSTIC_MOON = new THREE.Color(0x6d9fd4)
const waterU = {
  rect: { value: new THREE.Vector4(-4, -2, 4, 2) },
  topY: { value: 4 },
  botY: { value: 0 },
  impact: { value: 0 },
  lightDir: { value: new THREE.Vector3(0.35, 0.84, -0.42).normalize() },
  causticColor: { value: new THREE.Color(0x9beeff) },
  causticStrength: { value: 1.0 },
}
const horizonU = {
  day: { value: new THREE.Color(0xf7c787) },
  night: { value: new THREE.Color(0x6070b4) },
  k: { value: 0 },
}
const HORIZON_START = 25
const HORIZON_END = 55
const HORIZON_CAP = 0.75
function shadeMat(mat, { caustic = 0, fresnel = 0, fresnelColor = [0.45, 0.65, 0.75], depth = false, horizon = null } = {}) {
  if (!mat || !mat.isMeshStandardMaterial) return mat
  const key = `shade-c${caustic.toFixed(3)}-f${fresnel.toFixed(2)}-d${depth ? 1 : 0}-h${horizon ? 1 : 0}`
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShadeTime = shadeU.uTime
    if (depth || caustic > 0) {
      shader.uniforms.uVolTop = waterU.topY
      shader.uniforms.uVolBot = waterU.botY
    }
    if (caustic > 0) {
      shader.uniforms.uWaterRect = waterU.rect
      shader.uniforms.uCausticDir = waterU.lightDir
      shader.uniforms.uCausticColor = waterU.causticColor
      shader.uniforms.uCausticStrength = waterU.causticStrength
    }
    if (horizon) {
      shader.uniforms.uHorDay = horizonU.day
      shader.uniforms.uHorNight = horizonU.night
      shader.uniforms.uHorK = horizonU.k
    }
    shader.vertexShader =
      'varying vec3 vShadeW;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vShadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      )
    let fs = 'varying vec3 vShadeW;\nuniform float uShadeTime;\n' + shader.fragmentShader
    if (depth || caustic > 0) {
      fs = 'uniform float uVolTop;\nuniform float uVolBot;\n' + fs
    }
    if (horizon) {
      fs = 'uniform vec3 uHorDay;\nuniform vec3 uHorNight;\nuniform float uHorK;\n' + fs
      fs = fs.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float hdist = distance(cameraPosition, vShadeW);
          float hdf = smoothstep(${horizon.start.toFixed(1)}, ${horizon.end.toFixed(1)}, hdist);
          float hhf = 1.0 - 0.65 * smoothstep(-1.0, 1.5, vShadeW.y);
          float hb = hdf * hhf * ${horizon.cap.toFixed(2)};
          hb += (fract(sin(dot(vShadeW.xz, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.02;
          vec3 htint = mix(uHorDay, uHorNight, uHorK);
          diffuseColor.rgb = mix(diffuseColor.rgb, htint, clamp(hb, 0.0, 0.8));
        }`
      )
    }
    if (depth) {
      fs = fs.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float wdepth = clamp((uVolTop - vShadeW.y) / max(uVolTop - uVolBot, 0.001), 0.0, 1.0);
          diffuseColor.rgb *= mix(1.0, 0.88, wdepth * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.94, 1.0) + vec3(0.0, 0.02, 0.035), wdepth * 0.45);
        }`
      )
    }
    if (caustic > 0) {
      fs =
        `uniform vec4 uWaterRect;
uniform vec3 uCausticDir;
uniform vec3 uCausticColor;
uniform float uCausticStrength;
vec2 causticHash2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float causticWeb(vec2 p, float t) {
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int cy = -1; cy <= 1; cy++) {
    for (int cx = -1; cx <= 1; cx++) {
      vec2 nb = vec2(float(cx), float(cy));
      vec2 h = causticHash2(ip + nb);
      vec2 pt = nb + 0.5 + 0.36 * sin(t + 6.2831 * h) - fp;
      float d = dot(pt, pt);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  return pow(clamp(1.0 - edge * 2.35, 0.0, 1.0), 3.0);
}
` + fs
      fs = fs.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uCausticStrength > 0.005) {
          float cDepth = max(uVolTop - vShadeW.y, 0.0);
          vec3 cL = normalize(uCausticDir);
          // Snell refraction into water (n_air / n_water = 0.75)
          vec3 rL = normalize(vec3(cL.x * 0.75, max(cL.y, 0.34), cL.z * 0.75));
          // Project fragment point along refracted sun ray to the water surface
          vec2 surfHit = vShadeW.xz + (rL.xz / max(rL.y, 0.52)) * (cDepth * 0.55);
          // Soft margin inside tank footprint + directional sunlight bias across the floor
          vec2 edgeIn = smoothstep(vec2(-0.08), vec2(0.32), min(vShadeW.xz - uWaterRect.xy, uWaterRect.zw - vShadeW.xz));
          vec2 tankCenter = 0.5 * (uWaterRect.xy + uWaterRect.zw);
          vec2 tankHalf = max(0.5 * (uWaterRect.zw - uWaterRect.xy), vec2(0.01));
          vec2 tankNorm = clamp((vShadeW.xz - tankCenter) / tankHalf, vec2(-1.0), vec2(1.0));
          float lowSun = 1.0 - smoothstep(0.38, 0.88, rL.y);
          float dirBias = mix(1.0, clamp(0.76 - 0.52 * dot(tankNorm, rL.xz), 0.22, 1.22), lowSun);
          float boundsMask = edgeIn.x * edgeIn.y * dirBias;
          // World surface normal so undersides / shaded back faces of rocks don't glow
          vec3 cRaw = cross(dFdx(vShadeW), dFdy(vShadeW));
          float cLen = length(cRaw);
          vec3 cN = cLen > 1e-5 ? (cRaw / cLen) * (gl_FrontFacing ? 1.0 : -1.0) : vec3(0.0, 1.0, 0.0);
          float facing = smoothstep(-0.05, 0.45, dot(cN, rL));
          // Gently elongate caustic cells along low sun azimuth
          vec2 cuv = surfHit * 1.15;
          float hLen = length(rL.xz);
          if (hLen > 0.001) {
            vec2 az = rL.xz / hLen;
            float along = dot(cuv, az);
            cuv -= az * (along * lowSun * 0.45);
          }
          // Liquid ripple domain warp + dual interfering Voronoi caustic webs
          float ct = uShadeTime * 0.75;
          cuv += 0.14 * vec2(sin(cuv.y * 2.1 + ct * 0.85), cos(cuv.x * 2.3 - ct * 0.72));
          float w1 = causticWeb(cuv + vec2(ct * 0.08, -ct * 0.05), ct * 1.15);
          float w2 = causticWeb(cuv * 1.46 + vec2(3.7 - ct * 0.06, -2.4 + ct * 0.07), -ct * 0.88 + 1.7);
          float web = w1 * 0.62 + w2 * 0.44 + w1 * w2 * 1.10;
          float subMask = smoothstep(0.0, 0.35, cDepth);
          float ca = web * ${caustic.toFixed(3)} * 2.85 * uCausticStrength * boundsMask * facing * subMask;
          totalEmissiveRadiance += uCausticColor * ca;
        }`
      )
    }
    if (fresnel > 0) {
      fs = fs.replace(
        '#include <opaque_fragment>',
        `{
          vec3 shV = normalize(vViewPosition);
          float shF = pow(1.0 - abs(dot(normalize(normal), shV)), 3.0);
          outgoingLight += vec3(${fresnelColor.join(', ')}) * (shF * ${fresnel.toFixed(2)});
        }
        #include <opaque_fragment>`
      )
    }
    shader.fragmentShader = fs
  }
  mat.customProgramCacheKey = () => key
  return mat
}
function shadeWater(mat) {
  if (!mat || !mat.isMeshBasicMaterial) return mat
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShadeTime = shadeU.uTime
    shader.uniforms.uWaterRect = waterU.rect
    shader.uniforms.uWaterImpact = waterU.impact
    shader.uniforms.uLightDir = waterU.lightDir
    shader.uniforms.uLightCol = waterU.causticColor
    shader.uniforms.uLightStr = waterU.causticStrength
    shader.uniforms.uSkyCol = horizonU.day
    shader.uniforms.uDarkness = horizonU.k
    shader.vertexShader =
      `varying vec3 vShadeW;
varying float vWaveH;
uniform float uShadeTime;
uniform vec4 uWaterRect;
uniform float uWaterImpact;
` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          {
            vec3 w0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
            float wt = uShadeTime;
            float h =
              sin(w0.x * 1.15 + w0.z * 0.65 + wt * 1.35) * 0.036 +
              sin(w0.x * -0.85 + w0.z * 1.55 - wt * 1.10) * 0.028 +
              sin(w0.x * 2.15 - w0.z * 1.75 + wt * 1.95) * 0.016 +
              cos(w0.x * 0.55 - w0.z * 2.45 + wt * 1.50) * 0.012;
            if (uWaterImpact > 0.001) {
              float impD = length(w0.xz - vec2(0.0, 0.72));
              h += sin(impD * 9.5 - uWaterImpact * 14.0) * exp(-impD * 0.85) * sin(uWaterImpact * 3.14159) * 0.095;
            }
            vec2 ewV = min(w0.xz - uWaterRect.xy, uWaterRect.zw - w0.xz);
            float edgeCalm = mix(0.68, 1.0, smoothstep(0.0, 0.40, min(ewV.x, ewV.y)));
            h *= edgeCalm;
            transformed.z += h;
            vWaveH = h;
          }`
        )
        .replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n vShadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        )
    let fs =
      `varying vec3 vShadeW;
varying float vWaveH;
uniform float uShadeTime;
uniform vec4 uWaterRect;
uniform float uWaterImpact;
uniform vec3 uLightDir;
uniform vec3 uLightCol;
uniform float uLightStr;
uniform vec3 uSkyCol;
uniform float uDarkness;
vec3 waterRipples(vec2 p, float t, float imp) {
  vec2 g = vec2(0.0);
  float crest = 0.0;
  // Macro swells aligned with vertex wave displacement
  float p1 = p.x * 1.15 + p.y * 0.65 + t * 1.35;
  float p2 = p.x * -0.85 + p.y * 1.55 - t * 1.10;
  float p3 = p.x * 2.15 - p.y * 1.75 + t * 1.95;
  float p4 = p.x * 0.55 - p.y * 2.45 + t * 1.50;
  g += cos(p1) * 0.062 * vec2(1.15, 0.65);
  g += cos(p2) * 0.052 * vec2(-0.85, 1.55);
  g += cos(p3) * 0.034 * vec2(2.15, -1.75);
  g += -sin(p4) * 0.026 * vec2(0.55, -2.45);
  crest += sin(p1) * 0.32 + sin(p2) * 0.28 + sin(p3) * 0.20 + cos(p4) * 0.14;
  // Organic domain-warped medium & crisp capillary wavelets (peaked crests, smooth troughs)
  vec2 q = p + vec2(sin(p.y * 1.45 + t * 0.90), cos(p.x * 1.55 - t * 0.80)) * 0.26;
  float r1 = q.x * 3.5 + q.y * 2.1 - t * 2.35;
  float r2 = q.x * -2.7 + q.y * 4.4 + t * 2.05;
  float r3 = q.x * 5.8 - q.y * 3.9 + t * 2.85;
  float r4 = q.x * -4.5 - q.y * 6.3 - t * 2.55;
  float r5 = q.x * 8.4 + q.y * 5.7 - t * 3.40;
  float r6 = q.x * -6.9 + q.y * 9.2 + t * 3.10;
  g += (cos(r1) + 0.65 * cos(2.0 * r1)) * 0.020 * vec2(3.5, 2.1);
  g += (cos(r2) + 0.65 * cos(2.0 * r2)) * 0.017 * vec2(-2.7, 4.4);
  g += (cos(r3) + 0.55 * cos(2.0 * r3)) * 0.011 * vec2(5.8, -3.9);
  g += (cos(r4) + 0.55 * cos(2.0 * r4)) * 0.009 * vec2(-4.5, -6.3);
  g += cos(r5) * 0.0055 * vec2(8.4, 5.7);
  g += cos(r6) * 0.0045 * vec2(-6.9, 9.2);
  crest += (sin(r1) + sin(r2)) * 0.24 + (sin(r3) + sin(r4)) * 0.16 + (sin(r5) + sin(r6)) * 0.08;
  // Gentle dual-center aquarium circulation / fish surface rings
  vec2 rc1 = p - vec2(-1.05, -0.30);
  float rd1 = length(rc1) + 0.001;
  float rph1 = rd1 * 5.8 - t * 2.5;
  float renv1 = exp(-rd1 * 0.45) * 0.026;
  g += (rc1 / rd1) * cos(rph1) * 5.8 * renv1;
  crest += sin(rph1) * renv1 * 9.0;
  vec2 rc2 = p - vec2(1.45, 0.25);
  float rd2 = length(rc2) + 0.001;
  float rph2 = rd2 * 6.6 - t * 2.8 + 1.4;
  float renv2 = exp(-rd2 * 0.52) * 0.022;
  g += (rc2 / rd2) * cos(rph2) * 6.6 * renv2;
  crest += sin(rph2) * renv2 * 8.0;
  // Expanding plunge impact ripples
  if (imp > 0.001) {
    vec2 ic = p - vec2(0.0, 0.72);
    float id = length(ic) + 0.001;
    float iph = id * 9.5 - imp * 14.0;
    float ienv = exp(-id * 0.78) * sin(imp * 3.14159);
    g += (ic / id) * cos(iph) * 0.48 * ienv;
    crest += pow(sin(iph) * 0.5 + 0.5, 2.0) * ienv * 1.5;
  }
  return vec3(g, crest);
}
` + shader.fragmentShader
    fs = fs.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        vec3 rw = waterRipples(vShadeW.xz, uShadeTime, uWaterImpact);
        vec3 wn = normalize(vec3(-rw.x, 1.0, -rw.y));
        vec3 V = normalize(cameraPosition - vShadeW);
        vec3 N = gl_FrontFacing ? wn : -wn;
        vec3 L = normalize(uLightDir);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = 0.04 + 0.96 * pow(1.0 - ndv, 3.8);
        vec3 R = reflect(-V, N);
        // High-contrast reflected sky gradient (dark rim -> bright horizon -> cool zenith)
        // so every tilted ripple facet catches glossy light/dark reflection across the whole tank
        vec3 skyRim = mix(vec3(0.05, 0.22, 0.30), vec3(0.02, 0.06, 0.12), uDarkness);
        vec3 skyHor = mix(uSkyCol * 1.18 + vec3(0.06, 0.10, 0.12), vec3(0.14, 0.22, 0.38), uDarkness * 0.65);
        vec3 skyZen = mix(vec3(0.16, 0.48, 0.84), vec3(0.03, 0.07, 0.18), uDarkness);
        float horBand = exp(-pow((R.y - 0.22) * 4.2, 2.0));
        vec3 skyRefl = mix(skyRim, skyZen, smoothstep(-0.08, 0.55, R.y));
        skyRefl = mix(skyRefl, skyHor, clamp(horBand * 0.85, 0.0, 1.0));
        float crest = smoothstep(-0.55, 0.95, rw.z);
        float slope = clamp(length(rw.xy) * 1.55, 0.0, 1.0);
        vec2 ew = min(vShadeW.xz - uWaterRect.xy, uWaterRect.zw - vShadeW.xz);
        float edgeDist = min(ew.x, ew.y);
        float meniscus = (1.0 - smoothstep(0.03, 0.20, edgeDist)) * (0.72 + 0.45 * smoothstep(-0.05, 0.05, vWaveH));
        float splashRing = 0.0;
        if (uWaterImpact > 0.001) {
          float impD = length(vShadeW.xz - vec2(0.0, 0.72));
          float impR = sin(impD * 9.5 - uWaterImpact * 14.0) * 0.5 + 0.5;
          splashRing = pow(impR, 2.0) * exp(-impD * 0.82) * sin(uWaterImpact * 3.14159);
        }
        if (gl_FrontFacing) {
          vec3 deepCol = mix(vec3(0.05, 0.26, 0.36), vec3(0.02, 0.09, 0.15), uDarkness);
          vec3 crestCol = mix(vec3(0.18, 0.62, 0.76), vec3(0.07, 0.24, 0.36), uDarkness);
          // Slope-based glassy facet shading (wave faces tilted toward light vs away)
          float facetLight = smoothstep(-0.28, 0.42, dot(wn.xz, normalize(L.xz + vec2(0.0001))) * 0.85 + rw.y * 0.45);
          vec3 waterCol = mix(deepCol, crestCol, clamp(crest * 0.48 + facetLight * 0.52, 0.0, 1.0));
          vec3 col = mix(waterCol, skyRefl, clamp(fresnel * 0.86 + horBand * 0.22 * slope, 0.0, 0.90));
          // Crisp glossy sun/moon specular glint (tighter lobes: zero cloudy fog over fish)
          vec3 H = normalize(L + V);
          float ndh = max(dot(N, H), 0.0);
          float specGloss = pow(ndh, 68.0) * 0.26;
          float specSparkle = pow(ndh, 280.0) * 1.55;
          float spec = (specGloss + specSparkle) * clamp(uLightStr, 0.25, 1.35);
          // Sharp refracted highlight lines along steep ripple ridges
          float ridgeLight = pow(smoothstep(0.22, 0.88, slope), 1.6) * smoothstep(0.32, 0.92, crest) * (0.24 + 0.18 * clamp(uLightStr, 0.2, 1.2));
          col += uLightCol * (spec + ridgeLight);
          col += mix(vec3(0.58, 0.90, 0.98), uLightCol, 0.4) * (meniscus * (0.30 + 0.42 * fresnel));
          col += vec3(0.58, 0.90, 0.98) * (splashRing * 0.55);
          diffuseColor.rgb = col;
          // Crystal-clear wave troughs so fish & Voronoi caustics pop; glossy facets & sparkles stand out
          diffuseColor.a = clamp(
            diffuseColor.a * (0.46 + 0.54 * crest) +
            fresnel * 0.32 +
            horBand * slope * 0.14 +
            min(spec, 0.78) * 0.44 +
            ridgeLight * 0.36 +
            meniscus * 0.26 +
            splashRing * 0.36,
            0.06,
            0.84
          );
        } else {
          // Underside of the water surface (Snell's window + grazing Total Internal Reflection)
          float tir = smoothstep(0.22, 0.80, 1.0 - ndv);
          vec2 laz = normalize(L.xz + vec2(0.0001));
          float underRipple = smoothstep(-0.36, 0.36, dot(wn.xz, laz) * 1.35 + rw.y * 0.85 + rw.z * 0.22);
          float underRidge = pow(smoothstep(0.20, 0.82, slope), 1.5) * smoothstep(0.35, 0.95, crest);
          vec3 underDark = mix(vec3(0.05, 0.26, 0.36), vec3(0.02, 0.09, 0.15), uDarkness);
          vec3 underSilver = mix(vec3(0.46, 0.86, 0.96), skyHor * 0.95 + vec3(0.14, 0.30, 0.38), 0.52);
          vec3 col = mix(underDark, underSilver, clamp(tir * 0.45 + underRipple * 0.62, 0.0, 1.0));
          float underGlint = pow(max(dot(wn, normalize(L + vec3(0.0, 0.85, 0.0))), 0.0), 32.0) * slope * clamp(uLightStr, 0.25, 1.25);
          col += uLightCol * (underGlint * 0.72 + underRidge * 0.42);
          col += mix(vec3(0.62, 0.94, 1.0), uLightCol, 0.35) * (meniscus * 0.48);
          col += vec3(0.58, 0.90, 0.98) * (splashRing * 0.45);
          diffuseColor.rgb = col;
          diffuseColor.a = clamp(
            diffuseColor.a * 0.95 + tir * 0.22 + underRipple * 0.22 + underRidge * 0.18 + meniscus * 0.28 + splashRing * 0.30,
            0.12,
            0.78
          );
        }
      }`
    )
    shader.fragmentShader = fs
  }
  mat.customProgramCacheKey = () => 'shade-water-ripples'
  return mat
}
function shadeVolume(mat) {
  if (!mat || !mat.isMeshBasicMaterial) return mat
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uShadeTime = shadeU.uTime
    shader.uniforms.uVolTop = waterU.topY
    shader.uniforms.uVolBot = waterU.botY
    shader.vertexShader =
      'varying vec3 vShadeW;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n vShadeW = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      )
    let fs =
      'varying vec3 vShadeW;\nuniform float uShadeTime;\nuniform float uVolTop;\nuniform float uVolBot;\n' +
      shader.fragmentShader
    fs = fs.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        float wdepth = clamp((uVolTop - vShadeW.y) / max(uVolTop - uVolBot, 0.001), 0.0, 1.0);
        float wshape = smoothstep(0.0, 1.0, wdepth);
        diffuseColor.a *= mix(0.35, 1.0, wshape);
        diffuseColor.a *= mix(0.2, 1.0, smoothstep(1.0, 0.82, wdepth));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.95, 1.0) + vec3(0.0, 0.025, 0.04), wshape * 0.5);
        vec3 fdx = dFdx(vShadeW);
        vec3 fdy = dFdy(vShadeW);
        vec3 fn = normalize(cross(fdx, fdy));
        vec3 fv = normalize(cameraPosition - vShadeW);
        float vf = pow(1.0 - abs(dot(fn, fv)), 3.0);
        diffuseColor.rgb += vec3(0.35, 0.60, 0.68) * (vf * 0.10);
        float vs = sin(dot(vShadeW.xz, vec2(2.1, 1.7)) + uShadeTime * 0.05);
        diffuseColor.rgb += vec3(0.20, 0.35, 0.40) * (smoothstep(0.6, 1.0, abs(vs)) * 0.03);
      }`
    )
    shader.fragmentShader = fs
  }
  mat.customProgramCacheKey = () => 'shade-volume-basic'
  return mat
}
function getBlobTexture() {
  const S = 128
  const cv = document.createElement('canvas')
  cv.width = cv.height = S
  const g = cv.getContext('2d')
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  gr.addColorStop(0, 'rgba(0,0,0,0.55)')
  gr.addColorStop(0.6, 'rgba(0,0,0,0.25)')
  gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, S, S)
  return new THREE.CanvasTexture(cv)
}
function getTableShadowTexture() {
  const S = 128
  const cv = document.createElement('canvas')
  cv.width = cv.height = S
  const g = cv.getContext('2d')
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.25, 'rgba(255,255,255,0.95)')
  gr.addColorStop(0.55, 'rgba(255,255,255,0.48)')
  gr.addColorStop(0.85, 'rgba(255,255,255,0.06)')
  gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, S, S)
  return new THREE.CanvasTexture(cv)
}
function contactShadowGeometry(count) {
  const geo = new THREE.BufferGeometry()
  const uv = [], indices = []
  for (let p = 0; p < count; p++) {
    for (let z = 0; z <= 8; z++) {
      for (let x = 0; x <= 8; x++) {
        uv.push(x / 8, z / 8)
        if (x < 8 && z < 8) {
          const a = p * 81 + z * 9 + x
          indices.push(a, a + 9, a + 1, a + 1, a + 9, a + 10)
        }
      }
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 81 * 3), 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(count * 81 * 4), 4))
  geo.setIndex(indices)
  geo.attributes.position.setUsage(THREE.DynamicDrawUsage)
  geo.attributes.color.setUsage(THREE.DynamicDrawUsage)
  return geo
}
function placeContactShadow(mesh, patches, heightAt, inverse, point = new THREE.Vector3()) {
  const { position, color } = mesh.geometry.attributes
  for (let p = 0; p < patches.length; p++) {
    const patch = patches[p]
    const c = Math.cos(patch.angle || 0), s = Math.sin(patch.angle || 0)
    for (let z = 0; z <= 8; z++) {
      for (let x = 0; x <= 8; x++) {
        const dx = (x / 8 - 0.5) * patch.width, dz = (z / 8 - 0.5) * patch.depth
        const wx = patch.x + dx * c - dz * s, wz = patch.z + dx * s + dz * c
        point.set(wx, heightAt(wx, wz) + 0.004, wz)
        if (inverse) point.applyMatrix4(inverse)
        const i = p * 81 + z * 9 + x
        position.setXYZ(i, point.x, point.y, point.z)
        color.setXYZW(i, 1, 1, 1, patch.opacity)
      }
    }
  }
  const vertices = patches.length * 81
  if (position.updateRanges.length) position.updateRanges[0].count = Math.max(position.updateRanges[0].count, vertices * 3)
  else position.addUpdateRange(0, vertices * 3)
  if (color.updateRanges.length) color.updateRanges[0].count = Math.max(color.updateRanges[0].count, vertices * 4)
  else color.addUpdateRange(0, vertices * 4)
  position.needsUpdate = color.needsUpdate = true
  mesh.geometry.computeBoundingSphere()
}
function contactDisc(radius, opacity, map) {
  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2)
  const mat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity,
    map,
    depthWrite: false,
  })
  const m = new THREE.Mesh(geo, mat)
  m.rotation.x = -Math.PI / 2
  m.renderOrder = 2
  return m
}

function buildScene({ liteWater = false } = {}) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x06121f)
  scene.fog = new THREE.FogExp2(0x06121f, 0.02)

  const ambient = new THREE.AmbientLight(0x9dc4e2, 0.3)
  const hemi = new THREE.HemisphereLight(0x9fd4e8, 0x8a7a52, 0.5)
  scene.add(ambient)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xdff2ff, 0.75)
  sun.position.set(6.5, 8.5, 4.5)
  scene.add(sun)
  const fill = new THREE.DirectionalLight(0xffd9b0, 0.15)
  fill.position.set(4, 6, 5)
  scene.add(fill)
  const lightsBase = [
    [ambient, 0.3],
    [hemi, 0.5],
    [sun, 0.75],
    [fill, 0.15],
  ]

  const disposables = []
  const temp = { tank: [], floor: [], rocks: [], kelp: [], fish: [], water: [] }
  const mesh = (slot, geo, mat) => {
    disposables.push(geo, mat)
    const m = new THREE.Mesh(geo, mat)
    temp[slot].push(m)
    return m
  }
  const trackLoaded = (root, maxDim = 2048) => {
    downscaleTextures(root, maxDim, disposables)
    root.traverse((n) => {
      if (n.geometry && !disposables.includes(n.geometry)) disposables.push(n.geometry)
      if (n.material) {
        const mats = Array.isArray(n.material) ? n.material : [n.material]
        mats.forEach((m) => {
          if (!disposables.includes(m)) disposables.push(m)
        })
      }
    })
  }
  const retireTemp = (slot) => {
    temp[slot].forEach((o) => {
      if (o.parent) o.parent.remove(o)
      o.traverse((n) => {
        if (n.geometry) {
          n.geometry.dispose()
          const gi = disposables.indexOf(n.geometry)
          if (gi >= 0) disposables.splice(gi, 1)
        }
        if (n.material) {
          const mats = Array.isArray(n.material) ? n.material : [n.material]
          mats.forEach((m) => {
            m.dispose()
            const mi = disposables.indexOf(m)
            if (mi >= 0) disposables.splice(mi, 1)
          })
        }
      })
    })
    temp[slot].length = 0
  }

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xbfdce8,
    transparent: true,
    opacity: 0.1,
    roughness: 0.05,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  if (!liteWater) shadeMat(glassMat, { fresnel: 0.35 })
  const wallGeoX = new THREE.BoxGeometry(8, 5, 0.06)
  const wallGeoZ = new THREE.BoxGeometry(0.06, 5, 4)
  const back = mesh('tank', wallGeoX, glassMat)
  back.position.set(0, 2.5, -2)
  const front = mesh('tank', wallGeoX, glassMat)
  front.position.set(0, 2.5, 2)
  const left = mesh('tank', wallGeoZ, glassMat)
  left.position.set(-4, 2.5, 0)
  const right = mesh('tank', wallGeoZ, glassMat)
  right.position.set(4, 2.5, 0)
  ;[back, front, left, right].forEach((w) => {
    w.renderOrder = 9
  })
  scene.add(back, front, left, right)

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x232b33, roughness: 0.32, metalness: 0.35 })
  const postGeo = new THREE.BoxGeometry(0.18, 5.2, 0.18)
  const rimXGeo = new THREE.BoxGeometry(8.3, 0.18, 4.3)
  const rimZGeo = new THREE.BoxGeometry(0.18, 0.18, 4.3)
  disposables.push(postGeo, rimXGeo, rimZGeo, frameMat)
  const frame = new THREE.Group()
  temp.tank.push(frame)
  ;[[-4, -2], [4, -2], [-4, 2], [4, 2]].forEach(([x, z]) => {
    const post = new THREE.Mesh(postGeo, frameMat)
    post.position.set(x, 2.5, z)
    frame.add(post)
  })
  ;[0.05, 4.95].forEach((y) => {
    const rimX = new THREE.Mesh(rimXGeo, frameMat)
    rimX.position.set(0, y, 0)
    frame.add(rimX)
    ;[-4, 4].forEach((x) => {
      const rimZ = new THREE.Mesh(rimZGeo, frameMat)
      rimZ.position.set(x, y, 0)
      frame.add(rimZ)
    })
  })
  frame.traverse((o) => {
    if (o.isMesh) o.renderOrder = 10
  })
  scene.add(frame)

  const floorMat = new THREE.MeshStandardMaterial({ color: 0x8a7a58, roughness: 1 })
  if (!liteWater) shadeMat(floorMat, { caustic: 0.06, depth: true })
  const floor = mesh(
    'floor',
    new THREE.BoxGeometry(8, 0.3, 4),
    floorMat
  )
  floor.position.y = -0.15
  scene.add(floor)

  const alphaCanvas = document.createElement('canvas')
  alphaCanvas.width = 512
  alphaCanvas.height = 256
  const actx = alphaCanvas.getContext('2d')
  actx.fillStyle = '#ffffff'
  actx.fillRect(0, 0, 512, 256)
  actx.globalCompositeOperation = 'destination-out'
  const edgeFade = (x0, y0, x1, y1, fx, fy, fw, fh) => {
    const g = actx.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(0, 'rgba(0,0,0,1)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    actx.fillStyle = g
    actx.fillRect(fx, fy, fw, fh)
  }
  edgeFade(0, 0, 10, 0, 0, 0, 10, 256) 
  edgeFade(512, 0, 502, 0, 502, 0, 10, 256) 
  edgeFade(0, 0, 0, 6, 0, 0, 512, 6) 
  edgeFade(0, 256, 0, 250, 0, 250, 512, 6) 
  const waterAlphaTex = new THREE.CanvasTexture(alphaCanvas)
  waterAlphaTex.wrapS = waterAlphaTex.wrapT = THREE.ClampToEdgeWrapping
  disposables.push(waterAlphaTex)
  const waterMat = new THREE.MeshBasicMaterial({
    color: 0x3b8fa8,
    transparent: true,
    opacity: 0.35,
    alphaMap: waterAlphaTex,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  })
  if (!liteWater) shadeWater(waterMat)
  const water = mesh('water', new THREE.PlaneGeometry(8, 4, liteWater ? 1 : 48, liteWater ? 1 : 24), waterMat)
  water.rotation.x = -Math.PI / 2
  water.position.y = 4
  water.renderOrder = 3
  scene.add(water)

  const waterVolMat = new THREE.MeshBasicMaterial({
    color: 0x2f7890,
    transparent: true,
    opacity: 0.045,
    depthWrite: false,
    side: THREE.BackSide,
    toneMapped: false,
  })
  if (!liteWater) shadeVolume(waterVolMat)
  const waterVolume = mesh('water', new THREE.BoxGeometry(1, 1, 1), waterVolMat)
  waterVolume.position.set(0, 2, 0)
  waterVolume.scale.set(8, 4, 4)
  waterVolume.renderOrder = 2
  scene.add(waterVolume)

  const rockGeo = new THREE.DodecahedronGeometry(0.55, 0)
  disposables.push(rockGeo)
  const rockDefs = [
    { p: [-2.6, 0.69, -0.8], s: 1.35 },
    { p: [2.2, 0.63, -1.2], s: 0.95 },
    { p: [0.6, 0.59, 0.6], s: 0.75 },
  ]
  const rockTone = [0x515c67, 0x5a6470, 0x49525c]
  rockDefs.forEach(({ p, s }, i) => {
    const rm = new THREE.MeshStandardMaterial({
      color: rockTone[i % rockTone.length],
      roughness: 0.9,
      flatShading: true,
    })
    if (!liteWater) shadeMat(rm, { caustic: 0.05, depth: true })
    disposables.push(rm)
    const r = new THREE.Mesh(rockGeo, rm)
    temp.rocks.push(r)
    r.position.set(...p)
    r.scale.setScalar(s)
    r.rotation.set(p[0], p[2], 0)
    scene.add(r)
  })

  const kelpGeo = new THREE.ConeGeometry(0.22, 1.4, 6)
  disposables.push(kelpGeo)
  const kelpDefs = [
    [-3.0, 0.5, 3.9],
    [3.0, -0.2, 3.2],
    [-0.8, 1.2, 2.5],
  ]
  const kelpTone = [0x25643f, 0x2e7347, 0x1f5736]
  kelpDefs.forEach(([x, z, h], i) => {
    const km = new THREE.MeshStandardMaterial({
      color: kelpTone[i % kelpTone.length],
      roughness: 0.7,
      flatShading: true,
    })
    if (!liteWater) shadeMat(km, { caustic: 0.05, depth: true })
    disposables.push(km)
    const k = new THREE.Mesh(kelpGeo, km)
    temp.kelp.push(k)
    k.position.set(x, h / 2, z)
    k.scale.y = h / 1.4
    scene.add(k)
  })

  const fishMat = new THREE.MeshStandardMaterial({ color: 0xe8853d, roughness: 0.7 })
  const fish = new THREE.Group()
  const bodyGeo = new THREE.ConeGeometry(0.28, 0.9, 8)
  const tailGeo = new THREE.BoxGeometry(0.08, 0.35, 0.25)
  disposables.push(bodyGeo, tailGeo, fishMat)
  temp.fish.push(fish)
  const body = new THREE.Mesh(bodyGeo, fishMat)
  body.rotation.z = -Math.PI / 2
  const tail = new THREE.Mesh(tailGeo, fishMat)
  tail.position.x = -0.55
  fish.add(body, tail)
  fish.position.set(0, 2.6, 0)
  scene.add(fish)

  return { scene, water, waterMat, waterVolMat, disposables, temp, rockDefs, kelpDefs, trackLoaded, retireTemp, lightsBase }
}

export default memo(function AquariumDivePrototype({ integrated = false, onHealthy, onFail, onReturnComplete, onProgress, onBackdropPaused, onArrivalProgress, pauseBackdrop = false, presentationReady = true, probeRef = null, children, diveProgress, introComplete = false, magneticLanding = false, landingRef, returningToP0 = false, qualityMode = 'normal', backdropStyle } = {}) {
  const mountRef = useRef(null)
  const heroRevealRef = useRef(null)
  const [debug, setDebug] = useState({ p: 0, phase: 'FRONT' })
  const [heroMounted, setHeroMounted] = useState(false)
  const { reduced: progReduced, dive94, reducedDive } = useSectionProgress(selectDiveProgress)
  const diveProgressRef = useRef(diveProgress)
  diveProgressRef.current = diveProgress
  const returningRef = useRef(returningToP0)
  returningRef.current = returningToP0
  const sceneCommandRef = useRef(null)
  const integratedRef = useRef(integrated)
  const qualityModeRef = useRef(qualityMode)
  qualityModeRef.current = qualityMode
  const runtimeApplyRef = useRef(null)
  const pauseRef = useRef(pauseBackdrop)
  pauseRef.current = pauseBackdrop
  const presentationRef = useRef(presentationReady)
  presentationRef.current = presentationReady
  const loopControlRef = useRef(null)
  const cbRef = useRef({ onHealthy, onFail, onReturnComplete, onProgress, onBackdropPaused, onArrivalProgress })
  cbRef.current = { onHealthy, onFail, onReturnComplete, onProgress, onBackdropPaused, onArrivalProgress }

  useLayoutEffect(() => {
    loopControlRef.current?.()
  }, [pauseBackdrop, presentationReady])

  useLayoutEffect(() => {
    if (!integratedRef.current || !progReduced || !sceneCommandRef.current) return
    sceneCommandRef.current(diveProgressRef.current ?? reducedDive)
  }, [progReduced, reducedDive, diveProgress])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let cancelled = false

    const readiness = { total: 0, settled: 0, frames: 0, postFrames: 0, healthy: false }
    const readyT0 = performance.now()
    const settleLog = []
    const pendingStarts = new Map()
    const yieldFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()))
    const yieldPaint = () => yieldFrame().then(() => (cancelled ? undefined : yieldFrame()))
    let attachQueue = Promise.resolve()
    const enqueueAttach = (fn) => {
      const next = attachQueue.then(() => (cancelled ? undefined : yieldPaint())).then(() => (cancelled ? undefined : fn()))
      attachQueue = next.catch(() => {})
      return next
    }
    let startGatedWarmup = null
    const emit = (p) => {
      try {
        cbRef.current.onProgress && cbRef.current.onProgress(p)
      } catch { /* progress is advisory only */ }
    }
    const maybeHealthy = () => {
      if (cancelled || readiness.healthy) return
      if (readiness.settled < readiness.total) return
      if (integratedRef.current && !presentationRef.current && !reduced && readiness.postFrames < 2) {
        startGatedWarmup?.()
        return
      }
      if (readiness.frames < 3) return
      if (!reduced && readiness.postFrames < 2) return
      readiness.healthy = true
      emit(1)
      try {
        cbRef.current.onHealthy && cbRef.current.onHealthy()
      } catch { /* advisory only */ }
    }
    const noteSettle = (promise, ok) => {
      if (!cancelled) {
        const started = pendingStarts.get(promise)
        pendingStarts.delete(promise)
        settleLog.push({
          label: started ? started.label : 'asset',
          ms: performance.now() - (started ? started.start : readyT0),
          ok: ok !== false,
        })
        if (flog && started && settleLog.length <= 30) {
          try {
            flog(`settle ${started.label} ${(performance.now() - started.start).toFixed(0)}ms`)
          } catch { /* logging only */ }
        }
      }
      if (cancelled || readiness.healthy) return
      readiness.settled += 1
      const total = Math.max(readiness.total, 1)
      emit(0.15 + (0.69 * Math.min(readiness.settled, total)) / total)
      maybeHealthy()
    }
    const track = (promise, label = 'asset') => {
      readiness.total += 1
      pendingStarts.set(promise, { label, start: performance.now() })
      promise.then(
        () => noteSettle(promise, true),
        () => noteSettle(promise, false),
      )
      return promise
    }

    let renderer = null
    const initQuality = resolveQuality(qualityModeRef.current)
    const qState = {
      mode: qualityModeRef.current,
      runtime: initQuality.runtime,
      frame: 0,
      lastW: 0,
      lastH: 0,
      lastDebugAt: 0,
      lastDebugPhase: '',
      applied: true,
    }
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: initQuality.init.antialias,
        powerPreference: initQuality.init.powerPreference,
        stencil: false,
      })
    } catch (err) {
      cbRef.current.onFail && cbRef.current.onFail(err)
      return
    }
    runtimeApplyRef.current = (nextMode) => {
      if (nextMode === qState.mode && qState.applied) return
      qState.applied = true
      const q = resolveQuality(nextMode)
      qState.mode = nextMode
      qState.runtime = q.runtime
      renderer.setPixelRatio(effectivePixelRatio(q.runtime))
      const wantShadow = q.runtime.shadows
      if (renderer.shadowMap.enabled !== wantShadow) {
        renderer.shadowMap.enabled = wantShadow
        if (sceneData && sceneData.scene) {
          sceneData.scene.traverse((o) => {
            if (o.material) {
              const mats = Array.isArray(o.material) ? o.material : [o.material]
              mats.forEach((m) => { m.needsUpdate = true })
            }
          })
        }
      }
      if (sceneData && sceneData.lightsBase && sceneData.lightsBase[2]) {
        sceneData.lightsBase[2][0].castShadow = wantShadow
      }
      if (trans) {
        const isLite = nextMode === 'lite'
        if (isLite || trans.liteSized) {
          for (const resource of [trans.sceneRT, trans.skyRT, trans.quadScene.children[0].geometry, trans.quadMat]) {
            resource.dispose()
            const index = disposables.indexOf(resource)
            if (index >= 0) disposables.splice(index, 1)
          }
          trans = null
        }
      }
      onFrame(mount.clientWidth, mount.clientHeight, true)
      if (nextMode === 'normal' && !reduced) track(prepareTransition(), 'transition')
      if (reduced) rerender()
      else if (!document.hidden && !parked()) renderFrame(lastP, performance.now() / 1000)
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.0
    renderer.setPixelRatio(effectivePixelRatio(qState.runtime))
    renderer.setSize(mount.clientWidth, mount.clientHeight, false)
    renderer.domElement.style.position = 'absolute'
    renderer.domElement.style.inset = '0'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    mount.appendChild(renderer.domElement)
    emit(0.08)

    const sceneData = buildScene({ liteWater: !qState.runtime.waterHigh })
    const { scene, waterMat, waterVolMat, disposables, temp, rockDefs, kelpDefs, trackLoaded, retireTemp, lightsBase } = sceneData
    const blobMap = getBlobTexture()
    disposables.push(blobMap)
    emit(0.15)
    const sign = createScrollSign(THREE, disposables)
    sign.group.position.set(sign.base.x, sign.base.y, sign.base.z)
    sign.group.rotation.y = sign.base.yaw
    scene.add(sign.group)
    const updateSign = (tSec, diveP) => {
      const wide = qState.lastW >= 720
      const hidden = returningRef.current || !wide || diveP >= 0.94
      const fade = hidden
        ? 0
        : 1 - smooth(
            Math.min(
              Math.max((diveP - 0.78) / 0.16, 0),
              1
            )
          )

      sign.group.visible = fade > 0.02

      sign.group.position.set(
        sign.base.x,
        sign.base.y,
        sign.base.z
      )

      sign.group.rotation.set(
        0,
        sign.base.yaw,
        0
      )

      sign.mats.forEach((m) => {
        m.opacity = fade
      })
    }
    const _waterC = new THREE.Color()
    const camera = new THREE.PerspectiveCamera(
      45,
      mount.clientWidth / Math.max(mount.clientHeight, 1),
      0.1,
      300
    )

    const baseBg = new THREE.Color(0x06121f)
    const deepBg = new THREE.Color(0x052033)
    const tmpBg = new THREE.Color()
    const loadedGroups = {}

    const aquariumRoot = new THREE.Group()
    aquariumRoot.name = 'AquariumRoot'
    scene.add(aquariumRoot)
    const enableAquaLayer = (group) => {
      if (!group) return
      group.traverse((o) => {
        o.layers.enable(1)
      })
    }
    Object.values(temp).forEach((arr) => {
      arr.forEach((o) => {
        if (o.parent === scene) {
          scene.remove(o)
          aquariumRoot.add(o)
        }
      })
    })
    enableAquaLayer(aquariumRoot)
    const AQUA_SCENE_NAMES = new Set(['tank.glb', 'floor.glb', 'rocks.glb', 'kelp.glb', 'coral', 'fish-a', 'fish-b', 'fish-c', 'butterfly-koi-a', 'butterfly-koi-b', 'shrimp-a', 'shrimp-b'])
    const aquaParentFor = (name) => (AQUA_SCENE_NAMES.has(name) ? aquariumRoot : scene)
    const fishList = [] 
    const koiList = [] 
    let schoolCache = null
    const tempFallback = {
      node: null,
      cfg: { s: 1, ox: 0, oy: 0, oz: 0, rotY: 0, speed: 0.5, bob: 0.15, sway: 0.6, depth: 0.2, phase: 0 },
      base: null,
      range: null,
    }
    const GROUND_Y0 = -1.65

    const applyRevealVisuals = (k) => {
      lightsBase.forEach(([light, base]) => {
        light.intensity = base * (1 - 0.45 * k)
      })
      scene.fog.density += 0.05 * k
    }
    const revealK = (p) => smooth(Math.min(Math.max((p - 0.96) / 0.03, 0), 1))

    let lastP = 0
    let trans = null
    let preparingTransition = null
    const _rect = new THREE.Vector4(0.5, 0.5, 0.5, 0.5)
    const _pv = new THREE.Vector3()
    const _shadowWorld = new THREE.Vector3()
    const tankRectUV = () => {
      const inner = tankInnerBox()
      if (!inner) return false
      camera.updateMatrixWorld()
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (let i = 0; i < 8; i++) {
        _pv
          .set(
            i & 1 ? inner.max.x : inner.min.x,
            i & 2 ? inner.max.y : inner.min.y,
            i & 4 ? inner.max.z : inner.min.z
          )
          .applyMatrix4(camera.matrixWorldInverse)
        if (_pv.z > -0.05) return false 
        _pv.applyMatrix4(camera.projectionMatrix)
        const ux = _pv.x * 0.5 + 0.5
        const uy = _pv.y * 0.5 + 0.5
        if (ux < minX) minX = ux
        if (uy < minY) minY = uy
        if (ux > maxX) maxX = ux
        if (uy > maxY) maxY = uy
      }
      _rect.set(minX, minY, maxX, maxY)
      return true
    }
    const installSet = () => {
      const out = [aquariumRoot, tableGroupRef.current, poc.tableShadowGroup, poc.ground, titleState.group, sign.group]
      return out.filter(Boolean)
    }
    const setInstallVisible = (v) => {
      installSet().forEach((o) => {
        if (v && o === sign.group) return
        o.visible = v
      })
    }
    const ensureTransition = () => {
      if (trans) return trans
      const size = renderer.getDrawingBufferSize(new THREE.Vector2())
      const rtScale = qState.runtime.transitionScale || 1
      const samples = qState.runtime.transitionSamples || 0
      const mkRT = () => {
        const rt = new THREE.WebGLRenderTarget(Math.max(1, Math.round(size.x * rtScale)), Math.max(1, Math.round(size.y * rtScale)), { depthBuffer: true, samples })
        rt.isXRRenderTarget = true
        rt.texture.colorSpace = THREE.SRGBColorSpace
        rt.texture.internalFormat = 'RGBA8'
        rt.texture.minFilter = THREE.LinearFilter
        rt.texture.magFilter = THREE.LinearFilter
        return rt
      }
      const sceneRT = mkRT()
      const skyRT = mkRT()
      const quadCam = new THREE.Camera()
      const quadScene = new THREE.Scene()
      const quadGeo = new THREE.BufferGeometry()
      quadGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3))
      quadGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2))
      const quadMat = new THREE.ShaderMaterial({
        uniforms: {
          tScene: { value: sceneRT.texture },
          tSky: { value: skyRT.texture },
          uDistort: { value: 0 },
          uDissolve: { value: 0 },
          uBreach: { value: 0 },
          uSplash: { value: 0 },
          uBubbles: { value: 0 },
          uSubmerge: { value: 0 },
          uTime: { value: 0 },
          uAspect: { value: 1 },
          uTankRect: { value: new THREE.Vector4(0.5, 0.5, 0.5, 0.5) },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }
        `,
        fragmentShader: `
          varying vec2 vUv;
          uniform sampler2D tScene;
          uniform sampler2D tSky;
          uniform float uDistort;
          uniform float uDissolve;
          uniform float uBreach;
          uniform float uSplash;
          uniform float uBubbles;
          uniform float uSubmerge;
          uniform float uTime;
          uniform float uAspect;
          uniform vec4 uTankRect;
          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }
          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }
          float fbm(vec2 p) {
            return vnoise(p) * 0.6 + vnoise(p * 2.13 + 11.7) * 0.4;
          }
          float softRectMask(vec2 uv, vec4 r, float feather) {
            vec2 d = min(uv - r.xy, r.zw - uv);
            return smoothstep(0.0, feather, min(d.x, d.y));
          }
          vec2 bubbleLayer(vec2 auv, float scale, float speed, float seed, float rise, float thresh) {
            vec2 bp = auv * scale;
            bp.y -= rise + uTime * speed;
            vec2 id = floor(bp);
            vec2 f = fract(bp) - 0.5;
            float rnd = hash21(id + seed);
            if (rnd < thresh) return vec2(0.0);
            vec2 off = (vec2(hash21(id + seed + 3.1), hash21(id + seed + 7.7)) - 0.5) * 0.48;
            off.x += sin(uTime * 2.2 + rnd * 19.0) * 0.05;
            float r = mix(0.055, 0.22, pow(fract(rnd * 17.3), 1.4));
            vec2 q = (f - off) / r;
            float d = length(q);
            float body = 1.0 - smoothstep(0.74, 1.0, d);
            float rim = smoothstep(0.58, 0.94, d) * body;
            float glint = (1.0 - smoothstep(0.12, 0.32, length(q - vec2(-0.34, 0.34)))) * body;
            return vec2(body * 0.10 + rim * 0.38, glint * 0.78);
          }
          void main() {
            vec2 uv = vUv;
            vec2 auv = vec2(uv.x * uAspect, uv.y);
            vec2 centered = (uv - 0.5) * vec2(uAspect, 1.0);
            float rad = length(centered);
            float interior = softRectMask(uv, uTankRect, 0.035);
            float t = uTime;

            // Organic waterline meniscus sweeping upward across the lens during water breach
            float waveN = fbm(vec2(uv.x * 5.5 + t * 0.45, t * 0.25)) - 0.5;
            float waveLine = 0.022 * sin(uv.x * 7.5 + t * 2.6) + 0.011 * sin(uv.x * 16.5 - t * 3.8) + waveN * 0.028;
            float waterY = mix(-0.14, 1.16, uBreach) + waveLine * sin(uBreach * 3.14159);
            float belowLine = 1.0 - smoothstep(waterY - 0.038, waterY + 0.028, uv.y);
            float meniscusActive = smoothstep(0.01, 0.08, uBreach) * (1.0 - smoothstep(0.90, 0.99, uBreach));
            float foamVar = 0.55 + 0.45 * fbm(vec2(uv.x * 14.0 - t * 0.9, uv.y * 8.0));
            float meniscusBand = exp(-pow((uv.y - waterY) / 0.036, 2.0)) * meniscusActive;
            float meniscusDark = exp(-pow((uv.y - (waterY - 0.016)) / 0.020, 2.0)) * meniscusActive;
            float meniscusCrest = exp(-pow((uv.y - waterY) / 0.0085, 2.0)) * meniscusActive * foamVar;

            // Liquid refraction + meniscus lens bend + expanding splash shockwave
            float n1 = fbm(auv * 3.0 + vec2(t * 0.09, t * 0.06));
            float n2 = fbm(auv * 3.0 + vec2(4.7, 9.2) - vec2(t * 0.07, t * 0.05));
            float wetMask = max(interior, belowLine * (1.0 - uDissolve * 0.85));
            vec2 refr = (vec2(n1, n2) - 0.5) * (0.006 + 0.022 * uDistort) * uDistort * vec2(0.75, 1.0) * wetMask;
            refr.y += meniscusBand * 0.032;
            vec2 dir = rad > 0.0001 ? centered / rad : vec2(0.0);
            float shockR = mix(0.06, 0.94, uBreach);
            float shockRing = exp(-pow((rad - shockR) / 0.095, 2.0)) * uSplash;
            refr += dir * shockRing * 0.016;

            // Sample scene with subtle edge chromatic aberration during splash impact
            vec2 sampleUv = clamp(uv + refr, vec2(0.001), vec2(0.999));
            vec4 sceneCol;
            if (uSplash > 0.01) {
              vec2 ca = (uv - 0.5) * (0.007 * uSplash);
              sceneCol = vec4(
                texture2D(tScene, clamp(sampleUv + ca, vec2(0.001), vec2(0.999))).r,
                texture2D(tScene, sampleUv).g,
                texture2D(tScene, clamp(sampleUv - ca, vec2(0.001), vec2(0.999))).b,
                1.0
              );
            } else {
              sceneCol = texture2D(tScene, sampleUv);
            }
            vec4 skyCol = texture2D(tSky, clamp(uv + refr * (1.0 - uDissolve), vec2(0.001), vec2(0.999)));

            // Submerge smoothly into deep aquatic ocean right below the waterline & dissolve out outdoor grass
            float mn = fbm(auv * 2.5 + vec2(t * 0.025, -t * 0.02));
            float edge = mix(1.25, -0.25, uDissolve);
            float noiseMask = smoothstep(edge - 0.22, edge + 0.08, mn);
            float plungeMask = belowLine * smoothstep(0.08, 0.92, uBreach) * smoothstep(0.0, 0.65, uDissolve * 1.1 + uBreach * 0.55);
            float mask = max(noiseMask, clamp(plungeMask, 0.0, 1.0));
            float subTint = belowLine * meniscusActive * 0.55 * (1.0 - mask);
            sceneCol.rgb = mix(sceneCol.rgb, sceneCol.rgb * vec3(0.66, 0.90, 1.02) + vec3(0.018, 0.075, 0.11), subTint);

            vec4 col = mix(sceneCol, skyCol, mask);

            // Subtle underwater teal depth wash that fades smoothly to 0 before p=0.94 handoff
            if (uSubmerge > 0.005) {
              vec3 deepTint = vec3(0.07, 0.29, 0.39);
              col.rgb = mix(col.rgb, col.rgb * vec3(0.76, 0.95, 1.04) + deepTint * 0.24, uSubmerge * belowLine * 0.58);
              float rayX = uv.x * 7.5 + uv.y * 1.45;
              float rays = pow(sin(rayX + t * 0.45) * 0.5 + 0.5, 3.0) * 0.65
                         + pow(sin(rayX * 1.73 - t * 0.32 + 2.1) * 0.5 + 0.5, 4.0) * 0.35;
              float rayFade = smoothstep(0.18, 0.98, uv.y) * (1.0 - smoothstep(0.62, 1.12, rad));
              col.rgb += vec3(0.32, 0.78, 0.90) * (rays * rayFade * uSubmerge * belowLine * 0.18);
              float vig = smoothstep(0.40, 1.16, rad) * uSubmerge * belowLine;
              col.rgb *= 1.0 - vig * 0.22;
            }

            // Realistic translucent waterline meniscus (dark refraction underside + soft shimmering crest)
            col.rgb *= 1.0 - meniscusDark * 0.18;
            col.rgb += vec3(0.20, 0.66, 0.80) * (meniscusBand * 0.18);
            col.rgb += vec3(0.78, 0.96, 1.0) * (meniscusCrest * 0.26);
            col.rgb += vec3(0.40, 0.82, 0.94) * (shockRing * 0.10);

            // Procedural GoPro-style bubble rush strictly UNDERWATER (belowLine) framing the lens edges
            if (uBubbles > 0.005 && belowLine > 0.01) {
              float edgeBias = 0.24 + 0.76 * smoothstep(0.20, 0.76, rad);
              float rise = uBreach * 4.2 + uDissolve * 3.0;
              vec2 b1 = bubbleLayer(auv, 6.8, 1.35, 13.7, rise * 1.15, 0.78);
              vec2 b2 = bubbleLayer(auv + vec2(0.37, 0.19), 11.8, 1.95, 41.3, rise * 1.65, 0.76);
              float bMask = uBubbles * belowLine * edgeBias;
              float bRim = (b1.x + b2.x * 0.82) * bMask;
              float bGlint = (b1.y + b2.y * 0.82) * bMask;
              col.rgb = mix(col.rgb, col.rgb * 0.86 + vec3(0.40, 0.86, 0.96), clamp(bRim, 0.0, 0.62));
              col.rgb += vec3(0.92, 0.99, 1.0) * clamp(bGlint * 0.62, 0.0, 0.78);
            }

            gl_FragColor = col;
          }
        `,
        toneMapped: false,
        depthTest: false,
        depthWrite: false,
      })
      quadScene.add(new THREE.Mesh(quadGeo, quadMat))
      trans = { sceneRT, skyRT, quadScene, quadCam, quadMat, liteSized: qState.mode === 'lite' }
      disposables.push(sceneRT, skyRT, quadGeo, quadMat)
      return trans
    }
    const renderFrame = (p, tSec) => {
      if (preparingTransition) return
      if (qState.mode === 'lite') {
        setInstallVisible(p < 0.992)
        renderer.render(scene, camera)
        return
      }
      if (p < 0.62) {
        setInstallVisible(true)
        renderer.render(scene, camera)
        return
      }
      if (p >= 0.94) {
        setInstallVisible(false)
        renderer.render(scene, camera)
        return
      }
      const tr = ensureTransition()
      const u = tr.quadMat.uniforms
      const breachRaw = Math.min(Math.max((p - 0.72) / 0.11, 0), 1)
      const splashRaw = Math.min(Math.max((p - 0.74) / 0.15, 0), 1)
      const bubbleIn = smooth(Math.min(Math.max((p - 0.74) / 0.05, 0), 1))
      const bubbleOut = 1 - smooth(Math.min(Math.max((p - 0.88) / 0.055, 0), 1))
      const subIn = smooth(Math.min(Math.max((p - 0.76) / 0.08, 0), 1))
      u.uDistort.value = smooth(Math.min(Math.max((p - 0.62) / 0.20, 0), 1))
      u.uDissolve.value = smooth(Math.min(Math.max((p - 0.75) / 0.18, 0), 1))
      u.uBreach.value = smooth(breachRaw)
      u.uSplash.value = Math.sin(splashRaw * Math.PI)
      u.uBubbles.value = bubbleIn * bubbleOut
      u.uSubmerge.value = subIn * bubbleOut
      u.uTime.value = tSec % 3600
      u.uAspect.value = camera.aspect || 1
      if (tankRectUV()) u.uTankRect.value.copy(_rect)
      else if (p > 0.70) u.uTankRect.value.set(-0.2, -0.2, 1.2, 1.2)
      else u.uTankRect.value.set(0.5, 0.5, 0.5, 0.5)
      setInstallVisible(true)
      renderer.setRenderTarget(tr.sceneRT)
      renderer.render(scene, camera)
      setInstallVisible(false)
      renderer.setRenderTarget(tr.skyRT)
      const matrixAutoUpdate = scene.matrixWorldAutoUpdate
      const shadowAutoUpdate = renderer.shadowMap.autoUpdate
      scene.matrixWorldAutoUpdate = false
      renderer.shadowMap.autoUpdate = false
      try {
        renderer.render(scene, camera)
      } finally {
        scene.matrixWorldAutoUpdate = matrixAutoUpdate
        renderer.shadowMap.autoUpdate = shadowAutoUpdate
      }
      setInstallVisible(true)
      renderer.setRenderTarget(null)
      renderer.render(tr.quadScene, tr.quadCam)
    }

    const prepareTransition = () => {
      if (cancelled || reduced || qState.mode === 'lite') return Promise.resolve()
      const tr = ensureTransition()
      if (tr.preparation) return tr.preparation
      tr.preparation = (async () => {
        preparingTransition = tr
        const target = renderer.getRenderTarget()
        try {
          setInstallVisible(true)
          renderer.initRenderTarget(tr.skyRT)
          renderer.setRenderTarget(tr.sceneRT)
          const sceneReady = renderer.compileAsync(scene, camera)
          renderer.setRenderTarget(target)
          setInstallVisible(lastP < 0.94)
          await Promise.all([sceneReady, renderer.compileAsync(tr.quadScene, tr.quadCam)])
          if (cancelled || trans !== tr || qState.mode === 'lite') return
          preparingTransition = null
          emit(0.86)
          await yieldPaint()
          if (cancelled || trans !== tr || qState.mode === 'lite') return
          renderFrame(0.62, performance.now() / 1000)
          emit(0.90)
          await yieldPaint()
          if (cancelled || trans !== tr || qState.mode === 'lite') return
          renderFrame(0.94, performance.now() / 1000)
          emit(0.93)
          await yieldPaint()
          if (cancelled || trans !== tr || qState.mode === 'lite') return
          renderFrame(lastP, performance.now() / 1000)
        } finally {
          if (preparingTransition === tr) preparingTransition = null
          if (!cancelled) renderer.setRenderTarget(target)
        }
      })()
      return tr.preparation
    }

    const applyProgress = (p) => {
      const { pos, tgt } = sampleKeys(p)
      const aspectNow = camera.aspect || 1
      const swoopScale = aspectNow < 0.85 ? 0.52 : 1
      let px = pos[0] * swoopScale, py = pos[1], pz = pos[2]
      const tx = tgt[0] * swoopScale, ty = tgt[1], tz = tgt[2]
      if (aspectNow < 0.7) {
        const k = 1 + 0.35 * (1 - smooth(Math.min(Math.max((p - 0.52) / 0.22, 0), 1)))
        px = tx + (px - tx) * k
        py = ty + (py - ty) * k
        pz = tz + (pz - tz) * k
      }
      // Subtle banking roll during the lateral swoop (0 at p=0 and p>=0.68)
      const swoopArc = Math.sin(Math.min(Math.max((p - 0.04) / 0.62, 0), 1) * Math.PI)
      const bank = -0.042 * swoopArc * swoopScale
      camera.up.set(Math.sin(bank), Math.cos(bank), 0)
      camera.position.set(px, py, pz)
      camera.lookAt(tx, ty, tz)

      // Dynamic FOV push on plunge drop, then subtle underwater drag back to baseFov
      const baseFov = aspectNow < 1 ? 62 : 45
      const plungePush = Math.sin(Math.min(Math.max((p - 0.44) / 0.36, 0), 1) * Math.PI) * 7.2
      const waterDrag = Math.sin(Math.min(Math.max((p - 0.78) / 0.16, 0), 1) * Math.PI) * -1.8
      const nextFov = baseFov + plungePush + waterDrag
      if (Math.abs(camera.fov - nextFov) > 0.01) {
        camera.fov = nextFov
        camera.updateProjectionMatrix()
      }

      waterU.impact.value = Math.min(Math.max((p - 0.69) / 0.16, 0), 1)
      const surfStops = [
        [0.0, 0.15],
        [0.68, 0.34],
        [0.76, 0.44],
        [0.82, 0.54],
        [0.86, 0.58],
      ]
      let surf = 0.15
      for (let i = 0; i < surfStops.length - 1; i++) {
        const p0 = surfStops[i][0]
        const v0 = surfStops[i][1]
        const p1 = surfStops[i + 1][0]
        const v1 = surfStops[i + 1][1]
        if (p >= p0 && p <= p1) {
          surf = lerp(v0, v1, smooth((p - p0) / (p1 - p0)))
          break
        }
        if (p > p1) surf = v1
      }
      const kSub = smooth(Math.min(Math.max((p - 0.84) / 0.16, 0), 1))
      const kEnter = smooth(Math.min(Math.max((p - 0.74) / 0.24, 0), 1))
      waterMat.opacity = lerp(surf, 0.65, kSub)
      scene.fog.density = lerp(0.02, 0.075, kEnter)
      tmpBg.copy(baseBg).lerp(deepBg, kEnter)
      scene.background = tmpBg
      scene.fog.color.copy(tmpBg)
    }

    const compactTrees = (w) => w < 720 || (w < 1100 && mount.clientHeight < 500 && navigator.maxTouchPoints > 0)
    let layoutTrees = null
    const applyCompact = (w) => {
      const compact = w < 720
      if (temp.kelp[2]) temp.kelp[2].visible = !compact
      const kelp = loadedGroups.kelp
      if (kelp) kelp.children.forEach((c, i) => {
        c.visible = compact ? i < 2 : true
      })
      const coral = loadedGroups.coral
      if (coral) coral.children.forEach((c, i) => {
        c.visible = compact ? i < 2 : true
      })
      const mobileTrees = compactTrees(w)
      const treeCount = mobileTrees ? 2 : w < 1100 ? (qState.mode === 'lite' ? 3 : 6) : qState.mode === 'lite' ? 4 : 10
      const greenCount = mobileTrees ? (qState.mode === 'lite' ? 0 : 3) : w < 1100 ? (qState.mode === 'lite' ? 1 : 4) : qState.mode === 'lite' ? 2 : 8
      let treeIndex = 0
      let greenIndex = 0
      Object.entries(loadedGroups).forEach(([name, group]) => {
        if (name.startsWith('tree-green-')) group.visible = greenIndex++ < greenCount
        else if (name.startsWith('tree-')) group.visible = treeIndex++ < treeCount
      })
      layoutTrees?.(mobileTrees)
    }

    const loader = new GLTFLoader()

    const FISH_DEBUG = import.meta.env.DEV
    const flog = (...a) => {
      if (FISH_DEBUG) console.log('[fish-poc]', ...a)
    }
    const dlog = (tag, ...a) => {
      if (FISH_DEBUG) console.log(tag, ...a)
    }
    const fmtV = (v) => `(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`

    const loadRequired = (name, url, place, opts = {}) => {
      const log = opts.log ? (...a) => dlog('[floor-poc]', ...a) : () => {}
      log('load start', new URL(url, window.location.href).href)
      return track(
        loader
          .loadAsync(url)
          .then((gltf) => enqueueAttach(() => {
          if (cancelled) return
          const res = place(gltf.scene)
          if (!res.ok) {
            console.warn(`[dive-poc] ${name} rejected (${res.reason}) — keeping TEMP primitive`)
            log('TEMP_FLOOR_VISIBLE', res.reason || 'validation rejected')
            return
          }
          log('retire temp.floor len', temp[res.slot] ? temp[res.slot].length : 'n/a')
          const retired = res.slot && temp[res.slot] ? temp[res.slot].slice() : []
          retireTemp(res.slot)
          aquaParentFor(name).add(res.group)
          trackLoaded(res.group, qState.runtime.texCap)
          if (aquaParentFor(name) === aquariumRoot) enableAquaLayer(res.group)
          if (res.ref) loadedGroups[res.ref] = res.group
          if (name === 'tank.glb') loadedGroups.tank = res.group
          if (lastP >= 0.94) res.group.visible = false
          log('temp.floor len after', temp[res.slot] ? temp[res.slot].length : 'n/a')
          if (retired.some((o) => o.parent)) {
            log('BOTH_FLOOR_VISIBLE', 'retired mesh still in scene')
          } else {
            log('FLOOR_GLTF_ACTIVE')
          }
          if (reduced) rerender()
        }))
        .catch(() => {
          console.warn(`[dive-poc] ${name} missing/unreadable — keeping TEMP primitive`)
          log('TEMP_FLOOR_VISIBLE', 'loader rejected')
        }),
        name
      )
    }

    const loadOptional = (name, url, place, opts = {}) => {
      const log = opts.log ? flog : () => {}
      log('load start', new URL(url, window.location.href).href)
      return track(
        loader
          .loadAsync(url)
          .then((gltf) => enqueueAttach(() => {
          if (cancelled) return
          const res = place(gltf.scene)
          if (!res.ok) {
            log('FISH_TEMP_FALLBACK', res.reason || 'validation rejected')
            return
          }
          if (res.slot) retireTemp(res.slot)
          aquaParentFor(name).add(res.group)
          trackLoaded(res.group, qState.runtime.texCap)
          if (aquaParentFor(name) === aquariumRoot) enableAquaLayer(res.group)
          loadedGroups[name] = res.group
          if (lastP >= 0.94) res.group.visible = false
          log('FISH_GLTF_ACTIVE')
          applyCompact(mount.clientWidth)
          if (reduced) rerender()
        }))
        .catch((err) => {
          log('loader error', err?.message || err)
          log('FISH_TEMP_FALLBACK', 'loader rejected')
        }),
        name
      )
    }

    let unsubscribeWorld = null
    let environment = worldTime.getSnapshot().environment
    const worldLights = {
      ambient: lightsBase.find(([light]) => light.isAmbientLight)[0],
      hemi: lightsBase.find(([light]) => light.isHemisphereLight)[0],
      key: lightsBase[2][0], fill: lightsBase[3][0],
    }
    const worldLighting = {
      minutes: null, aspect: null, anchors: null, sampler: null,
      sun: new THREE.Vector3(), moon: new THREE.Vector3(), target: new THREE.Vector3(),
      direction: new THREE.Vector3(), point: new THREE.Vector3(),
      color: new THREE.Color(), warm: new THREE.Color(),
    }
    let shadowAnchors = null
    disposables.push(worldLights.key)
    const tableGroupRef = { current: null }
    const poc = {
      ground: null,
    }
    const titleState = { group: null, mat: null, baseY: 0, baseS: 1, baseZ: 0 }
    const TITLE_LIGHT = new THREE.Color(0xfff8e8)
    const TITLE_DARK = new THREE.Color(0xf2f7ff)
    const _titleC = new THREE.Color()
    const FISH_CFG = [
      { s: 1.0, ox: 0.18, oy: 0.18, oz: 0.05, rotY: 0, speed: 0.5, bob: 0.1, sway: 0.12, depth: 0.1, phase: 0.0 },
      { s: 0.6, ox: -0.22, oy: 0.3, oz: -0.2, rotY: Math.PI - 0.25, speed: 0.42, bob: 0.07, sway: 0.1, depth: 0.08, phase: 2.1 },
      { s: 0.49, ox: -0.05, oy: -0.18, oz: 0.18, rotY: 0.55, speed: 0.38, bob: 0.06, sway: 0.08, depth: 0.12, phase: 4.0 },
    ]
    const KOI_CFG = [
      { s: 1.0, ox: -0.2, oy: 0.15, oz: 0.18, rotY: -0.15, speed: 0.25, bob: 0.06, sway: 0.08, depth: 0.06, phase: 0.8 },
      { s: 0.9, ox: 0.27, oy: 0.06, oz: -0.2, rotY: Math.PI + 0.18, speed: 0.21, bob: 0.05, sway: 0.07, depth: 0.05, phase: 3.0 },
    ]
    const SHRIMP_CFG = [
      { cx: -1.7, cz: 1.0, r: 0.45, floorY: 0.375, speed: 0.12, phase: 0.3 },
      { cx: 1.8, cz: 0.9, r: 0.45, floorY: 0.375, speed: 0.09, phase: 1.7 },
    ]
    const shrimpList = []
    const kelpSway = []
    const treeSway = []
    const charRigs = []
    let characterReturning = false
    let charactersPresented = false
    const characterBounds = new THREE.Box3()
    const characterFrustum = new THREE.Frustum()
    const characterProjection = new THREE.Matrix4()
    const characterCamera = new THREE.Vector3()
    const characterPosition = new THREE.Vector3()
    const layoutCharacters = (w, h) => {
      const portrait = w < 720 && w < h
      charRigs.forEach((c) => {
        const lane = Math.min(1, w / Math.max(h, 1) / 1.25) * (portrait ? c.kind === 'chicken' ? 1.4 : 0.4 : 1)
        const offsetX = portrait ? c.kind === 'chicken' ? 0.65 : 3.5 : 0
        const offsetZ = portrait ? c.kind === 'golem' ? -4 : 3 : 0
        if (c.lane === lane && c.offsetX === offsetX && c.offsetZ === offsetZ) return
        const ratio = lane / c.lane
        const fitPoint = (point) => {
          point[0] = (point[0] - c.offsetX) * ratio + offsetX
          point[2] += offsetZ - c.offsetZ
          point[1] = c.heightAt(point[0], point[2]) + c.groundOffset
        }
        c.seq.forEach((step) => {
          if (!step.move) return
          step.distance ??= Math.hypot(step.to[0] - step.from[0], step.to[2] - step.from[2])
          fitPoint(step.from)
          fitPoint(step.to)
          step.speedScale = Math.hypot(step.to[0] - step.from[0], step.to[2] - step.from[2]) / step.distance
          step.yaw = Math.atan2(step.to[0] - step.from[0], step.to[2] - step.from[2]) + Math.PI
        })
        fitPoint(c.home.pos)
        c.home.yaw = c.seq.find((step) => step.move).yaw
        const position = c.root.position.toArray()
        fitPoint(position)
        c.root.position.fromArray(position)
        if (c.t === 0) c.root.rotation.y = c.home.yaw
        c.lane = lane
        c.offsetX = offsetX
        c.offsetZ = offsetZ
      })
    }
    const _pocD = new THREE.Color()
    const POC_DEEP = new THREE.Color(0x052033)
    const nightLiftMaterials = []
    const nightLiftSeen = new WeakSet()
    const trackNightLift = (material, factor) => {
      if (!material.color || nightLiftSeen.has(material)) return
      nightLiftSeen.add(material)
      nightLiftMaterials.push([material, material.color.clone(), factor])
    }

    let tankBoundsRoot, tankBounds, innerBoundsSource, innerBounds
    const tankOuterBox = () => {
      const root = loadedGroups.tank || temp.tank
      if (root === tankBoundsRoot && tankBounds) return tankBounds
      const box = new THREE.Box3()
      let found = false
      const consider = (o) => {
        if (!o) return
        o.updateMatrixWorld(true)
        box.expandByObject(o)
        found = true
      }
      if (loadedGroups.tank) consider(loadedGroups.tank)
      else (temp.tank || []).forEach(consider)
      tankBoundsRoot = root
      tankBounds = found ? box : null
      return tankBounds
    }
    const tankInnerBox = () => {
      const b = tankOuterBox()
      if (!b) return null
      if (b === innerBoundsSource) return innerBounds
      const inset = new THREE.Vector3(0.15, 0.19, 0.14)
      const inner = b.clone()
      inner.min.x += inset.x
      inner.max.x -= inset.x
      inner.min.z += inset.z
      inner.max.z -= inset.z
      inner.min.y += inset.y
      inner.max.y -= inset.y
      innerBoundsSource = b
      innerBounds = inner
      return innerBounds
    }
    {
      const tb = tankOuterBox()
      const right = tb ? tb.max.x : 4.15
      const footY = (poc.ground ? poc.ground.position.y : GROUND_Y0) + 0.02
      sign.base = { x: right + 2.5, y: footY, z: 1.0, yaw: -0.47 }
      sign.group.position.set(sign.base.x, sign.base.y, sign.base.z)
      sign.group.rotation.y = sign.base.yaw
    }
    const placeFishes = () => {
      if (!fishList.length) return
      const inner = tankInnerBox()
      const cx = inner ? (inner.min.x + inner.max.x) / 2 : 0
      const cy = inner ? (inner.min.y + inner.max.y) / 2 : 2.6
      const cz = inner ? (inner.min.z + inner.max.z) / 2 : 0
      const W = inner ? inner.max.x - inner.min.x : 7.5
      const H = inner ? inner.max.y - inner.min.y : 4.4
      const D = inner ? inner.max.z - inner.min.z : 3.7
      fishList.forEach((rec) => {
        let nx = cx + rec.cfg.ox * W
        let ny = cy + rec.cfg.oy * H
        let nz = cz + rec.cfg.oz * D
        if (inner) {
          nx = Math.min(inner.max.x, Math.max(inner.min.x, nx))
          ny = Math.min(inner.max.y, Math.max(inner.min.y, ny))
          nz = Math.min(inner.max.z, Math.max(inner.min.z, nz))
        }
        rec.node.position.set(nx, ny, nz)
        rec.node.rotation.set(0, rec.rotY, 0)
        rec.node.updateMatrixWorld(true)
        rec.base = null
        rec.range = null
      })
    }
    const placeKois = () => {
      if (!koiList.length) return
      const inner = tankInnerBox()
      const cx = inner ? (inner.min.x + inner.max.x) / 2 : 0
      const cy = inner ? (inner.min.y + inner.max.y) / 2 : 2.6
      const cz = inner ? (inner.min.z + inner.max.z) / 2 : 0
      const W = inner ? inner.max.x - inner.min.x : 7.5
      const H = inner ? inner.max.y - inner.min.y : 4.4
      const D = inner ? inner.max.z - inner.min.z : 3.7
      koiList.forEach((rec) => {
        let nx = cx + rec.cfg.ox * W
        let ny = cy + rec.cfg.oy * H
        let nz = cz + rec.cfg.oz * D
        if (inner) {
          nx = Math.min(inner.max.x, Math.max(inner.min.x, nx))
          ny = Math.min(inner.max.y, Math.max(inner.min.y, ny))
          nz = Math.min(inner.max.z, Math.max(inner.min.z, nz))
        }
        rec.node.position.set(nx, ny, nz)
        rec.node.rotation.set(0, rec.rotY, 0)
        rec.node.updateMatrixWorld(true)
        rec.base = null
        rec.range = null
      })
    }
    const placeShrimps = () => {
      if (!shrimpList.length) return
      const inner = tankInnerBox()
      const m = 0.45
      const bx0 = inner ? inner.min.x + m : -3.5
      const bx1 = inner ? inner.max.x - m : 3.5
      const bz0 = inner ? inner.min.z + m : -1.5
      const bz1 = inner ? inner.max.z - m : 1.5
      shrimpList.forEach((rec) => {
        const cx = Math.min(bx1, Math.max(bx0, rec.cfg.cx))
        const cz = Math.min(bz1, Math.max(bz0, rec.cfg.cz))
        const r = Math.min(rec.cfg.r, (bx1 - bx0) / 2, (bz1 - bz0) / 2)
        rec.region = { x0: cx - r, x1: cx + r, z0: cz - r, z1: cz + r }
        rec.node.position.set(cx, rec.cfg.floorY, cz)
        rec.heading = Math.atan2(-(0 - cz), 0 - cx)
        rec.node.rotation.set(0, rec.heading, 0)
        rec.node.updateMatrixWorld(true)
        rec.walk = { mode: 0, t: -rec.cfg.phase, heading: rec.heading, dir: 1, cycle: 0 }
      })
    }
    const seatTable = () => {
      const tg = tableGroupRef.current
      const tb = tankOuterBox()
      if (!tg || !tb) return
      const tc = new THREE.Vector3()
      tb.getCenter(tc)
      tg.updateMatrixWorld(true)
      const b = new THREE.Box3().setFromObject(tg)
      const bc = new THREE.Vector3()
      b.getCenter(bc)
      tg.position.x += tc.x - bc.x
      tg.position.z += tc.z - bc.z
      tg.updateMatrixWorld(true)
      const b2 = new THREE.Box3().setFromObject(tg)
      tg.position.y += tb.min.y + 0.005 - b2.max.y
      if (poc.ground) {
        tg.updateMatrixWorld(true)
        const nb = new THREE.Box3().setFromObject(tg)
        if (Number.isFinite(nb.min.y)) poc.ground.position.y = nb.min.y - 0.01
        sign.base.y = poc.ground.position.y + 0.02
      }
      tg.updateMatrixWorld(true)
      const fb = new THREE.Box3().setFromObject(tg)
      const fw = fb.max.x - fb.min.x
      const fd = fb.max.z - fb.min.z
      const fc = new THREE.Vector3()
      fb.getCenter(fc)
      const sun = lightsBase[2][0]
      _shadowWorld.set(sun.position.x - fc.x, 0, sun.position.z - fc.z)
      let sdx = 0
      let sdz = 0
      const sdl = Math.hypot(_shadowWorld.x, _shadowWorld.z)
      if (sdl > 1e-4) {
        sdx = -_shadowWorld.x / sdl
        sdz = -_shadowWorld.z / sdl
      }
      const tableH = Math.max(fb.max.y - fb.min.y, 0.001)
      const soff = tableH * 0.08
      const scx = fc.x + sdx * soff
      const scz = fc.z + sdz * soff
      const terrainY = poc.ground ? poc.ground.position.y : fb.min.y - 0.01
      if (!poc.tableShadowGroup) {
        const g = new THREE.Group()
        g.name = 'TableShadow'
        const map = getTableShadowTexture()
        const mat = new THREE.MeshBasicMaterial({
          color: 0x000000,
          transparent: true,
          vertexColors: true,
          map,
          depthWrite: false,
          toneMapped: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
        const fp = new THREE.Mesh(contactShadowGeometry(5), mat)
        fp.name = 'StandContactShadow'
        fp.renderOrder = 2
        g.add(fp)
        const signShadow = new THREE.Mesh(contactShadowGeometry(2), mat.clone())
        signShadow.name = 'SignContactShadow'
        signShadow.renderOrder = 2
        sign.group.add(signShadow)
        sign.mats.push(signShadow.material)
        poc.signShadow = signShadow
        disposables.push(map, fp.geometry, mat, signShadow.geometry, signShadow.material)
        poc.tableShadowGroup = g
        poc.tableShadowFoot = fp
        scene.add(g)
        if (lastP >= 0.94) g.visible = false
      }
      const feet = Array.from({ length: 4 }, () => new THREE.Box3())
      const vertex = new THREE.Vector3()
      tg.traverse((n) => {
        if (!n.isMesh || n === poc.tankBlob) return
        const positions = n.geometry.attributes.position
        for (let i = 0; i < positions.count; i++) {
          vertex.fromBufferAttribute(positions, i).applyMatrix4(n.matrixWorld)
          if (vertex.y > fb.min.y + 0.035) continue
          feet[(vertex.x >= fc.x ? 1 : 0) + (vertex.z >= fc.z ? 2 : 0)].expandByPoint(vertex)
        }
      })
      const heightAt = (x, z) => terrainY + (poc.terrainHeightAt ? poc.terrainHeightAt(x, z) : 0)
      const patches = [{ x: scx, z: scz, width: fw * 1.06, depth: fd * 0.96, opacity: 0.20 }]
      feet.forEach((foot) => {
        const center = foot.getCenter(new THREE.Vector3())
        patches.push({
          x: center.x, z: center.z,
          width: (foot.max.x - foot.min.x) * 2 + 0.2,
          depth: (foot.max.z - foot.min.z) * 2.4 + 0.2,
          opacity: 0.82,
        })
      })
      placeContactShadow(poc.tableShadowFoot, patches, heightAt)
      const signMatrix = new THREE.Matrix4().makeRotationY(sign.base.yaw)
      signMatrix.setPosition(sign.base.x, sign.base.y, sign.base.z)
      const post = sign.group.children[1]
      const postCenter = post.position.clone().applyMatrix4(signMatrix)
      const postSize = new THREE.Box3().setFromBufferAttribute(post.geometry.attributes.position).getSize(new THREE.Vector3())
      const signPatches = [
        { x: postCenter.x + sdx * 0.4, z: postCenter.z + sdz * 0.4, width: 1.35, depth: 0.45, angle: Math.atan2(sdz, sdx), opacity: 0.17 },
        { x: postCenter.x, z: postCenter.z, width: postSize.x + 0.55, depth: postSize.z + 0.55, opacity: 0.82 },
      ]
      placeContactShadow(poc.signShadow, signPatches, heightAt, signMatrix.invert())
      shadowAnchors = {
        x: fc.x, z: fc.z, width: fw * 1.06, depth: fd * 0.96, height: tableH,
        feet: patches.slice(1), stand: [patches[0]], sign: [signPatches[0]],
        postX: postCenter.x, postZ: postCenter.z, boardHeight: sign.group.children[0].position.y,
        inverse: signMatrix, heightAt,
      }
      if (!poc.tankBlob) {
        poc.tankBlob = contactDisc(0.5, 0.22, blobMap)
        tg.add(poc.tankBlob)
      }
      poc.tankBlob.position.set(
        tc.x - tg.position.x,
        tb.min.y - tg.position.y + 0.003,
        tc.z - tg.position.z
      )
      poc.tankBlob.scale.set((tb.max.x - tb.min.x) * 0.98, (tb.max.z - tb.min.z) * 0.98, 1)
    }

    const seatWater = () => {
      const w = temp.water[0]
      const vol = temp.water[1]
      if (!w) return
      const inner = tankInnerBox()
      const W = inner ? inner.max.x - inner.min.x : 8
      const D = inner ? inner.max.z - inner.min.z : 4
      const minY = inner ? inner.min.y : 0
      const topY = inner ? minY + (inner.max.y - inner.min.y) * 0.88 : 4
      const cx = inner ? (inner.min.x + inner.max.x) / 2 : 0
      const cz = inner ? (inner.min.z + inner.max.z) / 2 : 0
      w.scale.set(Math.max(W - 0.08, 0.001) / 8, Math.max(D - 0.08, 0.001) / 4, 1)
      w.position.set(cx, topY, cz)
      w.updateMatrixWorld(true)
      if (vol) {
        const vTop = topY - 0.02
        const H = Math.max(vTop - minY, 0.001)
        vol.scale.set(Math.max(W - 0.16, 0.001), H, Math.max(D - 0.16, 0.001))
        vol.position.set(cx, minY + H / 2, cz)
        vol.updateMatrixWorld(true)
      }
      if (inner) {
        waterU.rect.value.set(inner.min.x, inner.min.z, inner.max.x, inner.max.z)
        waterU.topY.value = topY
        waterU.botY.value = 0
      }
    }
    seatWater()

    const updateWorldLighting = () => {
      const state = worldLighting
      if (state.minutes === environment.minutes && state.aspect === camera.aspect &&
        state.anchors === shadowAnchors && state.sampler === poc.terrainHeightAt) return
      const sky = poc.proceduralSky, u = sky.material.uniforms, key = worldLights.key
      key.target.getWorldPosition(state.target)
      state.sun.copy(u.uSun.value).multiplyScalar(sky.geometry.parameters.radius)
      sky.mesh.localToWorld(state.sun).sub(state.target).normalize()
      state.moon.copy(u.uMoon.value).multiplyScalar(sky.geometry.parameters.radius)
      sky.mesh.localToWorld(state.moon).sub(state.target).normalize()
      const sunWeight = 0.5 * u.uSunVisible.value, moonWeight = 0.15 * u.uMoonVisible.value
      const total = sunWeight + moonWeight, sunShare = sunWeight / total
      const sunHeight = Math.min(1, Math.max(0, environment.sunDirection[1] * Math.hypot(1, 0.35)))
      const moonHeight = Math.min(1, Math.max(0, environment.moonDirection[1] * Math.hypot(1, 0.35)))
      const elevation = ((12 + 53 * sunHeight) * sunWeight + (12 + 23 * moonHeight) * moonWeight) / total * Math.PI / 180
      state.direction.copy(state.sun).multiplyScalar(sunWeight).addScaledVector(state.moon, moonWeight)
      state.direction.y = 0
      state.direction.normalize().multiplyScalar(Math.cos(elevation))
      state.direction.y = Math.sin(elevation)
      key.position.copy(state.target).addScaledVector(state.direction, 30)
      key.shadow.intensity = environment.shadowFactor
      state.color.fromArray(environment.keyColor).lerp(state.warm.fromArray(environment.skyGlow),
        0.65 * (1 - sunHeight) ** 2 * sunShare)
      waterU.lightDir.value.copy(state.direction)
      state.causticBase = (0.36 + 0.84 * (1 - environment.darkness)) * (0.68 + 0.32 * Math.sin(elevation))
      waterU.causticColor.value
        .copy(CAUSTIC_DAY)
        .lerp(state.color, 0.58)
        .lerp(CAUSTIC_MOON, environment.darkness * 0.62)
      if (shadowAnchors) {
        const a = shadowAnchors
        key.getWorldPosition(state.direction).sub(state.target)
        const horizontal = Math.hypot(state.direction.x, state.direction.z)
        const dx = -state.direction.x / horizontal, dz = -state.direction.z / horizontal
        const standLength = Math.min(Math.max(a.height * 0.6 / Math.tan(elevation), 0.25), 0.6 + 1.8 * sunShare)
        const signLength = Math.min(Math.max(a.boardHeight * 0.4 / Math.tan(elevation), 0.2), 0.45 + 0.85 * sunShare)
        const stand = a.stand[0], signPatch = a.sign[0]
        stand.x = a.x + dx * standLength * 0.5
        stand.z = a.z + dz * standLength * 0.5
        stand.width = a.width + Math.abs(dx) * standLength
        stand.depth = a.depth + Math.abs(dz) * standLength
        stand.opacity = 0.2 - 0.14 * environment.darkness
        signPatch.x = a.postX + dx * signLength * 0.5
        signPatch.z = a.postZ + dz * signLength * 0.5
        signPatch.width = 0.55 + signLength
        signPatch.angle = Math.atan2(dz, dx)
        signPatch.opacity = 0.17 - 0.12 * environment.darkness
        placeContactShadow(poc.tableShadowFoot, a.stand, a.heightAt, null, state.point)
        placeContactShadow(poc.signShadow, a.sign, a.heightAt, a.inverse, state.point)
      }
      state.minutes = environment.minutes
      state.aspect = camera.aspect
      state.anchors = shadowAnchors
      state.sampler = poc.terrainHeightAt
    }

    let lastNightLiftK = -1
    let lastNightLiftCount = -1
    const updateOutdoor = (dt, p, tSec, snap) => {
      if (!poc.proceduralSky) return
      if (!snap && Number.isFinite(tSec)) shadeU.uTime.value = tSec % 3600
      const k = environment.darkness
      if (k !== lastNightLiftK || nightLiftMaterials.length !== lastNightLiftCount) {
        lastNightLiftK = k
        lastNightLiftCount = nightLiftMaterials.length
        for (let i = 0; i < nightLiftMaterials.length; i++) {
          const [material, baseColor, factor] = nightLiftMaterials[i]
          material.color.copy(baseColor).multiplyScalar(1 + (factor - 1) * k)
        }
      }
      const kEnter = smooth(Math.min(Math.max((p - 0.75) / 0.25, 0), 1))
      const kReveal = revealK(p)
      const veil = 1 - 0.12 * kEnter
      poc.proceduralSky.update(environment, veil, camera.aspect,
        !snap && !reduced && qState.mode === 'normal' ? dt : 0, worldTime.getSnapshot().mode)
      horizonU.k.value = k
      horizonU.day.value.fromArray(environment.skyHorizon)
      horizonU.night.value.fromArray(environment.skyHorizon)
      const dim = (1 - 0.45 * kReveal) * (1 - 0.25 * kEnter)
      updateWorldLighting()
      waterU.causticStrength.value = (worldLighting.causticBase ?? 1) * dim
      worldLights.ambient.color.fromArray(environment.ambientColor)
      worldLights.ambient.intensity = environment.ambientIntensity * dim
      worldLights.hemi.color.fromArray(environment.hemiSky)
      worldLights.hemi.groundColor.fromArray(environment.hemiGround)
      worldLights.hemi.intensity = environment.hemiIntensity * dim
      worldLights.key.color.copy(worldLighting.color)
      worldLights.key.intensity = environment.keyIntensity * dim
      worldLights.fill.color.fromArray(environment.fillColor)
      worldLights.fill.intensity = environment.fillIntensity * dim
      renderer.toneMappingExposure = environment.exposure
      _pocD.fromArray(environment.fog).lerp(POC_DEEP, kEnter)
      scene.fog.color.copy(_pocD)
      if (titleState.group && titleState.mat) {
        const tRise = smooth(Math.min(Math.max((p - 0.10) / 0.26, 0), 1))
        const tLeave = smooth(Math.min(Math.max((p - 0.26) / 0.26, 0), 1))
        titleState.group.position.y = titleState.baseY + 0.45 * tRise + 2.85 * tLeave
        titleState.group.position.z = titleState.baseZ - 2.1 * tLeave
        titleState.group.scale.setScalar(titleState.baseS * (1 - 0.26 * tLeave))
        titleState.group.rotation.x = -0.06 * tRise - 0.16 * tLeave
        _titleC.copy(TITLE_LIGHT).lerp(TITLE_DARK, k)
        titleState.mat.color.copy(_titleC)
        titleState.mat.emissive.copy(_titleC)
        titleState.mat.emissiveIntensity = 0.13 + 0.35 * k
      }
      if (waterVolMat) {
        _waterC.fromArray(environment.waterVolume)
        waterVolMat.color.copy(_waterC)
      }
      const diveScatter =
        smooth(Math.min(Math.max((p - 0.66) / 0.14, 0), 1)) *
        (1 - smooth(Math.min(Math.max((p - 0.84) / 0.10, 0), 1)))
      const swimOne = (rec, tSec, snap) => {
        const fg = rec.node
        if (!fg) return
        if (!rec.base) {
          rec.base = { x: fg.position.x, y: fg.position.y, z: fg.position.z }
          const inner = tankInnerBox()
          rec.range = inner ? { min: inner.min.clone(), max: inner.max.clone() } : null
        }
        const c = rec.cfg
        const r = rec.range
        if (snap) {
          fg.position.set(rec.base.x, rec.base.y, rec.base.z)
          fg.rotation.set(0, rec.rotY != null ? rec.rotY : fg.rotation.y, 0)
        } else {
          const w1 = tSec * c.speed + c.phase
          const dirX = rec.base.x >= 0 ? 1 : -1
          const nx = rec.base.x + Math.sin(w1) * c.sway + dirX * diveScatter * 0.72
          const ny = rec.base.y + (0.75 * Math.sin(tSec * (c.speed + 0.4) + c.phase * 1.7) + 0.25 * Math.sin(tSec * (c.speed * 2.13 + 0.85) + c.phase * 2.9)) * c.bob - diveScatter * 0.22
          const nz = rec.base.z + Math.sin(tSec * (c.speed * 0.7) + c.phase * 0.6) * c.depth - diveScatter * 0.25
          fg.position.x = r ? clampQ(nx, r.min.x, r.max.x) : nx
          fg.position.y = r ? clampQ(ny, r.min.y, r.max.y) : ny
          fg.position.z = r ? clampQ(nz, r.min.z, r.max.z) : nz
          const baseY = rec.rotY != null ? rec.rotY : fg.rotation.y
          fg.rotation.y = baseY + 0.12 * Math.sin(tSec * 0.11 + c.phase * 2.3) + 0.05 * Math.sin(w1 * 2 + c.phase) - dirX * diveScatter * 0.26
          fg.rotation.z = Math.sin(tSec * 0.7 + c.phase) * 0.03 + dirX * diveScatter * 0.09
          fg.rotation.x = Math.sin(tSec * 0.6 + c.phase) * 0.025 + diveScatter * 0.08
        }
      }
      const walkShrimp = (rec, dt, tSec, snap) => {
        const fg = rec.node
        if (!fg || !rec.walk || !rec.region) return
        if (snap) {
          fg.position.set((rec.region.x0 + rec.region.x1) / 2, rec.cfg.floorY, (rec.region.z0 + rec.region.z1) / 2)
          fg.rotation.set(0, rec.heading, 0)
          return
        }
        const w = rec.walk
        const c = rec.cfg
        const durs = [2 + ((c.phase * 7) % 1) * 2, 1 + ((c.phase * 13) % 1), 0.4 + ((c.phase * 5) % 1) * 0.4, 0.3 + ((c.phase * 11) % 1) * 0.3]
        w.t += dt
        if (w.t >= durs[w.mode]) {
          w.t = 0
          w.mode = (w.mode + 1) % 4
          if (w.mode === 3) {
            w.cycle += 1
            const big = w.cycle % 4 === 3
            w.dir *= -1
            w.turnFrom = w.heading
            w.turnTo = w.heading + w.dir * (big ? Math.PI / 4 : Math.PI / 18 + ((c.phase * 3 + w.cycle) % 1) * (Math.PI / 12))
          }
        }
        const p = fg.position
        if (w.mode === 0) {
          p.x += Math.cos(w.heading) * c.speed * dt
          p.z += -Math.sin(w.heading) * c.speed * dt
        } else if (w.mode === 2) {
          p.x -= Math.cos(w.heading) * c.speed * 0.5 * dt
          p.z += Math.sin(w.heading) * c.speed * 0.5 * dt
        } else if (w.mode === 3) {
          const k = Math.min(w.t / Math.max(durs[3], 1e-4), 1)
          w.heading = w.turnFrom + (w.turnTo - w.turnFrom) * k * k * (3 - 2 * k)
        }
        const lat = 0.008 * Math.sin(tSec * 3.1 + c.phase * 2.0)
        const dLat = lat - (w.lat || 0)
        w.lat = lat
        p.x += Math.sin(w.heading) * dLat
        p.z += Math.cos(w.heading) * dLat
        const rg = rec.region
        let hit = false
        if (p.x < rg.x0) { p.x = rg.x0; hit = true }
        if (p.x > rg.x1) { p.x = rg.x1; hit = true }
        if (p.z < rg.z0) { p.z = rg.z0; hit = true }
        if (p.z > rg.z1) { p.z = rg.z1; hit = true }
        if (hit && w.mode !== 3) {
          w.mode = 3
          w.t = 0
          w.cycle += 1
          w.dir *= -1
          w.turnFrom = w.heading
          w.turnTo = w.heading + w.dir * (Math.PI / 6)
        }
        p.y = Math.max(c.floorY - 0.02, c.floorY + Math.sin(tSec * 1.1 + c.phase * 2.3) * 0.015)
        fg.rotation.set(Math.sin(tSec * 0.9 + c.phase) * 0.02, w.heading, Math.sin(tSec * 1.3 + c.phase) * 0.03)
        fg.updateMatrixWorld(true)
      }
      tempFallback.node = temp.fish[0] || null
      if (!schoolCache || schoolCache.length !== fishList.length + koiList.length) {
        schoolCache = [...fishList, ...koiList]
      }
      const actives = schoolCache.length ? schoolCache : tempFallback.node ? [tempFallback] : []
      const doMotion = snap || qState.runtime.animationFull || (qState.frame % qState.runtime.fishTickEvery === 0)
      if (doMotion) actives.forEach((rec) => swimOne(rec, tSec, snap))
      if (doMotion) shrimpList.forEach((rec) => walkShrimp(rec, dt, tSec, snap))
      if (snap) {
        kelpSway.forEach((k) => k.pivot.rotation.set(0, 0, 0))
        treeSway.forEach((t) => {
          t.root.rotation.x = 0
          t.root.rotation.z = 0
        })
      }
      if (snap || characterReturning && !returningRef.current) {
        charRigs.forEach((c) => {
          c.t = 0
          c.curClip = null
          c.active = true
          c.exited = false
          if (c.group) c.group.visible = true
          if (c.home) {
            c.root.position.set(c.home.pos[0], c.home.pos[1], c.home.pos[2])
            c.root.rotation.y = c.home.yaw
          }
          if (c.clips && c.clips.idle) {
            c.mixer.stopAllAction()
            c.mixer.time = 0
            c.mixer.clipAction(c.clips.idle).reset().play()
            c.curClip = 'idle'
          }
        })
      }
      characterReturning = returningRef.current
      const charactersVisible = readiness.healthy && presentationRef.current && !preparingTransition && !document.hidden && !returningRef.current && p < 0.94 && (camera.aspect >= 1 || p >= 0.4) && qState.mode !== 'lite'
      const characterDt = charactersVisible && charactersPresented ? dt : 0
      charactersPresented = charactersVisible
      if (!snap && Number.isFinite(tSec) && (qState.runtime.animationFull || doMotion)) {
        kelpSway.forEach((k) => {
          k.pivot.rotation.x = 0.02 * Math.sin(tSec * 0.42 + k.phase)
          k.pivot.rotation.z = 0.016 * Math.sin(tSec * 0.53 + k.phase * 1.3)
        })
        treeSway.forEach((t) => {
          t.root.rotation.x = 0.009 * t.amp * Math.sin(tSec * 0.63 + t.phase)
          t.root.rotation.z = 0.006 * t.amp * Math.sin(tSec * 0.82 + t.phase * 1.3)
        })
        charRigs.forEach((c) => {
          c.group.visible = qState.mode !== 'lite' && (!c.exitHide || c.active)
          if (!c.group.visible || !charactersVisible || snap) return
          if (!c.active) { c.mixer.update(characterDt); return }
          c.t += characterDt
          const seq = c.seq
          let acc = 0
          let cur = seq[seq.length - 1]
          let curStart = 0
          let curIndex = seq.length - 1
          for (let i = 0; i < seq.length; i++) {
            if (c.t < acc + seq[i].dur) { cur = seq[i]; curStart = acc; curIndex = i; break }
            acc += seq[i].dur
          }
          if (cur.exit && !c.exited) {
            camera.updateWorldMatrix(true, false)
            c.root.updateWorldMatrix(true, true)
            characterFrustum.setFromProjectionMatrix(characterProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
            if (characterFrustum.intersectsBox(characterBounds.setFromObject(c.root))) {
              const x = c.root.position.x - 10 * c.lane * characterDt
              const z = c.root.position.z
              c.root.position.set(x, c.heightAt(x, z) + c.groundOffset, z)
              c.t = curStart
            } else {
              c.exited = true
              const next = seq[curIndex + 1]
              const origin = seq[curIndex - 1].to
              next.dur = 3 * Math.max(1, Math.hypot(next.to[0] - c.root.position.x, next.to[2] - c.root.position.z) / Math.hypot(next.to[0] - origin[0], next.to[2] - origin[2]))
              next.from = c.root.position.toArray()
              next.yaw = Math.atan2(next.to[0] - next.from[0], next.to[2] - next.from[2]) + Math.PI
            }
          }
          if (cur.clip !== c.curClip && c.clips[cur.clip]) {
            const previous = c.mixer.clipAction(c.clips[c.curClip])
            const next = c.mixer.clipAction(c.clips[cur.clip]).reset().play()
            previous.crossFadeTo(next, 0.16, false)
            c.curClip = cur.clip
          }
          if (c.kind === 'golem' && cur.move) c.mixer.clipAction(c.clips.walk).setEffectiveTimeScale(0.4 * (cur.speedScale ?? 1))
          c.mixer.update(characterDt)
          if (cur.move) {
            const k = Math.min((c.t - curStart) / cur.dur, 1)
            const e = cur.ease === 'in' ? k * k * (2 - k) : cur.ease === 'out' ? k + k * k - k * k * k : k * k * (3 - 2 * k)
            const x = cur.from[0] + (cur.to[0] - cur.from[0]) * e
            const z = cur.from[2] + (cur.to[2] - cur.from[2]) * e
            c.root.position.set(x, c.heightAt(x, z) + c.groundOffset, z)
            const angle = cur.yaw - c.root.rotation.y
            c.root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-characterDt / 0.12))
          }
          if (cur.faceCamera) {
            camera.getWorldPosition(characterCamera)
            c.root.getWorldPosition(characterPosition)
            const angle = Math.atan2(characterCamera.x - characterPosition.x, characterCamera.z - characterPosition.z) + Math.PI - c.root.rotation.y
            c.root.rotation.y += Math.atan2(Math.sin(angle), Math.cos(angle)) * (1 - Math.exp(-characterDt / 0.18))
          }
          if (c.t >= seq.reduce((s, s2) => s + s2.dur, 0)) {
            if (c.exitHide && c.group) c.group.visible = false
            c.active = false
            if (!c.exitHide) {
              c.mixer.clipAction(c.clips[c.curClip]).crossFadeTo(c.mixer.clipAction(c.clips.idle).reset().play(), 0.16, false)
              c.curClip = 'idle'
            }
          }
        })
      }
    }

    {
      renderer.shadowMap.enabled = qState.runtime.shadows
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
      const pocSun = lightsBase[2][0]
      pocSun.castShadow = qState.runtime.shadows
      const shadowRes = qState.runtime.shadows ? qState.runtime.shadowSize : 0
      if (qState.runtime.shadows) {
        pocSun.shadow.mapSize.set(shadowRes, shadowRes)
        pocSun.shadow.camera.left = -48
        pocSun.shadow.camera.right = 48
        pocSun.shadow.camera.top = 48
        pocSun.shadow.camera.bottom = -48
        pocSun.shadow.camera.near = 1
        pocSun.shadow.camera.far = 60
        pocSun.shadow.bias = -0.0005
        pocSun.shadow.normalBias = 0.02
        pocSun.shadow.camera.updateProjectionMatrix()
      }

      poc.proceduralSky = createMinecraftSky(environment)
      poc.worldSky = new THREE.Group()
      poc.worldSky.name = 'WorldSky'
      poc.worldSky.add(poc.proceduralSky.mesh)
      scene.add(poc.worldSky)
      disposables.push(poc.proceduralSky.geometry, poc.proceduralSky.material)

      const hillSeg = qState.runtime.waterHigh ? 64 : 24
      const hillGeo = new THREE.PlaneGeometry(120, 120, hillSeg, hillSeg)
      hillGeo.rotateX(-Math.PI / 2)
      const sstep = (t) => {
        const c = Math.min(Math.max(t, 0), 1)
        return c * c * (3 - 2 * c)
      }
      let hillMin = Infinity
      let hillMax = -Infinity
      let foreMin = Infinity
      let foreMax = -Infinity
      let farMin = Infinity
      let farMax = -Infinity
      {
        const pos = hillGeo.attributes.position
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i)
          const z = pos.getZ(i)
          const dx = Math.max(Math.abs(x) - 8, 0)
          const dz = Math.max(Math.abs(z) - 6, 0)
          const blend = sstep(Math.hypot(dx, dz) / 10)
          const xw = x + 1.5 * Math.sin(z * 0.06)
          const zw = z + 1.5 * Math.sin(x * 0.05)
          let h = 2.2 * Math.sin(xw * 0.045 + 1.7) * Math.sin(zw * 0.05 + 0.6)
            + 1.2 * Math.sin(xw * 0.09 + zw * 0.07 + 2.0)
          h *= 0.35 + 0.65 * sstep(z / 16 + 0.5)
          if (z > 0) h -= 0.6 * sstep(z / 20)
          const r = Math.hypot(x, z)
          h *= 1 - 0.85 * sstep((r - 40) / 20)
          let fw = 0
          if (r > 15) {
            const gate = sstep((r - 15) / 10)
            const wx = x + 1.5 * Math.sin(z * 0.025)
            const wz = z + 1.2 * Math.sin(x * 0.03)
            fw = (0.8 * Math.sin(wx * 0.037 + 0.7)
              + 0.55 * Math.sin(wz * 0.043 + 2.1)
              + 0.25 * Math.sin((wx * 0.6 + wz) * 0.023 + 1.3))
              * gate * (1 - 0.85 * sstep((r - 40) / 20))
          }
          const rearHills = 1.5 * Math.exp(-(((x + 24) / 11) ** 2 + ((z + 31) / 9) ** 2))
            + 1.3 * Math.exp(-(((x - 21) / 12) ** 2 + ((z + 36) / 10) ** 2))
            + 0.9 * Math.exp(-(((x + 1) / 14) ** 2 + ((z + 47) / 9) ** 2))
          const y = (h + fw) * blend + rearHills * sstep((-z - 12) / 10)
          pos.setY(i, y)
          if (y < hillMin) hillMin = y
          if (y > hillMax) hillMax = y
          if (r < 15) {
            if (y < foreMin) foreMin = y
            if (y > foreMax) foreMax = y
          } else if (r >= 25) {
            if (y < farMin) farMin = y
            if (y > farMax) farMax = y
          }
        }
        pos.needsUpdate = true
        hillGeo.computeVertexNormals()
        poc.hillMin = hillMin
        poc.hillMax = hillMax
        flog('hill foreY=[' + foreMin.toFixed(3) + ',' + foreMax.toFixed(3) + '] farY=[' + farMin.toFixed(3) + ',' + farMax.toFixed(3) + '] farRelief=' + (farMax - farMin).toFixed(3))
      }
      const hillUV = hillGeo.getAttribute('uv')
      if (hillUV && hillUV.array) {
        hillGeo.setAttribute('uv2', new THREE.BufferAttribute(hillUV.array.slice(0), 2))
      }
      {
        const nrm = hillGeo.getAttribute('normal')
        const tint = new Float32Array(hillGeo.attributes.position.count * 3)
        for (let i = 0; i < hillGeo.attributes.position.count; i++) {
          const upness = Math.min(Math.max(nrm.getY(i), 0), 1)
          const b = 1 - 0.1 * (1 - upness)
          tint[i * 3] = b
          tint[i * 3 + 1] = b
          tint[i * 3 + 2] = b
        }
        hillGeo.setAttribute('color', new THREE.BufferAttribute(tint, 3))
      }
      const hillMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0.26, 0.34, 0.42),
        roughness: 1.0,
        metalness: 0,
        vertexColors: true,
        aoMapIntensity: 0.65,
      })
      trackNightLift(hillMat, 1.12)
      if (qState.runtime.waterHigh) shadeMat(hillMat, { horizon: { start: HORIZON_START, end: HORIZON_END, cap: HORIZON_CAP } })
      const hillMesh = new THREE.Mesh(hillGeo, hillMat)
      hillMesh.castShadow = false
      hillMesh.receiveShadow = true
      poc.ground = new THREE.Group()
      poc.ground.name = 'HilltopGround'
      poc.ground.add(hillMesh)
      poc.ground.position.y = -1.65
      scene.add(poc.ground)
      disposables.push(hillGeo, hillMat)
      const hillTexBase = '/aquarium/terrain/grass_ground/grass_ground'
      const hillGrassUrl = '/aquarium/terrain/grass_ground/minecraft_grass_v2.png'
      const hillTexLoader = new THREE.TextureLoader()
      const hillChannels = qState.runtime.waterHigh
        ? [
            { key: 'map', url: hillGrassUrl, srgb: true, cap: 20 },
            { key: 'normalMap', suf: 'nor_gl_512.webp', srgb: false, cap: 512, normalScale: 0.6 },
            { key: 'roughnessMap', suf: 'rough_1024.webp', srgb: false, cap: 1024 },
            { key: 'aoMap', suf: 'ao_1024.webp', srgb: false, cap: 1024 },
          ]
        : [{ key: 'map', url: hillGrassUrl, srgb: true, cap: 20 }]
      hillChannels.forEach(({ key, suf, url, srgb, cap, normalScale }) => {
        track(
          hillTexLoader
            .loadAsync(url || `${hillTexBase}_${suf}`)
            .then((tex) => {
            if (cancelled) return
            try {
              let finalTex = tex
              const w = tex.image.width
              const h = tex.image.height
              if (w && h && Math.max(w, h) > cap) {
                const s = cap / Math.max(w, h)
                const cv = document.createElement('canvas')
                cv.width = Math.max(1, Math.round(w * s))
                cv.height = Math.max(1, Math.round(h * s))
                cv.getContext('2d').drawImage(tex.image, 0, 0, cv.width, cv.height)
                finalTex = new THREE.CanvasTexture(cv)
                tex.dispose()
              }
              if (srgb) finalTex.colorSpace = THREE.SRGBColorSpace
              finalTex.wrapS = finalTex.wrapT = THREE.RepeatWrapping
              finalTex.repeat.setScalar(key === 'map' ? 124 : 8)
              if (key === 'map') {
                finalTex.magFilter = THREE.NearestFilter
                finalTex.minFilter = THREE.LinearMipmapLinearFilter
                finalTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
              }
              if (key === 'aoMap') {
                if (!hillGeo.getAttribute('uv2')) return
                finalTex.channel = 2
                hillMat.aoMap = finalTex
              } else {
                hillMat[key] = finalTex
                if (key === 'normalMap' && normalScale != null && hillMat.normalScale) {
                  hillMat.normalScale.set(normalScale, normalScale)
                }
              }
              disposables.push(finalTex)
              hillMat.needsUpdate = true
              if (reduced) rerender()
            } catch {
            }
          }, () => {
          }),
          `hill-${suf}`
        )
      })

      track(
        new FontLoader()
          .loadAsync('/aquarium/fonts/BoldsPixels.typeface.json')
          .then((font) => {
          if (cancelled) return
          const geo = new TextGeometry('LET\u2019S GO DEEPER', {
            font,
            size: 1,
            depth: 0.12,
            curveSegments: 6,
            bevelEnabled: true,
            bevelThickness: 0.02,
            bevelSize: 0.015,
            bevelSegments: 2,
          })
          geo.center()
          geo.computeBoundingBox()
          const gb = geo.boundingBox
          const gw = Math.max(gb.max.x - gb.min.x, 0.001)
          const gh = Math.max(gb.max.y - gb.min.y, 0.001)
          const tb = tankOuterBox()
          const tankW = tb ? tb.max.x - tb.min.x : 8
          const cx = tb ? (tb.min.x + tb.max.x) / 2 : 0
          const top = tb ? tb.max.y : 5
          const front = tb ? tb.max.z : 2
          const s = (tankW * 0.68) / gw
          const mat = new THREE.MeshStandardMaterial({
            color: TITLE_LIGHT.clone(),
            roughness: 0.28,
            metalness: 0.05,
            emissive: TITLE_LIGHT.clone(),
            emissiveIntensity: 0.13,
          })
          const mesh = new THREE.Mesh(geo, mat)
          mesh.castShadow = false
          mesh.renderOrder = 2
          const shadowOff = gh * 0.025
          const outlineMat = new THREE.MeshBasicMaterial({ color: 0x020305 })
          const outline = new THREE.Mesh(geo, outlineMat)
          outline.position.set(shadowOff, -shadowOff, -0.01)
          outline.castShadow = false
          outline.renderOrder = 1
          const group = new THREE.Group()
          group.add(outline)
          group.add(mesh)
          group.scale.setScalar(s)
          group.position.set(cx, top + 0.05 + (gh * s) / 2, front + 0.6)
          group.updateMatrixWorld(true)
          scene.add(group)
          disposables.push(geo, mat, outlineMat)
          titleState.group = group
          titleState.mat = mat
          titleState.baseY = group.position.y
          titleState.baseS = s
          titleState.baseZ = group.position.z
          if (lastP >= 0.94) group.visible = false
          if (reduced) rerender()
        }, () => {
        }),
        'font-title'
      )

      environment = worldTime.getSnapshot().environment
      unsubscribeWorld = worldTime.subscribe(() => {
        environment = worldTime.getSnapshot().environment
        if (reduced && !document.hidden) sceneCommandRef.current?.(lastP)
      })

      const roomTableUrl = '/aquarium/lite/side-table-lite.glb'
      if (roomTableUrl) loadOptional('room-table', roomTableUrl, (root) => {
        const junk = []
        root.traverse((n) => {
          if (n.isCamera || n.isLight) junk.push(n)
        })
        junk.forEach((n) => {
          if (n.parent) n.parent.remove(n)
        })
        const m = measureRoot(root)
        if (!m) return { ok: false }
        if (![m.size.x, m.size.y, m.size.z].every((v) => Number.isFinite(v) && v > 0)) {
          return { ok: false }
        }
        const tb = tankOuterBox()
        const reqW = tb ? tb.max.x - tb.min.x : 8
        const reqD = tb ? tb.max.z - tb.min.z : 4
        const tankBottom = tb ? tb.min.y : 0
        const gap = tankBottom - GROUND_Y0
        if (!Number.isFinite(gap) || gap <= 0) return { ok: false }
        const sx = reqW / m.size.x
        const sz = reqD / m.size.z
        const sy = Math.min(5, Math.max(0.5, gap / m.size.y))
        if (![sx, sy, sz].every(Number.isFinite)) return { ok: false }
        root.scale.set(sx, sy, sz)
        root.updateMatrixWorld(true)
        const b = new THREE.Box3().setFromObject(root)
        const tc = tb ? tb.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0, 0)
        root.position.x += tc.x - (b.min.x + b.max.x) / 2
        root.position.z += tc.z - (b.min.z + b.max.z) / 2
        root.traverse((n) => {
          if (n.isMesh) { n.castShadow = true; n.receiveShadow = true }
        })
        downscaleTextures(root, 2048, disposables)
        const group = new THREE.Group()
        group.add(root)
        tableGroupRef.current = group
        seatTable()
        if (reduced) { updateOutdoor(0, 1, 0, true); rerender() }
        return { ok: true, group }
      })
    }

    loadRequired('tank.glb', '/aquarium/tank.glb', (root) => {
      const m = measureRoot(root)
      if (!m) return { ok: false, reason: 'non-finite bounds' }
      const f = fitScale(m.size, [8, 5, 4])
      if (!f.ok) return f
      gradeSlot(root, 0.82)
      root.traverse((n) => {
        if (!n.isMesh || !n.material) return
        const mats = Array.isArray(n.material) ? n.material : [n.material]
        mats.forEach((m) => {
          if (!m.isMeshStandardMaterial) return
          if (m.transparent) {
            if (qState.runtime.waterHigh) shadeMat(m, { fresnel: 0.3 })
            m.depthWrite = false
            n.castShadow = false
            n.renderOrder = 9
          } else {
            const lum = (m.color.r + m.color.g + m.color.b) / 3
            if (lum < 0.12) {
              m.roughness = Math.min(m.roughness, 0.32)
              m.metalness = Math.max(m.metalness, 0.3)
            }
            n.castShadow = true
            n.renderOrder = 10
          }
        })
      })
      root.scale.setScalar(f.s)
      root.updateMatrixWorld(true)
      const b = new THREE.Box3().setFromObject(root)
      root.position.x -= (b.min.x + b.max.x) / 2
      root.position.y += 2.5 - (b.min.y + b.max.y) / 2
      root.position.z -= (b.min.z + b.max.z) / 2
      root.updateMatrixWorld(true)
      const c = new THREE.Vector3()
      new THREE.Box3().setFromObject(root).getCenter(c)
      if (!inTankBounds(c.x, c.y, c.z)) return { ok: false, reason: 'placed out of tank bounds' }
      const group = new THREE.Group()
      group.add(root)
      placeFishes()
      placeKois()
      placeShrimps()
      seatTable()
      seatWater()
      if (reduced) { updateOutdoor(0, 1, 0, true); rerender() }
      return { ok: true, slot: 'tank', group }
    })

    loadRequired(
      'floor.glb',
      qState.mode === 'lite' ? '/aquarium/lite/floor.glb' : '/aquarium/floor.glb',
      (root) => {
        let meshes = 0
        let kids = 0
        root.traverse((n) => {
          kids += 1
          if (n.isMesh) meshes += 1
        })
        dlog('[floor-poc]', 'loaded meshes=' + meshes + ' children=' + kids)
        root.updateMatrixWorld(true)
        const fb = new THREE.Box3().setFromObject(root)
        const fd = new THREE.Vector3()
        const fc = new THREE.Vector3()
        fb.getSize(fd)
        fb.getCenter(fc)
        const thinAxis =
          fd.x <= fd.y && fd.x <= fd.z ? 'X' : fd.y <= fd.z ? 'Y' : 'Z'
        dlog('[floor-poc]', 'pre-box size=' + fmtV(fd) + ' center=' + fmtV(fc) + ' thin axis=' + thinAxis)
        const m = measureRoot(root)
        if (!m) return { ok: false, reason: 'non-finite bounds' }
      const f = fitScale(m.size, [8, 1, 4])
      if (!f.ok) return f
      gradeSlot(root, 0.78)
      root.traverse((n) => {
        if (!n.isMesh || !n.material) return
        const mats = Array.isArray(n.material) ? n.material : [n.material]
        mats.forEach((m) => {
          if (!m.isMeshStandardMaterial || m.transparent) return
          m.roughness = 1
          if (qState.runtime.waterHigh) shadeMat(m, { caustic: 0.06, depth: true })
        })
      })
        root.scale.setScalar(f.s)
        root.updateMatrixWorld(true)
        const b = new THREE.Box3().setFromObject(root)
        root.position.x -= (b.min.x + b.max.x) / 2
        root.position.z -= (b.min.z + b.max.z) / 2
        root.position.y -= b.min.y
        root.updateMatrixWorld(true)
        const nb = new THREE.Box3().setFromObject(root)
        const nd = new THREE.Vector3()
        nb.getSize(nd)
        dlog(
          '[floor-poc]',
          'normalized dims=' + fmtV(nd) +
            ' pos=(' + root.position.x.toFixed(3) + ', ' + root.position.y.toFixed(3) + ', ' + root.position.z.toFixed(3) + ')' +
            ' scale=' + f.s.toFixed(4)
        )
        const group = new THREE.Group()
        group.add(root)
        return { ok: true, slot: 'floor', group }
      },
      { log: true }
    )

    loadRequired('rocks.glb', '/aquarium/rocks.glb', (root) => {
      const junk = []
      root.traverse((n) => {
        if (n.isCamera || n.isLight) junk.push(n)
      })
      junk.forEach((n) => {
        if (n.parent) n.parent.remove(n)
      })
      const m = measureRoot(root)
      if (!m) return { ok: false, reason: 'non-finite bounds' }
      const f = fitScale(m.size, [1, 1, 1])
      if (!f.ok) return f
      gradeSlot(root, 0.9)
      const group = new THREE.Group()
      const rockVar = [1.0, 1.07, 0.93]
      let rockIdx = 0
      rockDefs.forEach(({ p, s }) => {
        const c = root.clone()
        c.scale.setScalar(f.s * s)
        c.updateMatrixWorld(true)
        const cb = new THREE.Box3().setFromObject(c)
        const cc = new THREE.Vector3()
        cb.getCenter(cc)
        c.position.x += p[0] - cc.x
        c.position.y += p[1] - cc.y
        c.position.z += p[2] - cc.z
        const vf = rockVar[rockIdx % rockVar.length]
        rockIdx += 1
        c.traverse((n) => {
          if (!n.isMesh || !n.material) return
          const tune = (mt) => {
            const mc = mt.clone()
            if (mc.color) mc.color.multiplyScalar(vf)
            if (mc.isMeshStandardMaterial && !mc.transparent) {
              mc.roughness = Math.min(Math.max(mc.roughness, 0.8), 0.95)
              if (qState.runtime.waterHigh) shadeMat(mc, { caustic: 0.05, depth: true })
            }
            return mc
          }
          n.material = Array.isArray(n.material) ? n.material.map(tune) : tune(n.material)
          n.castShadow = true
          n.receiveShadow = true
        })
        const disc = contactDisc(s * 0.62, 0.22, blobMap)
        disc.position.set(p[0], 0.006, p[2])
        group.add(disc)
        group.add(c)
      })
      return { ok: true, slot: 'rocks', group }
    })

    loadRequired('kelp.glb', '/aquarium/kelp.glb', (root) => {
      const m = measureRoot(root)
      if (!m) return { ok: false, reason: 'non-finite bounds' }
      const f = fitScale(m.size, [0.5, 2.5, 0.5])
      if (!f.ok) return f
      gradeSlot(root, 0.8)
      const group = new THREE.Group()
      kelpDefs.forEach(([x, z, h], i) => {
        const c = root.clone()
        c.scale.set(f.s, (f.s * h) / 2.5, f.s)
        c.updateMatrixWorld(true)
        const cb = new THREE.Box3().setFromObject(c)
        c.position.x += x - (cb.min.x + cb.max.x) / 2
        c.position.z += z - (cb.min.z + cb.max.z) / 2
        c.position.y -= cb.min.y
        const vf = i % 2 ? 1.1 : 0.92
        c.traverse((n) => {
          if (!n.isMesh || !n.material) return
          const tune = (mt) => {
            const mc = mt.clone()
            if (mc.color) mc.color.multiplyScalar(vf)
            if (mc.isMeshStandardMaterial && !mc.transparent) {
              mc.roughness = Math.min(Math.max(mc.roughness, 0.55), 0.75)
              if (qState.runtime.waterHigh) shadeMat(mc, { caustic: 0.05, depth: true })
            }
            return mc
          }
          n.material = Array.isArray(n.material) ? n.material.map(tune) : tune(n.material)
        })
        const disc = contactDisc(0.3, 0.2, blobMap)
        disc.position.set(x, 0.006, z)
        group.add(disc)
        const pivot = new THREE.Group()
        pivot.position.set(x, 0, z)
        group.add(pivot)
        pivot.add(c)
        c.position.x -= x
        c.position.z -= z
        kelpSway.push({ pivot, phase: i * 2.1 })
      })
      return { ok: true, slot: 'kelp', group, ref: 'kelp' }
    })

    loadOptional('coral', '/aquarium/coral.glb', (root) => {
      const junk = []
      root.traverse((n) => {
        if (n.isCamera || n.isLight) junk.push(n)
      })
      junk.forEach((n) => {
        if (n.parent) n.parent.remove(n)
      })
      const m = measureRoot(root)
      if (!m) return { ok: false }
      const f = fitScale(m.size, [0.6, 0.6, 0.6])
      if (!f.ok) return { ok: false }
      gradeSlot(root, 0.85)
      root.traverse((n) => {
        if (!n.isMesh || !n.material) return
        const mats = Array.isArray(n.material) ? n.material : [n.material]
        mats.forEach((m) => {
          if (!m.isMeshStandardMaterial || m.transparent) return
          m.roughness = Math.min(Math.max(m.roughness, 0.65), 0.85)
          if (m.emissive && m.color) m.emissive.copy(m.color).multiplyScalar(0.15)
          shadeMat(m, { caustic: 0.06, depth: true })
        })
      })
      const group = new THREE.Group()
      const spots = [
        [-2.2, 0.35, -0.5, 0.87],
        [2.5, 0.35, -0.9, 0.72],
        [0.9, 0.35, 0.8, 0.65],
      ]
      spots.forEach(([x, y, z, s]) => {
        const c = root.clone()
        const k = (f.s * s) / 0.6
        c.scale.setScalar(k)
        c.updateMatrixWorld(true)
        const cb = new THREE.Box3().setFromObject(c)
        c.position.x += x - (cb.min.x + cb.max.x) / 2
        c.position.z += z - (cb.min.z + cb.max.z) / 2
        c.position.y += y - cb.min.y
        const disc = contactDisc(s * 0.4, 0.2, blobMap)
        disc.position.set(x, 0.006, z)
        group.add(disc)
        group.add(c)
      })
      return { ok: true, group }
    })

    const fishBase = qState.mode === 'lite' ? '/aquarium/lite-geo' : '/aquarium'
    const fishSuffix = qState.mode === 'lite' ? '' : '-opt'
    const FISH_SOURCES = [
      { name: 'fish-a', url: `${fishBase}/fish_a${fishSuffix}.glb`, cfg: FISH_CFG[0] },
      { name: 'fish-b', url: `${fishBase}/fish_b${fishSuffix}.glb`, cfg: FISH_CFG[1] },
      { name: 'fish-c', url: `${fishBase}/fish_c${fishSuffix}.glb`, cfg: FISH_CFG[2] },
    ]
    const FISH_OLD_FINALS = [
      [0.744, 0.5, 0.299],
      [0.536, 0.36, 0.215],
      [0.387, 0.26, 0.156],
    ]
    FISH_SOURCES.forEach(({ name, url, cfg }, fi) => {
      loadOptional(
        name,
        url,
        (root) => {
          let meshes = 0
          let kids = 0
          root.traverse((n) => {
            kids += 1
            if (n.isMesh) meshes += 1
          })
          flog('loaded meshes=' + meshes + ' children=' + kids)
          root.updateMatrixWorld(true)
          const fb = new THREE.Box3().setFromObject(root)
          const fd = new THREE.Vector3()
          const fc = new THREE.Vector3()
          fb.getSize(fd)
          fb.getCenter(fc)
          flog('pre-box size=' + fmtV(fd) + ' center=' + fmtV(fc))
          if (![fd.x, fd.y, fd.z, fc.x, fc.y, fc.z].every(Number.isFinite)) {
            return { ok: false, reason: 'non-finite bounds' }
          }
          if (fd.z > fd.x) root.rotation.y += Math.PI / 2
          const m = measureRoot(root)
          if (!m) return { ok: false, reason: 'non-finite bounds' }
          const f = fitScale(m.size, [0.9, 0.5, 0.4])
          if (!f.ok) {
            const maxDim = Math.max(m.size.x, m.size.y, m.size.z)
            return { ok: false, reason: `unit guard (maxDim=${maxDim.toFixed(3)} vs ~0.9, range 0.045-3.6)` }
          }
          const baseScale = f.s * cfg.s
          root.scale.setScalar(baseScale)
          root.rotation.y += cfg.rotY
          root.updateMatrixWorld(true)
          const nb = new THREE.Box3().setFromObject(root)
          const nc = new THREE.Vector3()
          const nd = new THREE.Vector3()
          nb.getSize(nd)
          nb.getCenter(nc)
          root.position.x -= nc.x
          root.position.y -= nc.y
          root.position.z -= nc.z
          root.updateMatrixWorld(true)
          const ref = FISH_OLD_FINALS[fi]
          const pct = (a, b) => (((a - b) / b) * 100).toFixed(1) + '%'
          flog(
            name + ' final=(' + nd.x.toFixed(3) + ', ' + nd.y.toFixed(3) + ', ' + nd.z.toFixed(3) + ')' +
              ' vs old=(' + ref.map((v) => v.toFixed(3)).join(', ') + ')' +
              ' dx=' + pct(nd.x, ref[0]) + ' dy=' + pct(nd.y, ref[1]) + ' dz=' + pct(nd.z, ref[2])
          )
          root.traverse((n) => {
            if (!n.isMesh || !n.material) return
            const mats = Array.isArray(n.material) ? n.material : [n.material]
            mats.forEach((mt) => {
              if (fi === 0) {
                if (mt.emissive && mt.color) mt.emissive.copy(mt.color).multiplyScalar(0.12)
                if (typeof mt.roughness === 'number') mt.roughness = Math.min(mt.roughness, 0.45)
              } else {
                if (mt.color) mt.color.multiplyScalar(fi === 1 ? 0.9 : 0.8)
                if (typeof mt.roughness === 'number') mt.roughness = Math.min(1, mt.roughness + 0.1)
              }
            })
          })
          const group = new THREE.Group()
          group.add(root)
          fishList.push({ node: root, cfg, rotY: root.rotation.y, base: null, range: null })
          flog(
            name + ' scale=' + baseScale.toFixed(4) +
              ' rotY=' + root.rotation.y.toFixed(3)
          )
          placeFishes()
          return { ok: true, slot: 'fish', group }
        },
        { log: true }
      )
    })

    {
      const koiBase = qState.mode === 'lite' ? '/aquarium/lite-geo' : '/aquarium'
      const koiSuffix = qState.mode === 'lite' ? '' : '-opt'
      const KOI_SOURCES = [
        { name: 'butterfly-koi-a', url: `${koiBase}/butterfly_koi_a${koiSuffix}.glb`, cfg: KOI_CFG[0], glow: 0.1 },
        { name: 'butterfly-koi-b', url: `${koiBase}/butterfly_koi_b${koiSuffix}.glb`, cfg: KOI_CFG[1], glow: 0.04 },
      ]
      const koiSources = mount.clientWidth < 720 ? KOI_SOURCES.slice(0, 1) : KOI_SOURCES
      koiSources.forEach(({ name, url, cfg, glow }) => {
        loadOptional(
          name,
          url,
          (root) => {
            root.updateMatrixWorld(true)
            const kb = new THREE.Box3().setFromObject(root)
            const kd = new THREE.Vector3()
            const kc = new THREE.Vector3()
            kb.getSize(kd)
            kb.getCenter(kc)
            flog(name + ' pre-box size=' + fmtV(kd) + ' center=' + fmtV(kc))
            if (![kd.x, kd.y, kd.z, kc.x, kc.y, kc.z].every(Number.isFinite)) {
              return { ok: false, reason: 'non-finite bounds' }
            }
            if (kd.z > kd.x) root.rotation.y += Math.PI / 2
            const m = measureRoot(root)
            if (!m) return { ok: false, reason: 'non-finite bounds' }
            const f = fitScale(m.size, [2.0, 0.9, 0.7])
            if (!f.ok) {
              const maxDim = Math.max(m.size.x, m.size.y, m.size.z)
              return { ok: false, reason: `unit guard (maxDim=${maxDim.toFixed(3)} vs ~2.0)` }
            }
            root.scale.setScalar(f.s * cfg.s)
            root.rotation.y += cfg.rotY
            root.updateMatrixWorld(true)
            const nb = new THREE.Box3().setFromObject(root)
            const nc = new THREE.Vector3()
            nb.getCenter(nc)
            root.position.x -= nc.x
            root.position.y -= nc.y
            root.position.z -= nc.z
            root.updateMatrixWorld(true)
            root.traverse((n) => {
              if (!n.isMesh || !n.material) return
              const mats = Array.isArray(n.material) ? n.material : [n.material]
              mats.forEach((mt) => {
                if (mt.emissive && mt.color) mt.emissive.copy(mt.color).multiplyScalar(glow)
              })
            })
            const group = new THREE.Group()
            group.add(root)
            koiList.push({ node: root, cfg, rotY: root.rotation.y, base: null, range: null })
            flog(name + ' scale=' + (f.s * cfg.s).toFixed(4) + ' rotY=' + root.rotation.y.toFixed(3))
            placeKois()
            return { ok: true, group }
          },
          { log: true }
        )
      })
    }

    {
      const shrimpBase = qState.mode === 'lite' ? '/aquarium/lite-geo' : '/aquarium'
      const shrimpSuffix = qState.mode === 'lite' ? '' : '-opt'
      const SHRIMP_SOURCES = [
        { name: 'shrimp-a', url: `${shrimpBase}/shrimp_a${shrimpSuffix}.glb`, cfg: SHRIMP_CFG[0] },
        { name: 'shrimp-b', url: `${shrimpBase}/shrimp_b${shrimpSuffix}.glb`, cfg: SHRIMP_CFG[1] },
      ]
      const shrimpSources = mount.clientWidth < 720 ? SHRIMP_SOURCES.slice(0, 1) : SHRIMP_SOURCES
      shrimpSources.forEach(({ name, url, cfg }) => {
        loadOptional(
          name,
          url,
          (root) => {
            const junk = []
            root.traverse((n) => {
              if (n.isCamera || n.isLight) junk.push(n)
            })
            junk.forEach((n) => {
              if (n.parent) n.parent.remove(n)
            })
            root.updateMatrixWorld(true)
            const sb = new THREE.Box3().setFromObject(root)
            const sd = new THREE.Vector3()
            const sc = new THREE.Vector3()
            sb.getSize(sd)
            sb.getCenter(sc)
            flog(name + ' pre-box size=' + fmtV(sd) + ' center=' + fmtV(sc))
            if (![sd.x, sd.y, sd.z, sc.x, sc.y, sc.z].every(Number.isFinite)) {
              return { ok: false, reason: 'non-finite bounds' }
            }
            if (sd.z > sd.x) root.rotation.y += Math.PI / 2
            const m = measureRoot(root)
            if (!m) return { ok: false, reason: 'non-finite bounds' }
            const f = fitScale(m.size, [0.65, 0.4, 0.32])
            if (!f.ok) {
              const maxDim = Math.max(m.size.x, m.size.y, m.size.z)
              return { ok: false, reason: `unit guard (maxDim=${maxDim.toFixed(3)} vs ~0.65)` }
            }
            root.scale.setScalar(f.s)
            root.updateMatrixWorld(true)
            const nb = new THREE.Box3().setFromObject(root)
            root.position.y += cfg.floorY - 0.02 - nb.min.y
            root.updateMatrixWorld(true)
            const group = new THREE.Group()
            group.add(root)
            shrimpList.push({ node: root, cfg, heading: 0, walk: null, region: null })
            flog(name + ' scale=' + f.s.toFixed(4))
            placeShrimps()
            return { ok: true, group }
          },
          { log: true }
        )
      })
    }

    if (poc.ground) {
      const TREE_CFG = [
        { name: 'tree-left-near', x: -18, z: -19, s: 4.8, rotY: 0.2, ph: 0 },
        { name: 'tree-right-near', x: 18, z: -23, s: 4.5, rotY: 2.5, ph: 3.8 },
        { name: 'tree-left-mid', x: -29, z: -32, s: 5.4, rotY: 1.4, ph: 1.9 },
        { name: 'tree-right-mid', x: 12, z: -40, s: 4.4, rotY: 3.6, ph: 5.1 },
        { name: 'tree-left-far', x: -9, z: -38, s: 3.6, rotY: 0.7, ph: 2.8 },
        { name: 'tree-right-far', x: 31, z: -43, s: 4.8, rotY: 2.0, ph: 4.4 },
        { name: 'tree-left-hill-far', x: -35, z: -46, s: 4.1, rotY: 2.9, ph: 6.2 },
        { name: 'tree-right-hill-far', x: 25, z: -56, s: 3.7, rotY: 1.1, ph: 7.3 },
        { name: 'tree-left-background-far', x: -19, z: -54, s: 3.4, rotY: 4.4, ph: 8.6 },
        { name: 'tree-right-inner', x: 6, z: -29, s: 2.7, rotY: 5.4, ph: 9.9 },
      ]
      const MOBILE_TREE_CFG = [{ ...TREE_CFG[0], x: -5, z: -12, s: 3.6 }, { ...TREE_CFG[1], x: 5, z: -24, s: 3.4 }]
      const GREEN_TREE_CFG = [
        { name: 'tree-green-left-open', x: -24, z: -26, s: 4.2, rotY: 1.1, ph: 2.2 },
        { name: 'tree-green-right-open', x: 23, z: -30, s: 4.0, rotY: 2.2, ph: 3.3 },
        { name: 'tree-green-left-inner-fill', x: -5, z: -27, s: 2.3, rotY: 0.5, ph: 1.4 },
        { name: 'tree-green-right-inner-fill', x: 7, z: -57, s: 3.2, rotY: 2.8, ph: 4.6 },
        { name: 'tree-green-left-rear', x: -14, z: -45, s: 3.8, rotY: 4.0, ph: 5.5 },
        { name: 'tree-green-right-rear', x: 16, z: -50, s: 3.5, rotY: 5.0, ph: 7.7 },
        { name: 'tree-green-left-rear-fill', x: -30, z: -59, s: 3.6, rotY: 3.4, ph: 6.8 },
        { name: 'tree-green-right-rear-fill', x: 37, z: -58, s: 3.6, rotY: 5.6, ph: 9.2 },
      ]
      const GREEN_MOBILE_CFG = [
        { ...GREEN_TREE_CFG[4], x: 0, z: -30, s: 3.0 },
        { ...GREEN_TREE_CFG[2], x: -8, z: -39, s: 2.4 },
        { ...GREEN_TREE_CFG[3], x: 8, z: -42, s: 2.6 },
      ]
      let mobileLayout = compactTrees(mount.clientWidth)
      const treeCfgs = mobileLayout
        ? MOBILE_TREE_CFG
        : TREE_CFG.slice(0, mount.clientWidth < 1100 ? (qState.mode === 'lite' ? 3 : 6) : qState.mode === 'lite' ? 4 : 10)
      const greenCfgs = mobileLayout
        ? (qState.mode === 'lite' ? [] : GREEN_MOBILE_CFG)
        : GREEN_TREE_CFG.slice(0, mount.clientWidth < 1100 ? (qState.mode === 'lite' ? 1 : 4) : qState.mode === 'lite' ? 2 : 8)
      const treeRoots = []
      const greenRoots = []
      const treeUrl = '/aquarium/environment/cherry_blossom-opt.glb'
      const greenTreeUrl = '/aquarium/environment/green_tree-opt.glb'
      const terrainGeometry = poc.ground.children[0].geometry
      const terrainPositions = terrainGeometry.attributes.position
      const terrainSegments = terrainGeometry.parameters.widthSegments
      const terrainHeightAt = (x, z) => {
        const gx = Math.min(terrainSegments, Math.max(0, (x / 120 + 0.5) * terrainSegments))
        const gz = Math.min(terrainSegments, Math.max(0, (z / 120 + 0.5) * terrainSegments))
        const ix = Math.min(terrainSegments - 1, Math.floor(gx)), iz = Math.min(terrainSegments - 1, Math.floor(gz))
        const fx = gx - ix, fz = gz - iz, i = iz * (terrainSegments + 1) + ix
        const a = terrainPositions.getY(i), b = terrainPositions.getY(i + terrainSegments + 1)
        const c = terrainPositions.getY(i + terrainSegments + 2), d = terrainPositions.getY(i + 1)
        return fx + fz <= 1 ? a + (b - a) * fz + (d - a) * fx : c + (d - c) * (1 - fz) + (b - c) * (1 - fx)
      }
      poc.terrainHeightAt = terrainHeightAt
      const positionTree = (root, cfg, scale, rotation) => {
        root.position.set(0, 0, 0)
        root.scale.setScalar(scale * cfg.s)
        root.rotation.set(0, rotation + cfg.rotY, 0)
        root.updateMatrixWorld(true)
        const nb = new THREE.Box3().setFromObject(root)
        const nc = new THREE.Vector3()
        nb.getCenter(nc)
        root.position.x += cfg.x - nc.x
        root.position.z += cfg.z - nc.z
        root.updateMatrixWorld(true)
        let gy = terrainHeightAt(root.position.x, root.position.z)
        const foot = new THREE.Vector3()
        root.traverse((n) => {
          if (!n.isMesh) return
          const vertices = n.geometry.attributes.position
          for (let i = 0; i < vertices.count; i++) {
            foot.fromBufferAttribute(vertices, i).applyMatrix4(n.matrixWorld)
            if (foot.y <= nb.min.y + 0.0001) gy = Math.min(gy, terrainHeightAt(foot.x, foot.z))
          }
        })
        root.position.y += gy - 0.04 - nb.min.y + (root.parent ? poc.ground.position.y : 0)
        root.updateMatrixWorld(true)
      }
      layoutTrees = (mobile) => {
        if (mobile === mobileLayout || (!treeRoots.length && !greenRoots.length)) return
        mobileLayout = mobile
        treeRoots.slice(0, 2).forEach(({ root, scale, rotation }, i) => {
          positionTree(root, mobile ? MOBILE_TREE_CFG[i] : TREE_CFG[i], scale, rotation)
        })
        greenRoots.slice(0, GREEN_MOBILE_CFG.length).forEach(({ root, scale, rotation }, i) => {
          positionTree(root, mobile ? GREEN_MOBILE_CFG[i] : GREEN_TREE_CFG.find((cfg) => cfg.name === greenCfgs[i].name), scale, rotation)
        })
      }
      const placeTreeClone = (src, cfg) => {
        const root = src.clone(true)
        root.updateMatrixWorld(true)
        const tb = new THREE.Box3().setFromObject(root)
        const td = new THREE.Vector3()
        const tc = new THREE.Vector3()
        tb.getSize(td)
        tb.getCenter(tc)
        flog(cfg.name + ' pre-box size=' + fmtV(td) + ' center=' + fmtV(tc))
        if (![td.x, td.y, td.z, tc.x, tc.y, tc.z].every(Number.isFinite)) {
          flog(cfg.name + ' rejected (non-finite bounds)')
          return false
        }
        if (td.z > td.x) root.rotation.y += Math.PI / 2
        const m = measureRoot(root)
        if (!m) {
          flog(cfg.name + ' rejected (non-finite bounds)')
          return false
        }
        const f = fitScale(m.size, [3.2, 5.6, 3.2])
        if (!f.ok) {
          const maxDim = Math.max(m.size.x, m.size.y, m.size.z)
          flog(cfg.name + ` rejected (unit guard maxDim=${maxDim.toFixed(3)} vs ~5.6)`)
          return false
        }
        const rotation = root.rotation.y
            root.traverse((n) => {
              if (!n.isMesh || !n.material) return
              const mats = Array.isArray(n.material) ? n.material : [n.material]
              mats.forEach((mt) => {
                if (mt.color && !nightLiftSeen.has(mt)) {
                  mt.color.setRGB(1.07, 1.09, 1.04)
                  trackNightLift(mt, 1.05)
                }
                if (mt.emissive) mt.emissive.setRGB(0, 0, 0)
              })
            })
        positionTree(root, cfg, f.s, rotation)
        if (cfg.name.indexOf('green') >= 0) greenRoots.push({ root, scale: f.s, rotation })
        else treeRoots.push({ root, scale: f.s, rotation })
        const group = new THREE.Group()
        group.add(root)
        poc.ground.add(group)
        trackLoaded(group)
        treeSway.push({ root, phase: cfg.ph, amp: cfg.name.indexOf('far') >= 0 ? 0.6 : 1.0 })
        loadedGroups[cfg.name] = group
        if (lastP >= 0.94) group.visible = false
        flog(cfg.name + ' scale=' + (f.s * cfg.s).toFixed(4) + ' pos=(' + cfg.x.toFixed(1) + ', ' + root.position.y.toFixed(3) + ', ' + cfg.z.toFixed(1) + ')')
        return true
      }
      track(
        loader
          .loadAsync(treeUrl)
          .then((gltf) => enqueueAttach(() => {
          if (cancelled) return
          const src = gltf.scene
          const junk = []
          src.traverse((n) => {
            if (n.isCamera || n.isLight) junk.push(n)
          })
          junk.forEach((n) => {
            if (n.parent) n.parent.remove(n)
          })
          src.updateMatrixWorld(true)
          const sb = new THREE.Box3().setFromObject(src)
          const sd = new THREE.Vector3()
          sb.getSize(sd)
          if (![sd.x, sd.y, sd.z].every((v) => Number.isFinite(v) && v > 0)) {
            flog('tree.glb rejected (non-finite source bounds) — no trees')
            return
          }
          flog('tree.glb src size=' + fmtV(sd))
          let okCount = 0
          treeCfgs.forEach((cfg) => {
            if (placeTreeClone(src, cfg)) okCount++
          })
          flog('trees active ' + okCount + '/' + treeCfgs.length)
          applyCompact(mount.clientWidth)
          if (reduced) rerender()
        }), () => {
          flog('tree.glb missing/unreadable — no trees')
        }),
        'tree'
      )
      track(
        loader
          .loadAsync(greenTreeUrl)
          .then((gltf) => enqueueAttach(() => {
          if (cancelled) return
          const src = gltf.scene
          const junk = []
          src.traverse((n) => {
            if (n.isCamera || n.isLight) junk.push(n)
          })
          junk.forEach((n) => {
            if (n.parent) n.parent.remove(n)
          })
          src.updateMatrixWorld(true)
          const sb = new THREE.Box3().setFromObject(src)
          const sd = new THREE.Vector3()
          sb.getSize(sd)
          if (![sd.x, sd.y, sd.z].every((v) => Number.isFinite(v) && v > 0)) {
            flog('green_tree.glb rejected (non-finite source bounds)')
            return
          }
          let okCount = 0
          greenCfgs.forEach((cfg) => {
            if (placeTreeClone(src, cfg)) okCount++
          })
          flog('green trees active ' + okCount + '/' + greenCfgs.length)
          applyCompact(mount.clientWidth)
          if (reduced) rerender()
        }), () => {
          flog('green_tree.glb missing/unreadable')
        }),
        'green-tree'
      )
      if (!reduced && qState.mode !== 'lite') {
        const groundChar = (root, x, z) => {
          root.position.set(x, 0, z)
          root.updateWorldMatrix(true, true)
          const nb = new THREE.Box3().setFromObject(root)
          return terrainHeightAt(x, z) - 0.04 - nb.min.y + (root.parent ? poc.ground.position.y : 0)
        }
        const fitChar = (root, target) => {
          const m = measureRoot(root)
          if (!m) return 0
          const f = fitScale(m.size, target)
          if (!f.ok) return 0
          root.scale.setScalar(f.s)
          root.updateMatrixWorld(true)
          return f.s
        }
        const placeChar = (gltf, url, kind) => {
          if (cancelled) return
          const yawFor = (fx, fz, tx, tz) => Math.atan2(tx - fx, tz - fz) + Math.PI
          const root = gltf.scene
          root.traverse((n) => {
            if (n.isCamera || n.isLight) n.removeFromParent()
          })
          const clips = {}
          gltf.animations.forEach((a) => {
            const clip = a.clone()
            clip.tracks.forEach((track) => {
              if (!track.name.endsWith('.position')) return
              const node = root.getObjectByName(track.name.slice(0, -9))
              if (!node) return
              for (let i = 0; i < track.values.length; i++) track.values[i] += node.position.getComponent(i % 3)
            })
            clips[a.name] = clip
          })
          const need = kind === 'chicken' ? ['idle', 'walk', 'run'] : ['idle', 'walk']
          if (!need.every((k) => clips[k])) {
            flog(kind + ' missing clips')
            return
          }
          const s = fitChar(root, kind === 'chicken' ? [1.4, 1.6, 1.4] : [2.6, 4.4, 2.6])
          if (!s) return
          if (kind === 'golem') root.scale.multiplyScalar(1.5)
          const group = new THREE.Group()
          group.add(root)
          poc.ground.add(group)
          trackLoaded(group)
          const mixer = new THREE.AnimationMixer(root)
          if (kind === 'golem') mixer.clipAction(clips.walk).setEffectiveTimeScale(0.4)
          mixer.clipAction(clips.idle).play()
          const rig = { root, group, mixer, clips, t: 0, curClip: 'idle', active: true, seq: [], exitHide: false, exited: false }
          if (kind === 'chicken') {
            const A = [10, -11], B = [8, -14], C = [-32, -14], D = [-15, -8.5], E = [-11, -8]
            const yA = groundChar(root, A[0], A[1])
            const yB = groundChar(root, B[0], B[1])
            const yC = groundChar(root, C[0], C[1])
            const yD = groundChar(root, D[0], D[1])
            const yE = groundChar(root, E[0], E[1])
            root.position.set(A[0], yA, A[1])
            rig.seq = [
              { clip: 'idle', dur: 2.0 },
              { clip: 'walk', dur: 2.5, move: true, from: [A[0], yA, A[1]], to: [B[0], yB, B[1]], yaw: yawFor(A[0], A[1], B[0], B[1]) },
              { clip: 'run', dur: 4.0, move: true, from: [B[0], yB, B[1]], to: [C[0], yC, C[1]], yaw: yawFor(B[0], B[1], C[0], C[1]) },
              { clip: 'run', dur: 0.6, exit: true },
              { clip: 'run', dur: 3, move: true, from: [C[0], yC, C[1]], to: [D[0], yD, D[1]], yaw: yawFor(C[0], C[1], D[0], D[1]) },
              { clip: 'walk', dur: 3.5, move: true, from: [D[0], yD, D[1]], to: [E[0], yE, E[1]], yaw: yawFor(D[0], D[1], E[0], E[1]) },
              { clip: 'walk', dur: 1.2, faceCamera: true },
            ]
            root.rotation.y = yawFor(A[0], A[1], B[0], B[1])
            rig.home = { pos: [A[0], yA, A[1]], yaw: root.rotation.y }
          } else {
            const A = [-11, -10], B = [-9, -10], C = [-7, -10.5], D = [8.5, -8]
            const yA = groundChar(root, A[0], A[1])
            const yB = groundChar(root, B[0], B[1])
            const yC = groundChar(root, C[0], C[1])
            const yD = groundChar(root, D[0], D[1])
            root.position.set(A[0], yA, A[1])
            rig.seq = [
              { clip: 'idle', dur: 2.0 },
              { clip: 'walk', dur: 3.0, move: true, from: [A[0], yA, A[1]], to: [B[0], yB, B[1]], yaw: yawFor(A[0], A[1], B[0], B[1]) },
              { clip: 'idle', dur: 6.0 },
              { clip: 'walk', dur: 3.5, move: true, ease: 'in', from: [B[0], yB, B[1]], to: [C[0], yC, C[1]], yaw: yawFor(B[0], B[1], C[0], C[1]) },
              { clip: 'walk', dur: 24, move: true, ease: 'out', from: [C[0], yC, C[1]], to: [D[0], yD, D[1]], yaw: yawFor(C[0], C[1], D[0], D[1]) },
            ]
            root.rotation.y = yawFor(A[0], A[1], B[0], B[1])
            rig.home = { pos: [A[0], yA, A[1]], yaw: root.rotation.y }
          }
          rig.heightAt = terrainHeightAt
          rig.groundOffset = rig.home.pos[1] - terrainHeightAt(rig.home.pos[0], rig.home.pos[2])
          rig.lane = 1
          rig.offsetX = 0
          rig.offsetZ = 0
          if (lastP >= 0.94) group.visible = false
          rig.kind = kind
          charRigs.push(rig)
          layoutCharacters(mount.clientWidth, mount.clientHeight)
          flog(kind + ' placed clips=' + Object.keys(clips).join(','))
        }
        track(loader.loadAsync('/aquarium/environment/chicken_jockey_animated-05n.glb').then((g) => enqueueAttach(() => placeChar(g, 0, 'chicken')), () => flog('chicken missing')), 'chicken')
        track(loader.loadAsync('/aquarium/environment/golem_animated-05nB.glb').then((g) => enqueueAttach(() => placeChar(g, 0, 'golem')), () => flog('golem missing')), 'golem')
      }

      {
        const thinCompact = mount.clientWidth < 720 ? (qState.mode === 'lite' ? 0.25 : 0.5) : 1
        const rng = (() => {
          let a = 1337
          return () => {
            a |= 0
            a = (a + 0x6d2b79f5) | 0
            let t = Math.imul(a ^ (a >>> 15), 1 | a)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
          }
        })()
        const bladeGeo = new THREE.BoxGeometry(0.055, 1, 0.055)
        bladeGeo.translate(0, 0.5, 0)
        const grassMats = [0x2e6b34, 0x4c9a44, 0x6fae4e].map((c) => {
          const mat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0 })
          trackNightLift(mat, 1.12)
          return mat
        })
        const dummy = new THREE.Object3D()
        const upVec = new THREE.Vector3(0, 1, 0)
        const qAlign = new THREE.Quaternion()
        const qYaw = new THREE.Quaternion()
        const qLean = new THREE.Quaternion()
        const eul = new THREE.Euler()
        const groundN = (x, z) => {
          const e = 0.35
          const dx = (terrainHeightAt(x + e, z) - terrainHeightAt(x - e, z)) / (2 * e)
          const dz = (terrainHeightAt(x, z + e) - terrainHeightAt(x, z - e)) / (2 * e)
          return new THREE.Vector3(-dx, 1, -dz).normalize()
        }
        const hash2 = (x, y) => {
          let h = (x * 374761393 + y * 668265263) | 0
          h = Math.imul(h ^ (h >>> 13), 1274126177)
          return ((h ^ (h >>> 16)) >>> 0) / 4294967296
        }
        const vnoise = (x, y) => {
          const xi = Math.floor(x)
          const yi = Math.floor(y)
          const xf = x - xi
          const yf = y - yi
          const s = (t) => t * t * (3 - 2 * t)
          const a = hash2(xi, yi)
          const b = hash2(xi + 1, yi)
          const c = hash2(xi, yi + 1)
          const d = hash2(xi + 1, yi + 1)
          const u = s(xf)
          const v = s(yf)
          return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
        }
        const patch = (x, z) =>
          0.55 * vnoise(x * 0.05 + 7.3, z * 0.05 + 3.1) +
          0.45 * vnoise(x * 0.13 + 1.7, z * 0.13 + 8.4)
        const slots = []
        const treeXZ = [[-20, -18], [-12.5, -27], [19, -18], [12.5, -27]]
        treeXZ.forEach(([tx, tz], ti) => {
          for (let k = 0; k < 24; k++) {
            const a = rng() * Math.PI * 2
            const r = 1.5 + Math.pow(rng(), 0.7) * 3.5
            slots.push([tx + Math.cos(a) * r, tz + Math.sin(a) * r, 0.12, ti])
          }
        })
        for (let k = 0; k < 1300; k++) {
          slots.push([-45 + rng() * 90, -40 + rng() * 52, 0.32, -1])
        }
        const kept = slots.filter((slot) => {
          const [x, z, baseThreshold] = slot
          if (Math.abs(x) < 7 && Math.abs(z) < 5) return false
          let nearestTree = -1
          let nearestTreeD2 = 25
          treeXZ.forEach(([tx, tz], ti) => {
            const dx = x - tx
            const dz = z - tz
            const d2 = dx * dx + dz * dz
            if (d2 < nearestTreeD2) {
              nearestTreeD2 = d2
              nearestTree = ti
            }
          })
          let threshold = nearestTree >= 0 ? Math.min(baseThreshold, 0.12) : baseThreshold
          if (Math.abs(x) < 10 && Math.abs(z) < 8) threshold = 0.8
          if (Math.abs(x) < 5.5 && Math.abs(z) < 3.5) threshold = 0.95
          slot[3] = nearestTree
          return patch(x, z) > threshold
        })
        const TIERS = [
          { h0: 0.08, h1: 0.18, b0: 2, b1: 4, w0: 0.75, w1: 1.05 },
          { h0: 0.2, h1: 0.4, b0: 3, b1: 6, w0: 0.85, w1: 1.15 },
          { h0: 0.4, h1: 0.7, b0: 4, b1: 7, w0: 0.9, w1: 1.2 },
          { h0: 0.65, h1: 0.9, b0: 4, b1: 8, w0: 0.95, w1: 1.25 },
        ]
        const tierCount = [0, 0, 0, 0]
        const perVariant = [[], [], []]
        const yMM = [Infinity, -Infinity]
        kept.forEach(([x, z]) => {
          const n = groundN(x, z)
          const gy = terrainHeightAt(x, z) - 0.02
          if (gy < yMM[0]) yMM[0] = gy
          if (gy > yMM[1]) yMM[1] = gy
          const tr = rng()
          const ti = tr < 0.3 ? 0 : tr < 0.75 ? 1 : tr < 0.95 ? 2 : 3
          tierCount[ti]++
          const T = TIERS[ti]
          const blades = T.b0 + Math.floor(rng() * (T.b1 - T.b0 + 1))
          const r = Math.hypot(x, z)
          const cr = rng()
          const vi = r > 30
            ? cr < 0.6 ? 0 : cr < 0.9 ? 1 : 2
            : cr < 0.35 ? 0 : cr < 0.85 ? 1 : 2
          for (let b = 0; b < blades; b++) {
            const ba = rng() * Math.PI * 2
            const br = rng() * 0.12
            const bx = x + Math.cos(ba) * br
            const bz = z + Math.sin(ba) * br
            qAlign.setFromUnitVectors(upVec, n)
            qYaw.setFromAxisAngle(upVec, rng() * Math.PI * 2)
            eul.set((rng() - 0.5) * 0.21, 0, (rng() - 0.5) * 0.21)
            qLean.setFromEuler(eul)
            dummy.position.set(bx, terrainHeightAt(bx, bz) - 0.02, bz)
            dummy.quaternion.copy(qAlign).multiply(qYaw).multiply(qLean)
            dummy.scale.set(T.w0 + rng() * (T.w1 - T.w0), T.h0 + rng() * (T.h1 - T.h0), T.w0 + rng() * (T.w1 - T.w0))
            dummy.updateMatrix()
            perVariant[vi].push(dummy.matrix.clone())
          }
        })
        const grassGroup = new THREE.Group()
        grassGroup.name = 'MeadowTufts'
        let totalBlades = 0
        perVariant.forEach((list, vi) => {
          const im = new THREE.InstancedMesh(bladeGeo, grassMats[vi], Math.max(list.length, 1))
          list.forEach((m, ii) => im.setMatrixAt(ii, m))
          im.count = Math.floor(list.length * thinCompact)
          im.instanceMatrix.needsUpdate = true
          im.castShadow = false
          im.receiveShadow = true
          im.frustumCulled = false
          grassGroup.add(im)
          totalBlades += list.length
          disposables.push(im)
        })
        poc.ground.add(grassGroup)
        disposables.push(bladeGeo, ...grassMats)
        const bushLeafMats = [0x214f28, 0x356f35, 0x4e8f3e].map((c) => {
          const mat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0 })
          trackNightLift(mat, 1.1)
          return mat
        })
        const stemMat = new THREE.MeshStandardMaterial({ color: 0x5b4232, roughness: 0.95, metalness: 0 })
        const cubeGeo = new THREE.BoxGeometry(1, 1, 1)
        const leafMats4 = [[], [], []]
        const stemMats4 = []
        const bushPerTree = [0, 0, 0, 0]
        let bushCount = 0
        let bushTopY = -Infinity
        const bushSizes = [[0.35, 0.65], [0.65, 1.0], [1.0, 1.4]]
        const bushSlots = []
        treeXZ.forEach(([tx, tz], ti) => {
          for (let k = 0; k < 12; k++) {
            const a = rng() * Math.PI * 2
            const r = 2 + rng() * 1.5
            bushSlots.push([tx + Math.cos(a) * r, tz + Math.sin(a) * r, ti])
          }
        })
        for (let k = 0; k < 90; k++) {
          const x = -45 + rng() * 90
          const z = -40 + rng() * 52
          if (Math.abs(x) < 7 && Math.abs(z) < 5) continue
          if (patch(x, z) < 0.58) continue
          bushSlots.push([x, z, -1])
        }
        for (let k = 0; k < 24; k++) {
          const a = rng() * Math.PI * 2
          const r = 38 + rng() * 14
          const x = Math.cos(a) * r
          const z = -Math.abs(Math.sin(a) * r) - 8
          if (Math.abs(x) < 7 && Math.abs(z) < 5) continue
          bushSlots.push([x, z, -1])
        }
        const placedBush = []
        bushSlots.forEach(([x, z, ti]) => {
          for (const q of placedBush) {
            const ddx = x - q[0]
            const ddz = z - q[1]
            if (ddx * ddx + ddz * ddz < 6.25) return
          }
          placedBush.push([x, z])
          const sr = rng()
          const si = sr < 0.5 ? 0 : sr < 0.9 ? 1 : 2
          const S = bushSizes[si][0] + rng() * (bushSizes[si][1] - bushSizes[si][0])
          const gy = terrainHeightAt(x, z) - 0.02
          const cr = rng()
          const li = cr < 0.45 ? 0 : cr < 0.9 ? 1 : 2
            dummy.position.set(x, gy + 0.12 * S, z)
            dummy.quaternion.setFromAxisAngle(upVec, rng() * Math.PI * 2)
            dummy.scale.set(0.09 * S, 0.28 * S, 0.09 * S)
            dummy.updateMatrix()
            stemMats4.push(dummy.matrix.clone())
            const spread = 0.8 + rng() * 0.6
            const lift = 0.8 + rng() * 0.5
            const leaves = 5 + Math.floor(rng() * 10)
            for (let L = 0; L < leaves; L++) {
              const la = rng() * Math.PI * 2
              const lr = Math.sqrt(rng()) * 0.32 * S * spread
              const ly = (0.22 + rng() * 0.45) * S * lift
              const ls = (0.15 + rng() * 0.25) * S
              dummy.position.set(x + Math.cos(la) * lr, gy + ly, z + Math.sin(la) * lr)
              dummy.quaternion.setFromAxisAngle(upVec, (rng() - 0.5) * 0.35)
              dummy.scale.set(ls * (0.8 + rng() * 0.5), ls * (0.7 + rng() * 0.5), ls * (0.8 + rng() * 0.5))
              dummy.updateMatrix()
              leafMats4[li].push(dummy.matrix.clone())
              const top = gy + ly + ls / 2
              if (top > bushTopY) bushTopY = top
            }
            bushCount++
            if (ti >= 0) bushPerTree[ti]++
        })
        const bushGroup = new THREE.Group()
        bushGroup.name = 'MeadowBushes'
        leafMats4.forEach((list, vi) => {
          const im = new THREE.InstancedMesh(cubeGeo, bushLeafMats[vi], Math.max(list.length, 1))
          list.forEach((m, ii) => im.setMatrixAt(ii, m))
          im.count = Math.floor(list.length * thinCompact)
          im.instanceMatrix.needsUpdate = true
          im.castShadow = false
          im.receiveShadow = true
          im.frustumCulled = false
          bushGroup.add(im)
          disposables.push(im)
        })
        {
          const im = new THREE.InstancedMesh(cubeGeo, stemMat, Math.max(stemMats4.length, 1))
          stemMats4.forEach((m, ii) => im.setMatrixAt(ii, m))
          im.count = Math.floor(stemMats4.length * thinCompact)
          im.instanceMatrix.needsUpdate = true
          im.castShadow = false
          im.receiveShadow = true
          im.frustumCulled = false
          bushGroup.add(im)
          disposables.push(im)
        }
        poc.ground.add(bushGroup)
        poc.meadowBushes = bushGroup
        disposables.push(cubeGeo, ...bushLeafMats, stemMat)
        flog('grass clusters=' + kept.length + ' blades=' + totalBlades + ' tiers=[' + tierCount.join(',') + '] yRange=[' + yMM[0].toFixed(2) + ',' + yMM[1].toFixed(2) + '] variants=3')
      }
    }

    let pendingSize = null
    const onFrame = (w, h, force = false) => {
      if (!force && w === qState.lastW && (h === qState.lastH || landingRef?.current.active)) return false
      qState.lastW = w
      qState.lastH = h
      camera.aspect = w / Math.max(h, 1)
      camera.fov = camera.aspect < 1 ? 62 : 45
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)

      if (trans) {
        const s = renderer.getDrawingBufferSize(new THREE.Vector2())
        const rtScale = qState.runtime.transitionScale || 1
        const rw = Math.max(1, Math.round(s.x * rtScale))
        const rh = Math.max(1, Math.round(s.y * rtScale))
        trans.sceneRT.setSize(rw, rh)
        trans.skyRT.setSize(rw, rh)
      }
      applyCompact(w)
      layoutCharacters(w, h)
      return true
    }
    const rerender = () => {
      renderer.render(scene, camera)
    }
    const syncReducedScene = (p) => {
      const value = Math.min(Math.max(p, 0), 1)
      cbRef.current.onArrivalProgress?.(Number(value >= 0.995), heroRevealRef.current)
      applyProgress(value)
      applyRevealVisuals(revealK(value))
      updateOutdoor(0, value, performance.now() / 1000, true)
      lastP = value
      setInstallVisible(false)
      setHeroMounted(value >= 0.94)
      setDebug({ p: value, phase: phaseOf(value) })
      updateSign(performance.now() / 1000, value)
      rerender()
    }
    sceneCommandRef.current = syncReducedScene

    let raf = 0
    let warmupRaf = 0
    let warmupStarted = false
    let displayed = reduced || diveProgressRef.current === 1 ? 1 : 0
    let renderLoop = null
    const parked = () => pauseRef.current && displayed >= 0.9995 && !returningRef.current
    const isGated = () => integratedRef.current && !presentationRef.current && !reduced
    const syncLoop = () => {
      cancelAnimationFrame(raf)
      raf = 0
      const paused = parked()
      const gated = isGated()
      if (paused || gated || document.hidden) charactersPresented = false
      cbRef.current.onBackdropPaused?.(paused)
      mount.dataset.renderState = paused ? 'paused' : gated ? 'gated' : document.hidden ? 'hidden' : reduced ? 'static' : 'running'
      if (!cancelled && !paused && !gated && !document.hidden && renderLoop) raf = requestAnimationFrame(renderLoop)
    }
    loopControlRef.current = syncLoop
    startGatedWarmup = () => {
      if (cancelled || readiness.healthy || warmupStarted || !isGated()) return
      warmupStarted = true
      const step = () => {
        warmupRaf = 0
        if (cancelled || readiness.healthy) return
        const now = performance.now()
        applyProgress(displayed)
        cbRef.current.onArrivalProgress?.(arrivalProgress(displayed), heroRevealRef.current)
        applyRevealVisuals(revealK(displayed))
        updateOutdoor(0, displayed, now / 1000, false)
        updateSign(now / 1000, displayed)
        lastP = displayed
        renderFrame(displayed, now / 1000)
        readiness.frames = Math.max(readiness.frames + 1, 3)
        readiness.postFrames += 1
        if (readiness.postFrames === 1) {
          emit(0.96)
          warmupRaf = requestAnimationFrame(step)
        } else {
          maybeHealthy()
        }
      }
      warmupRaf = requestAnimationFrame(step)
    }
    const markHealthy = () => {
      if (cancelled) return
      readiness.frames += 1
      if (readiness.settled >= readiness.total) {
        readiness.postFrames += 1
        if (!readiness.healthy && readiness.postFrames === 1) emit(0.96)
      }
      maybeHealthy()
    }

    if (reduced) {
      syncReducedScene(integratedRef.current ? (diveProgressRef.current ?? getSectionProgress().dive) : 1)
      markHealthy()
    } else {
      const target = () => {
        if (integratedRef.current) return diveProgressRef.current ?? getSectionProgress().dive
        const max = document.documentElement.scrollHeight - window.innerHeight
        return max > 0 ? Math.min(Math.max(window.scrollY / max, 0), 1) : 0
      }
      let lastT = performance.now()
      let returnStartedAt = null
      let returnFrom = 0
      let returnDoneSent = false
      const probeActive = probeRef != null
      const probeSize = probeActive ? new THREE.Vector2() : null
      let probeMs = 0
      if (probeActive) renderer.info.autoReset = false
      const tick = () => {
        const now = performance.now()
        qState.frame += 1
        const rawMs = now - lastT
        const dt = Math.min(rawMs / 1000, 0.1)
        lastT = now
        if (probeActive) renderer.info.reset()
        const goal = target()
        if (integratedRef.current && returningRef.current) {
          if (returnStartedAt == null) {
            returnStartedAt = now
            returnFrom = displayed
            returnDoneSent = false
          }
          const t = Math.min((now - returnStartedAt) / 1800, 1)
          const eased = t * t * (3 - 2 * t)
          displayed = returnFrom * (1 - eased)
          if (t >= 1) {
            displayed = 0
            if (!returnDoneSent) {
              returnDoneSent = true
              cbRef.current.onReturnComplete && cbRef.current.onReturnComplete()
            }
          }
        } else if (landingRef?.current.active || landingRef?.current.dive === 1) {
          displayed = landingRef.current.dive
        } else {
          returnStartedAt = null
          returnDoneSent = false
          displayed += (goal - displayed) * (1 - Math.exp(-dt * 6.5))
          if (Math.abs(goal - displayed) < 0.0005) displayed = goal
        }
        applyProgress(displayed)
        cbRef.current.onArrivalProgress?.(arrivalProgress(displayed), heroRevealRef.current)
        applyRevealVisuals(revealK(displayed))
        updateOutdoor(dt, displayed, now / 1000, false)
        updateSign(now / 1000, displayed)
        lastP = displayed
        if (!integratedRef.current && displayed > 0.96) setHeroMounted(true)
        if (pendingSize && !landingRef?.current.active) {
          const { w, h } = pendingSize
          pendingSize = null
          onFrame(w, h)
        }
        renderFrame(displayed, now / 1000)
        markHealthy()
        if (probeActive && probeRef) {
          probeMs = probeMs ? probeMs * 0.95 + rawMs * 0.05 : rawMs
          const pr = probeRef.current || (probeRef.current = { settles: settleLog })
          const info = renderer.info
          pr.calls = info.render.calls
          pr.tris = info.render.triangles
          pr.points = info.render.points
          pr.geos = info.memory.geometries
          pr.texs = info.memory.textures
          pr.ms = probeMs
          pr.mode = qState.mode
          try {
            pr.phase = phaseOf(displayed)
          } catch { /* advisory only */ }
          pr.pr = renderer.getPixelRatio()
          renderer.getDrawingBufferSize(probeSize)
          pr.bufW = Math.round(probeSize.x)
          pr.bufH = Math.round(probeSize.y)
          if (trans) {
            pr.rtW = trans.sceneRT.width
            pr.rtH = trans.sceneRT.height
          } else {
            pr.rtW = 0
            pr.rtH = 0
          }
          pr.shadow = qState.runtime.shadows ? qState.runtime.shadowSize : 0
          pr.ready = `${Math.min(readiness.settled, Math.max(readiness.total, 1))}/${Math.max(readiness.total, 1)}`
          pr.frames = readiness.frames
        }
        if (!integratedRef.current) {
          const phase = phaseOf(displayed)
          if (phase !== qState.lastDebugPhase || now - qState.lastDebugAt >= qState.runtime.debugThrottleMs) {
            qState.lastDebugPhase = phase
            qState.lastDebugAt = now
            setDebug({ p: displayed, phase })
          }
        }
        if (parked() || isGated()) syncLoop()
        else raf = requestAnimationFrame(tick)
      }
      renderLoop = tick
    }

    if (!reduced && qState.mode === 'normal') {
      track(Promise.allSettled([...pendingStarts.keys()]).then(prepareTransition), 'transition')
    } else if (!reduced) {
      track(
        Promise.allSettled([...pendingStarts.keys()]).then(async () => {
          if (cancelled) return
          await renderer.compileAsync(scene, camera)
          if (cancelled) return
          await yieldFrame()
        }),
        'shaders'
      )
    }
    onFrame(mount.clientWidth, mount.clientHeight)
    document.addEventListener('visibilitychange', syncLoop)
    syncLoop()
    maybeHealthy()

    let heightResizeTimer = 0
    const ro = new ResizeObserver((entries) => {
      const rect = entries[entries.length - 1]?.contentRect
      const w = rect ? Math.round(rect.width) : mount.clientWidth
      const h = rect ? Math.round(rect.height) : mount.clientHeight
      if (reduced) {
        if (onFrame(w, h) && !document.hidden) renderer.render(scene, camera)
        return
      }
      const heightOnlyBarShift =
        w === qState.lastW && h !== qState.lastH && Math.abs(h - qState.lastH) < 180
      if (heightOnlyBarShift) {
        clearTimeout(heightResizeTimer)
        heightResizeTimer = setTimeout(() => {
          pendingSize = { w: mount.clientWidth, h: mount.clientHeight }
        }, 150)
      } else {
        clearTimeout(heightResizeTimer)
        pendingSize = { w, h }
      }
    })
    ro.observe(mount)

    return () => {
      cancelled = true
      clearTimeout(heightResizeTimer)
      cancelAnimationFrame(raf)
      cancelAnimationFrame(warmupRaf)
      startGatedWarmup = null
      sceneCommandRef.current = null
      runtimeApplyRef.current = null
      loopControlRef.current = null
      document.removeEventListener('visibilitychange', syncLoop)
      cbRef.current.onBackdropPaused?.(false)
      ro.disconnect()
      charRigs.forEach((c) => { c.mixer.stopAllAction(); c.mixer.uncacheRoot(c.root) })
      unsubscribeWorld?.()
      const owned = new Set(disposables)
      scene.traverse((n) => {
        if (n.geometry) owned.add(n.geometry)
        if (n.isInstancedMesh) owned.add(n)
        for (const material of n.material ? [].concat(n.material) : []) {
          owned.add(material)
          for (const value of Object.values(material)) if (value?.isTexture) owned.add(value)
          const lookup = renderer.properties.get(material).uniforms?.dfgLUT?.value
          if (lookup && renderer.properties.has(lookup)) owned.add(lookup)
        }
      })
      owned.forEach((resource) => resource.dispose?.())
      renderer.dispose()
      renderer.forceContextLoss()
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement)
      }
    }
  }, [])

  useEffect(() => {
    if (runtimeApplyRef.current) runtimeApplyRef.current(qualityMode)
  }, [qualityMode])

  const revealed = integratedRef.current
    ? (returningToP0 ? false : diveProgress != null ? diveProgress >= 0.94 : dive94)
    : debug.p >= 0.94
  const rp = smooth(Math.min(Math.max((debug.p - 0.94) / 0.06, 0), 1))

  useLayoutEffect(() => {
    if (heroRevealRef.current) heroRevealRef.current.inert = !revealed
  }, [revealed])

  if (integratedRef.current) {
    return (
      <>
        <div
          id="portfolio-dive"
          className="portfolio-dive-spacer"
          style={introComplete || magneticLanding ? { height: 0 } : undefined}
        >
          <div
            ref={mountRef}
            aria-hidden="true"
            className="webgl-backdrop"
            style={{ ...backdropStyle, position: 'fixed', inset: 0, zIndex: -1, overflow: 'hidden', background: '#06121f' }}
          />
        </div>
        <div
          ref={heroRevealRef}
          className="hero-reveal"
          style={{
            position: introComplete ? 'relative' : 'fixed',
            inset: introComplete ? undefined : 0,
            zIndex: 10,
            pointerEvents: revealed ? 'auto' : 'none',
          }}
        >
          {children}
        </div>
      </>
    )
  }

  return (
    <div style={{ position: 'relative', height: '500vh' }}>
      <div
        ref={mountRef}
        aria-hidden="true"
        style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#06121f' }}
      />
      {heroMounted && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 1,
              pointerEvents: 'none',
              opacity: rp,
              background:
                'linear-gradient(to bottom, rgba(4,12,20,0.30), rgba(4,12,20,0.52))',
            }}
          />
          <div
            className="aqua-root"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              opacity: rp,
              transform: `scale(${(0.94 + 0.06 * rp).toFixed(3)}) translateY(${((1 - rp) * 12).toFixed(1)}px)`,
              pointerEvents: debug.p >= 0.995 ? 'auto' : 'none',
            }}
          >
            <Hero />
          </div>
        </>
      )}
      <div
        role="status"
        style={{
          position: 'fixed',
          top: 12,
          left: 12,
          zIndex: 10,
          fontFamily: 'monospace',
          fontSize: 12,
          letterSpacing: '0.08em',
          color: '#cfe6f5',
          background: 'rgba(4,12,20,0.65)',
          border: '1px solid rgba(160,200,235,0.25)',
          borderRadius: 8,
          padding: '6px 10px',
          pointerEvents: 'none',
        }}
      >
        Dive {debug.p.toFixed(2)} · {debug.phase}
      </div>
    </div>
  )
})
