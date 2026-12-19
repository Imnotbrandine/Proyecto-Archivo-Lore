/* =====================================================================
   9B-GL. MOTOR WEBGL 2 NATIVO PARA MAPAS 2D/3D [v.2.4]
   Sin dependencias externas.
   - Escala 2 [Planeta]: horneado en GPU a FBO 2048x1024 [albedo, normal 3D
     libre de coordenadas sin costuras, nubes] con mipmaps trilineales por
     hardware y textureLod analítico -> CERO Z-fighting, CERO popping al
     ampliar/desampliar y fluidez máxima en 3D Globo y 2D Cenital.
   - Escala 1 [Galaxia]: nebulosa volumétrica, estrellas 3D y esferas
     raytrazadas con gradientes 3D sin costuras y anillos 3D.
   - Escala 3 [Ciudad]: maqueta arquitectónica 3D en GPU.
   ===================================================================== */
(() => {
  const WORLD_HALF = 460.0;
  const BAKE_W = 2048;
  const BAKE_H = 1024;

  /* ---------- Ruido 3D determinista de octavas fijas [100 % invariante al zoom] ---------- */
  const GLSL_CORE_NOISE = `
float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise3(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash31(i);
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));
  return mix(
    mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
    mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
    f.z
  );
}

float fbm3Fixed(vec3 p, int octs) {
  float v = 0.0;
  float a = 0.5;
  float norm = 0.0;
  const mat3 rot = mat3(
     0.80,  0.60,  0.00,
    -0.60,  0.80,  0.00,
     0.00,  0.00,  1.00
  );
  for (int i = 0; i < 6; i++) {
    if (i >= octs) break;
    v += a * vnoise3(p);
    norm += a;
    p = rot * p * 2.03 + vec3(3.7, 5.3, 2.9);
    a *= 0.5;
  }
  return v / max(norm, 0.0001);
}

float ridged3Fixed(vec3 p, int octs) {
  float v = 0.0;
  float a = 0.54;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= octs) break;
    float n = 1.0 - abs(vnoise3(p) * 2.0 - 1.0);
    v += a * n * n;
    norm += a;
    p = p * 2.11 + vec3(2.3, 4.1, 1.7);
    a *= 0.48;
  }
  return v / max(norm, 0.0001);
}

vec3 seedOffset(float seed) {
  float s = mod(seed, 9999.0);
  return vec3(
    fract(sin(s * 12.9898) * 43758.5453) * 16.0 - 8.0,
    fract(sin(s * 78.2330) * 23421.6312) * 16.0 - 8.0,
    fract(sin(s * 45.1640) * 31987.1234) * 16.0 - 8.0
  );
}
`;

  /* ---------- Modelo Planetario de 8 Biomas + Anillos 3D con Sombras Mutuas ---------- */
  const GLSL_PLANET_MODEL = `
${GLSL_CORE_NOISE}

// palIdx:
// 0 = terrestrial | 1 = desert | 2 = lava | 3 = gas
// 4 = ice_giant   | 5 = ice    | 6 = ocean | 7 = toxic

void getAtmoAndRingTint(int palIdx, out vec3 cAtmo, out vec3 cRingAuto) {
  if (palIdx == 1) {
    cAtmo = vec3(0.95, 0.66, 0.38);
    cRingAuto = vec3(0.88, 0.72, 0.54);
  } else if (palIdx == 2) {
    cAtmo = vec3(0.98, 0.38, 0.14);
    cRingAuto = vec3(0.76, 0.44, 0.32);
  } else if (palIdx == 3) {
    cAtmo = vec3(0.94, 0.78, 0.56);
    cRingAuto = vec3(0.92, 0.84, 0.68);
  } else if (palIdx == 4) {
    cAtmo = vec3(0.32, 0.74, 1.00);
    cRingAuto = vec3(0.70, 0.86, 0.98);
  } else if (palIdx == 5) {
    cAtmo = vec3(0.56, 0.84, 1.00);
    cRingAuto = vec3(0.82, 0.92, 1.00);
  } else if (palIdx == 6) {
    cAtmo = vec3(0.26, 0.72, 1.00);
    cRingAuto = vec3(0.76, 0.88, 0.96);
  } else if (palIdx == 7) {
    cAtmo = vec3(0.46, 0.94, 0.50);
    cRingAuto = vec3(0.68, 0.84, 0.64);
  } else {
    cAtmo = vec3(0.36, 0.68, 1.00);
    cRingAuto = vec3(0.86, 0.84, 0.78);
  }
}

float evalRockyHeight(vec3 qw, int palIdx, int octs) {
  float base = fbm3Fixed(qw, octs);
  float ridge = ridged3Fixed(qw * 1.42 + vec3(1.9, -2.3, 0.8), 3);
  if (palIdx == 1) {
    float dunes = 0.5 + 0.5 * sin(qw.x * 9.5 + qw.z * 5.2 + base * 6.5);
    float mesa = smoothstep(0.52, 0.72, base);
    return clamp(mix(base * 0.82 + dunes * 0.14, 0.62 + ridge * 0.36, mesa), 0.0, 1.0);
  }
  if (palIdx == 2) {
    float cracks = ridged3Fixed(qw * 1.85 + vec3(4.2, 1.1, 3.3), 3);
    float crust = base * 0.75 + 0.25 * (1.0 - cracks * cracks);
    return clamp(mix(crust, crust * 0.55 + ridge * 0.50, 0.35), 0.0, 1.0);
  }
  if (palIdx == 5) {
    float fracLine = ridged3Fixed(qw * 2.10, 3);
    return clamp(base * 0.76 + fracLine * 0.28, 0.0, 1.0);
  }
  return clamp(mix(base, base * 0.70 + ridge * 0.48, smoothstep(0.40, 0.76, base)), 0.0, 1.0);
}

// Gradiente 3D simétrico proyectado al plano tangente: CERO singularidades en polos ni en sp.z = 0
vec3 computeSphereNormalFromHeight(vec3 sp, vec3 qw, float rough, float relief, float isWater, int palIdx, int octs, float eps) {
  if (isWater > 0.88) return sp;
  float d = eps * rough;
  float hx = (evalRockyHeight(qw + vec3(d, 0.0, 0.0), palIdx, octs) - evalRockyHeight(qw - vec3(d, 0.0, 0.0), palIdx, octs)) / (2.0 * eps);
  float hy = (evalRockyHeight(qw + vec3(0.0, d, 0.0), palIdx, octs) - evalRockyHeight(qw - vec3(0.0, d, 0.0), palIdx, octs)) / (2.0 * eps);
  float hz = (evalRockyHeight(qw + vec3(0.0, 0.0, d), palIdx, octs) - evalRockyHeight(qw - vec3(0.0, 0.0, d), palIdx, octs)) / (2.0 * eps);
  vec3 g = vec3(hx, hy, hz);
  vec3 gTan = g - sp * dot(g, sp);
  float strength = (1.0 - isWater * 0.90) * 0.14 * relief;
  return normalize(sp - gTan * strength);
}

vec3 evalGasGiantColor(vec3 sp, float seed, float rough, int palIdx, int octs, out float stormBump) {
  vec3 off = seedOffset(seed);
  float lat = sp.y;
  float lon = atan(sp.x, sp.z);
  vec3 flowP = vec3(sp.x * 1.8, sp.y * 5.2, sp.z * 1.8) + off * 0.35;
  float turb = fbm3Fixed(flowP * (0.75 + rough * 0.25), octs) - 0.5;
  float fine = fbm3Fixed(flowP * 2.2 + vec3(turb * 2.4, turb * 1.3, 0.0), max(3, octs - 1)) - 0.5;

  float bandCoord = lat * (palIdx == 3 ? 8.5 : 5.2) + turb * (palIdx == 3 ? 1.55 : 0.85) + fine * 0.45;
  float b1 = 0.5 + 0.5 * sin(bandCoord * 3.14159);
  float b2 = 0.5 + 0.5 * cos(bandCoord * 6.28318 + 1.1);

  vec3 col;
  if (palIdx == 3) {
    vec3 cCream = vec3(0.93, 0.86, 0.74);
    vec3 cOchre = vec3(0.82, 0.61, 0.40);
    vec3 cRust  = vec3(0.64, 0.35, 0.22);
    vec3 cDark  = vec3(0.36, 0.22, 0.17);
    col = mix(cOchre, cCream, smoothstep(0.25, 0.78, b1));
    col = mix(col, cRust, smoothstep(0.55, 0.92, b2) * 0.65);
    col = mix(col, cDark, smoothstep(0.68, 0.96, abs(lat)) * 0.52);

    float sLon = fract(sin(seed * 0.37) * 43758.5) * 6.28318 - 3.14159;
    float sLat = (fract(sin(seed * 0.91) * 19341.2) - 0.5) * 0.7;
    float dLon = mod(lon - sLon + 3.14159, 6.28318) - 3.14159;
    vec2 stormD = vec2(dLon * 2.1, (lat - sLat) * 4.4);
    float rStorm = length(stormD);
    float stormMask = smoothstep(0.42, 0.08, rStorm);
    float swirl = fbm3Fixed(vec3(stormD * 4.0, seed * 0.01) + vec3(rStorm * 4.0, 0.0, 0.0), 4);
    vec3 stormCol = mix(vec3(0.86, 0.32, 0.18), vec3(0.96, 0.64, 0.42), swirl);
    col = mix(col, stormCol, stormMask * 0.85);
    stormBump = fine * 0.25 + stormMask * 0.35;
  } else {
    vec3 cDeep  = vec3(0.08, 0.24, 0.58);
    vec3 cMid   = vec3(0.16, 0.48, 0.78);
    vec3 cCyan  = vec3(0.42, 0.80, 0.92);
    vec3 cWhite = vec3(0.88, 0.96, 1.00);
    col = mix(cDeep, cMid, smoothstep(0.20, 0.80, b1));
    col = mix(col, cCyan, smoothstep(0.45, 0.90, b2) * 0.62);
    float cirrus = smoothstep(0.60, 0.84, fbm3Fixed(vec3(sp.x * 2.5, sp.y * 10.0, sp.z * 2.5) + off * 0.4, 4));
    col = mix(col, cWhite, cirrus * 0.45);
    stormBump = fine * 0.16 + cirrus * 0.18;
  }
  return col;
}

vec3 shadeRockyBiome(float h, float sea, float latAbs, int palIdx, out float isWater, out float emissive) {
  emissive = 0.0;
  isWater = 0.0;

  if (palIdx == 1) { // desert
    float drySea = sea * 0.52;
    if (h < drySea) {
      float wt = clamp(h / max(0.05, drySea), 0.0, 1.0);
      isWater = wt < 0.35 ? 0.55 : 0.0;
      return mix(vec3(0.24, 0.38, 0.44), vec3(0.82, 0.74, 0.58), smoothstep(0.20, 0.92, wt));
    }
    float lt = clamp((h - drySea) / max(0.05, 1.0 - drySea), 0.0, 1.0);
    vec3 col = mix(vec3(0.88, 0.69, 0.42), vec3(0.78, 0.48, 0.26), smoothstep(0.15, 0.52, lt));
    col = mix(col, vec3(0.56, 0.26, 0.16), smoothstep(0.50, 0.78, lt));
    col = mix(col, vec3(0.86, 0.72, 0.56), smoothstep(0.82, 0.96, lt));
    return col;
  }

  if (palIdx == 2) { // lava
    if (h < sea) {
      isWater = 0.45;
      float wt = clamp(h / max(0.05, sea), 0.0, 1.0);
      vec3 lavaCol = mix(vec3(1.00, 0.86, 0.28), vec3(0.96, 0.24, 0.04), smoothstep(0.15, 0.88, wt));
      lavaCol = mix(lavaCol, vec3(0.32, 0.06, 0.04), smoothstep(0.82, 1.00, wt));
      emissive = mix(1.00, 0.22, smoothstep(0.25, 0.96, wt));
      return lavaCol;
    }
    float lt = clamp((h - sea) / max(0.05, 1.0 - sea), 0.0, 1.0);
    vec3 col = mix(vec3(0.15, 0.11, 0.12), vec3(0.24, 0.20, 0.22), smoothstep(0.05, 0.55, lt));
    col = mix(col, vec3(0.40, 0.32, 0.30), smoothstep(0.55, 0.85, lt));
    float caldera = smoothstep(0.84, 0.96, lt);
    col = mix(col, vec3(1.00, 0.44, 0.10), caldera);
    emissive = caldera * 0.92;
    return col;
  }

  if (palIdx == 5) { // ice
    if (h < sea) {
      isWater = 0.85;
      float wt = clamp(h / max(0.05, sea), 0.0, 1.0);
      return mix(vec3(0.06, 0.16, 0.34), vec3(0.32, 0.58, 0.78), smoothstep(0.20, 0.95, wt));
    }
    float lt = clamp((h - sea) / max(0.05, 1.0 - sea), 0.0, 1.0);
    vec3 col = mix(vec3(0.58, 0.78, 0.90), vec3(0.82, 0.92, 0.98), smoothstep(0.08, 0.45, lt));
    col = mix(col, vec3(0.54, 0.66, 0.80), smoothstep(0.55, 0.80, lt));
    col = mix(col, vec3(0.96, 0.99, 1.00), smoothstep(0.80, 0.95, lt));
    return col;
  }

  if (palIdx == 6) { // ocean
    float ocSea = clamp(sea + 0.14, 0.35, 0.82);
    if (h < ocSea) {
      isWater = 1.0;
      float wt = clamp(h / max(0.05, ocSea), 0.0, 1.0);
      vec3 col = mix(vec3(0.02, 0.09, 0.26), vec3(0.06, 0.34, 0.58), smoothstep(0.25, 0.85, wt));
      col = mix(col, vec3(0.14, 0.68, 0.72), smoothstep(0.86, 0.99, wt));
      return col;
    }
    float lt = clamp((h - ocSea) / max(0.05, 1.0 - ocSea), 0.0, 1.0);
    vec3 col = mix(vec3(0.82, 0.76, 0.56), vec3(0.18, 0.50, 0.30), smoothstep(0.05, 0.25, lt));
    col = mix(col, vec3(0.38, 0.38, 0.36), smoothstep(0.55, 0.92, lt));
    return col;
  }

  if (palIdx == 7) { // toxic
    if (h < sea) {
      isWater = 0.90;
      float wt = clamp(h / max(0.05, sea), 0.0, 1.0);
      emissive = smoothstep(0.65, 1.00, wt) * 0.28;
      return mix(vec3(0.06, 0.16, 0.09), vec3(0.24, 0.62, 0.24), smoothstep(0.18, 0.95, wt));
    }
    float lt = clamp((h - sea) / max(0.05, 1.0 - sea), 0.0, 1.0);
    vec3 col = mix(vec3(0.38, 0.52, 0.24), vec3(0.22, 0.30, 0.26), smoothstep(0.05, 0.28, lt));
    col = mix(col, vec3(0.36, 0.24, 0.48), smoothstep(0.32, 0.68, lt));
    col = mix(col, vec3(0.76, 0.68, 0.88), smoothstep(0.76, 0.95, lt));
    return col;
  }

  // 0 = terrestrial
  if (h < sea) {
    isWater = 1.0;
    float wt = clamp(h / max(0.05, sea), 0.0, 1.0);
    return mix(vec3(0.03, 0.10, 0.26), vec3(0.09, 0.36, 0.58), smoothstep(0.18, 0.96, wt));
  }
  float lt = clamp((h - sea) / max(0.05, 1.0 - sea), 0.0, 1.0);
  vec3 col = mix(vec3(0.78, 0.71, 0.50), vec3(0.19, 0.47, 0.26), smoothstep(0.02, 0.10, lt));
  col = mix(col, vec3(0.15, 0.34, 0.22), smoothstep(0.26, 0.54, lt));
  col = mix(col, vec3(0.46, 0.42, 0.38), smoothstep(0.56, 0.79, lt));
  col = mix(col, vec3(0.93, 0.96, 0.99), smoothstep(0.80, 0.94, lt));
  float iceCap = smoothstep(0.76, 0.92, latAbs + lt * 0.12);
  col = mix(col, vec3(0.91, 0.95, 0.99), iceCap * 0.86);
  return col;
}

void evalRingAppearance(float rr, float rIn, float rOut, float angle, float seed, float density, vec3 tint, out vec3 col, out float alpha) {
  float rn = clamp((rr - rIn) / max(0.05, rOut - rIn), 0.0, 1.0);
  float div1 = smoothstep(0.025, 0.055, abs(rn - 0.56));
  float div2 = smoothstep(0.012, 0.030, abs(rn - 0.82));
  float edgeFade = smoothstep(0.0, 0.09, rn) * smoothstep(1.0, 0.86, rn);

  float fineBands = 0.5 + 0.5 * sin(rn * 54.0 + seed * 0.17);
  float medBands  = 0.5 + 0.5 * cos(rn * 19.0 - 0.9 + seed * 0.07);
  float broadBand = 0.55 + 0.45 * sin(rn * 7.5 + 0.4);
  float grain = 0.86 + 0.14 * sin(angle * 18.0 + rn * 28.0);

  float rawA = edgeFade * div1 * div2 * (0.20 + 0.58 * broadBand * (0.45 + 0.55 * fineBands * medBands)) * grain * density;
  alpha = clamp(rawA, 0.0, 0.92);
  vec3 innerTint = mix(tint, vec3(0.96, 0.92, 0.86), 0.32);
  vec3 outerTint = mix(tint, vec3(0.68, 0.74, 0.84), 0.35);
  col = mix(innerTint, outerTint, rn) * (0.78 + 0.30 * fineBands);
}
`;

  const FULLSCREEN_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

  /* ---------- 1. Shader Escala 1: Fondo Galáctico Volumétrico ---------- */
  const GALAXY_BG_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform vec2 uCamPos;
uniform float uZoom;
uniform float uPitch;
uniform float uYaw;
uniform float uSeed;
uniform int uShape;
uniform float uArms;
uniform float uTime;
uniform sampler2D uBgTex;
uniform float uHasBg;
uniform float uBgOpacity;
${GLSL_CORE_NOISE}

float starLayer(vec2 uv, float scale, float seedOff) {
  vec2 gv = uv * scale;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  float rnd = hash31(vec3(id, seedOff));
  if (rnd < 0.955) return 0.0;
  vec2 off = vec2(hash31(vec3(id, seedOff + 7.1)), hash31(vec3(id, seedOff + 19.3))) - 0.5;
  float d = length(f - off * 0.65);
  float br = smoothstep(0.18, 0.0, d);
  return br * br * (0.4 + 0.6 * fract(rnd * 97.3));
}

void main() {
  vec2 screen = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  vec2 skyUv = (screen - uRes * 0.5) / min(uRes.x, uRes.y) + vec2(uYaw * 0.16, uPitch * 0.14);
  vec3 col = mix(vec3(0.024, 0.020, 0.052), vec3(0.052, 0.044, 0.102), smoothstep(0.0, 1.0, vUv.y));
  float s1 = starLayer(skyUv, 14.0, uSeed * 0.01 + 1.0);
  float s2 = starLayer(skyUv + 0.37, 26.0, uSeed * 0.01 + 5.0);
  col += vec3(0.78, 0.85, 1.0) * s1 * 0.72 + vec3(1.0, 0.90, 0.80) * s2 * 0.45;

  float u = (screen.x - uRes.x * 0.5) / max(0.0001, uZoom);
  float v = (screen.y - uRes.y * 0.5) / max(0.0001, uZoom);
  float cp = cos(uPitch);
  float sp = sin(uPitch);
  float den = 1400.0 * cp + v * sp * sp;
  if (den > 8.0) {
    float ry = (v * 1400.0) / den;
    float zEff = 1400.0 - sp * sp * ry;
    if (zEff > 140.0) {
      float rx = u * (zEff / 1400.0);
      float cy = cos(uYaw);
      float sy = sin(uYaw);
      vec2 w = uCamPos + vec2(rx * cy + ry * sy, -rx * sy + ry * cy);

      if (uHasBg > 0.5 && abs(w.x) <= 460.0 && abs(w.y) <= 460.0) {
        vec2 buv = (w + 460.0) / 920.0;
        vec4 texel = texture(uBgTex, buv);
        col = mix(col, texel.rgb, texel.a * uBgOpacity);
      }

      float r = length(w);
      float rn = r / 440.0;
      float ang = atan(w.y, w.x);
      vec3 off = seedOffset(uSeed);
      float nFine = fbm3Fixed(vec3(w * 0.0095, 1.2) + off * 0.3, 4);
      float nCloud = fbm3Fixed(vec3(w * 0.0045, 3.7) + off * 0.2, 3);

      float density = 0.0;
      if (uShape == 2) {
        float ringBand = exp(-pow((rn - 0.58) / 0.21, 2.0));
        float core = exp(-rn * rn * 18.0) * 0.55;
        density = ringBand * (0.45 + 0.95 * nFine) + core;
      } else if (uShape == 3) {
        float blob = exp(-rn * rn * 2.4);
        density = blob * (0.35 + 1.15 * nFine * nCloud * 1.6);
      } else {
        float swirl = (uShape == 1 ? 2.15 : 2.95) * rn;
        float barMask = uShape == 1 ? exp(-pow(w.y / 52.0, 2.0)) * smoothstep(0.42, 0.12, rn) : 0.0;
        float armPhase = cos(ang * uArms - swirl * uArms + nCloud * 1.45);
        float armRidge = pow(max(0.0, armPhase * 0.5 + 0.5), 2.4);
        float radialEnv = exp(-rn * rn * 2.2) * smoothstep(1.18, 0.22, rn);
        float core = exp(-rn * rn * 16.0);
        density = radialEnv * (0.18 + 0.95 * armRidge * (0.55 + 0.75 * nFine)) + core * 0.95 + barMask * 0.65;
      }

      vec3 cCore = vec3(1.00, 0.90, 0.74);
      vec3 cInner = vec3(0.56, 0.48, 0.96);
      vec3 cOuter = vec3(0.22, 0.68, 0.96);
      vec3 cDust = vec3(0.86, 0.34, 0.62);

      vec3 neb = mix(cInner, cOuter, smoothstep(0.18, 0.82, rn));
      neb = mix(neb, cDust, smoothstep(0.50, 0.82, nCloud) * 0.45);
      neb = mix(cCore, neb, smoothstep(0.04, 0.34, rn));

      float dustLane = smoothstep(0.58, 0.85, fbm3Fixed(vec3(w * 0.015, 7.2) + off * 0.35, 3)) * smoothstep(0.85, 0.15, rn);
      col += neb * density * (0.52 - dustLane * 0.22);
      col += cCore * exp(-rn * rn * 38.0) * 0.55;

      float ringDist = abs(fract(r / 110.0 + 0.5) - 0.5) * 110.0;
      float ringLine = smoothstep(1.5 / max(0.35, uZoom), 0.0, ringDist) * smoothstep(465.0, 420.0, r);
      float spokeAng = abs(fract((ang / 3.14159265) * 4.0 + 0.5) - 0.5) * r * 0.39;
      float spokeLine = smoothstep(1.3 / max(0.35, uZoom), 0.0, spokeAng) * smoothstep(460.0, 410.0, r) * smoothstep(15.0, 40.0, r);
      col += vec3(0.48, 0.42, 0.94) * max(ringLine, spokeLine) * 0.14;
    }
  }

  float vig = smoothstep(1.15, 0.25, length(vUv - 0.5));
  col *= (0.82 + 0.18 * vig);
  fragColor = vec4(col, 1.0);
}
`;

  /* ---------- 2. Shader Escala 1: Estrellas 3D GPU ---------- */
  const GALAXY_STARS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aColor;
layout(location = 2) in float aSize;
layout(location = 3) in float aAlpha;

uniform vec2 uRes;
uniform vec2 uCamPos;
uniform float uZoom;
uniform float uPitch;
uniform float uYaw;
uniform float uDpr;

out vec3 vColor;
out float vAlpha;

void main() {
  vec2 d = aPos.xy - uCamPos;
  float cy = cos(uYaw);
  float sy = sin(uYaw);
  float rx = d.x * cy - d.y * sy;
  float ry = d.x * sy + d.y * cy;
  float rz = aPos.z;
  float cp = cos(uPitch);
  float sp = sin(uPitch);
  float depth = -ry * sp - rz * cp;
  float wClip = 1400.0 + sp * depth;
  if (wClip < 120.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  float xClip = rx * uZoom * 1400.0 / (uRes.x * 0.5);
  float yClip = -(ry * cp - rz * sp) * uZoom * 1400.0 / (uRes.y * 0.5);
  float zClip = clamp(depth / 1800.0, -0.98, 0.98) * wClip;
  gl_Position = vec4(xClip, yClip, zClip, wClip);
  float ps = 1400.0 / wClip;
  gl_PointSize = clamp(aSize * clamp(uZoom * ps, 0.45, 2.2) * uDpr * 2.2, 1.5, 16.0);
  vColor = aColor;
  vAlpha = aAlpha;
}
`;

  const GALAXY_STARS_FS = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
out vec4 fragColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float core = exp(-r * r * 7.5);
  float halo = exp(-r * r * 2.2) * 0.45;
  fragColor = vec4(vColor * (1.0 + core * 0.6), clamp((core + halo) * vAlpha, 0.0, 1.0));
}
`;

  /* ---------- 3. Shader Escala 1: Esferas 3D Raytrazadas con Gradiente 3D Sin Costuras ---------- */
  const SPHERE_BILLBOARD_VS = `#version 300 es
precision highp float;
const vec2 QUAD[6] = vec2[6](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(1.0, 1.0),
  vec2(-1.0, -1.0), vec2(1.0, 1.0), vec2(-1.0, 1.0)
);
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uRadiusPx;
out vec2 vLocal;
void main() {
  vec2 q = QUAD[gl_VertexID];
  float pad = 2.95;
  vLocal = q * pad;
  vec2 px = uCenter + q * uRadiusPx * pad;
  vec2 ndc = vec2((px.x / uRes.x) * 2.0 - 1.0, 1.0 - (px.y / uRes.y) * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

  const SPHERE_BILLBOARD_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
out vec4 fragColor;

uniform int uNodeMode; // 0 = planeta 3D, 1 = estrella 3D, 2 = estación/anomalía
uniform int uPalIdx;
uniform float uSeed;
uniform float uSea;
uniform float uRough;
uniform float uTime;
uniform float uRadiusPx;
uniform float uHasRings;
uniform float uRingTilt;
uniform float uRingSize;
uniform float uHasClouds;
uniform float uSelected;
uniform vec3 uColor;
${GLSL_PLANET_MODEL}

mat3 rotY(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
}

void main() {
  vec2 p = vLocal;
  float dist = length(p);
  vec3 ro = vec3(0.0, 0.0, 4.0);
  vec3 rd = normalize(vec3(p * 0.25, -1.0));
  vec3 L = normalize(vec3(0.74, 0.44, 0.51));
  vec3 cAtmo, cRingAuto;
  getAtmoAndRingTint(uPalIdx, cAtmo, cRingAuto);

  float b = dot(ro, rd);
  float c = dot(ro, ro) - 1.0;
  float disc = b * b - c;
  float sphereT = disc >= 0.0 ? (-b - sqrt(disc)) : 1e9;

  float ringT = -1.0;
  vec3 ringCol = vec3(0.0);
  float ringAlpha = 0.0;
  vec3 ringNorm = normalize(vec3(-sin(uRingTilt), cos(uRingTilt) * 0.92, 0.36));
  float rIn = 1.28;
  float rOut = clamp(uRingSize, 1.65, 2.65);

  if (uHasRings > 0.5 && uNodeMode == 0) {
    float denom = dot(rd, ringNorm);
    if (abs(denom) > 0.001) {
      float t = -dot(ro, ringNorm) / denom;
      if (t > 0.0) {
        vec3 hp = ro + rd * t;
        float rr = length(hp);
        if (rr > rIn && rr < rOut) {
          ringT = t;
          float ang = atan(hp.z, hp.x) + uTime * 0.04;
          vec3 rCol;
          float rA;
          evalRingAppearance(rr, rIn, rOut, ang, uSeed, 0.95, cRingAuto, rCol, rA);
          float projL = dot(hp, L);
          float sh = projL < 0.0 ? smoothstep(0.94, 1.07, length(hp - L * projL)) : 1.0;
          ringCol = rCol * (0.18 + 0.92 * sh);
          ringAlpha = rA;
        }
      }
    }
  }

  vec3 outCol = vec3(0.0);
  float outA = 0.0;

  // 1. Parte trasera del anillo
  if (ringT > 0.0 && (disc < 0.0 || ringT > sphereT)) {
    outCol = ringCol;
    outA = ringAlpha;
  }

  // 2. Halo / corona exterior
  if (uNodeMode == 1) {
    float corona = exp(-max(0.0, dist - 0.86) * 2.5) * 0.80;
    float rays = 0.86 + 0.14 * sin(atan(p.y, p.x) * 6.0 + uTime * 0.5);
    float ca = clamp(corona * rays, 0.0, 1.0);
    outCol = mix(outCol, uColor * 1.25 + vec3(0.24, 0.16, 0.08), ca);
    outA = max(outA, ca);
  } else {
    vec3 haloCol = uNodeMode == 0 ? cAtmo : uColor;
    float halo = exp(-max(0.0, dist - 0.98) * 4.8) * (uSelected > 0.5 ? 0.82 : 0.45);
    outCol += haloCol * halo;
    outA = clamp(outA + halo * 0.80, 0.0, 1.0);
  }

  // 3. Superficie de la esfera 3D
  if (disc >= 0.0) {
    vec3 hp = ro + rd * sphereT;
    vec3 N = normalize(hp);
    vec3 V = normalize(-rd);
    float fres = pow(1.0 - max(0.0, dot(N, V)), 2.9);
    float pxEdge = clamp(1.8 / max(6.0, uRadiusPx), 0.008, 0.14);
    float edgeAA = smoothstep(0.0, pxEdge, sqrt(disc));

    vec3 surfCol;
    if (uNodeMode == 1) {
      vec3 sp = rotY(uTime * 0.10) * N;
      float gran = fbm3Fixed(sp * 4.2 + seedOffset(uSeed) * 0.2, 4);
      float limb = pow(max(0.0, dot(N, V)), 0.45);
      vec3 hot = mix(uColor, vec3(1.0, 0.97, 0.88), 0.54 + gran * 0.36);
      surfCol = hot * (0.65 + 0.55 * limb) + uColor * fres * 0.42;
    } else if (uNodeMode == 2) {
      vec3 sp = rotY(uTime * 0.16) * N;
      float bands = smoothstep(0.42, 0.58, sin(sp.y * 14.0) * 0.5 + 0.5);
      float diff = max(0.0, dot(N, L));
      vec3 H = normalize(L + V);
      float spec = pow(max(0.0, dot(N, H)), 36.0);
      surfCol = mix(vec3(0.16, 0.18, 0.28), uColor, 0.35 + 0.45 * bands) * (0.18 + 0.95 * diff)
              + vec3(0.90, 0.95, 1.00) * spec * 0.70 + uColor * fres * 0.72;
    } else {
      float spinAng = uTime * 0.07 + uSeed * 0.01;
      mat3 R_obj = rotY(spinAng);
      mat3 R_inv = rotY(-spinAng);
      vec3 sp = R_obj * N;
      float macroNdl = dot(N, L);
      float dayMask = smoothstep(-0.18, 0.26, macroNdl);
      vec3 albedo;
      float isWater = 0.0;
      float emissive = 0.0;
      vec3 bumpN = N;

      if (uPalIdx == 3 || uPalIdx == 4) {
        float sb;
        albedo = evalGasGiantColor(sp, uSeed, uRough, uPalIdx, 4, sb);
      } else {
        vec3 off = seedOffset(uSeed);
        vec3 q = sp * uRough + off;
        vec3 warp = vec3(
          fbm3Fixed(q + vec3(1.7, 3.1, 0.9), 3),
          fbm3Fixed(q + vec3(5.2, 1.3, 4.1), 3),
          fbm3Fixed(q + vec3(2.9, 6.2, 7.3), 3)
        ) - 0.5;
        vec3 qw = q + warp * 0.48;
        float h = evalRockyHeight(qw, uPalIdx, 4);
        albedo = shadeRockyBiome(h, uSea, abs(sp.y), uPalIdx, isWater, emissive);
        vec3 objN = computeSphereNormalFromHeight(sp, qw, uRough, 0.85, isWater, uPalIdx, 4, 0.018);
        bumpN = normalize(R_inv * objN);
      }

      float ringSh = 1.0;
      if (uHasRings > 0.5) {
        float dL = dot(L, ringNorm);
        if (abs(dL) > 0.001) {
          float s = -dot(hp, ringNorm) / dL;
          if (s > 0.0) {
            float rr = length(hp + L * s);
            if (rr > rIn && rr < rOut) {
              vec3 dc; float da;
              evalRingAppearance(rr, rIn, rOut, 0.0, uSeed, 0.95, cRingAuto, dc, da);
              ringSh = 1.0 - da * 0.65;
            }
          }
        }
      }

      float ndl = max(0.0, dot(bumpN, L)) * dayMask * ringSh;
      vec3 H = normalize(L + V);
      float spec = isWater * pow(max(0.0, dot(N, H)), 42.0) * 0.65 * dayMask * ringSh;
      surfCol = albedo * (0.10 + 0.98 * ndl) + vec3(0.86, 0.93, 1.0) * spec + albedo * emissive;
      if (uHasClouds > 0.5 && uPalIdx != 3 && uPalIdx != 4) {
        float cl = smoothstep(0.52, 0.77, fbm3Fixed(sp * 3.1 + vec3(uTime * 0.02, 0.0, 2.4) + seedOffset(uSeed + 17.0) * 0.2, 3));
        surfCol = mix(surfCol, vec3(0.95, 0.97, 1.0) * (0.14 + 0.94 * dayMask * ringSh), cl * 0.52);
      }
      surfCol += cAtmo * fres * (0.28 + 0.70 * dayMask);
    }

    outCol = mix(outCol, surfCol, edgeAA);
    outA = max(outA, edgeAA);
  }

  // 4. Parte delantera del anillo
  if (ringT > 0.0 && disc >= 0.0 && ringT < sphereT) {
    outCol = mix(outCol, ringCol, ringAlpha);
    outA = clamp(outA + ringAlpha * (1.0 - outA), 0.0, 1.0);
  }

  if (outA < 0.008) discard;
  fragColor = vec4(outCol, outA);
}
`;

  /* ---------- 4A. Shader de Horneado Planetario en GPU [FBO MRT 2048x1024] ---------- */
  const PLANET_BAKE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 outAlbedo; // rgb = albedo, a = isWater
layout(location = 1) out vec4 outNormal; // rgb = objNormal * 0.5 + 0.5, a = emissive
layout(location = 2) out vec4 outCloud;  // r = cloud density, g = reserved, b = reserved, a = 1.0

uniform float uSeed;
uniform float uSea;
uniform float uRough;
uniform float uRelief;
uniform int uPalIdx;
${GLSL_PLANET_MODEL}

void main() {
  // vUv.y = 0 en el borde inferior del FBO [polo sur], vUv.y = 1 arriba [polo norte]
  // Usamos convención unificada: texV = 1.0 - vUv.y [0 = polo norte, 1 = polo sur]
  float lon = (vUv.x - 0.5) * 6.28318530718;
  float lat = (vUv.y - 0.5) * 3.14159265359;
  float cl = cos(lat);
  vec3 sp = normalize(vec3(cl * sin(lon), sin(lat), cl * cos(lon)));

  vec3 albedo;
  float isWater = 0.0;
  float emissive = 0.0;
  vec3 objN = sp;

  if (uPalIdx == 3 || uPalIdx == 4) {
    float sb;
    albedo = evalGasGiantColor(sp, uSeed, uRough, uPalIdx, 5, sb);
    // Gradiente 3D suave de las bandas para relieve atmosférico sutil
    float e = 0.010;
    float sbx, sby, sbz;
    evalGasGiantColor(normalize(sp + vec3(e, 0.0, 0.0)), uSeed, uRough, uPalIdx, 4, sbx);
    evalGasGiantColor(normalize(sp + vec3(0.0, e, 0.0)), uSeed, uRough, uPalIdx, 4, sby);
    evalGasGiantColor(normalize(sp + vec3(0.0, 0.0, e)), uSeed, uRough, uPalIdx, 4, sbz);
    vec3 g = vec3(sbx - sb, sby - sb, sbz - sb) / e;
    vec3 gTan = g - sp * dot(g, sp);
    objN = normalize(sp - gTan * 0.045);
  } else {
    vec3 off = seedOffset(uSeed);
    vec3 q = sp * uRough + off;
    vec3 warp = vec3(
      fbm3Fixed(q + vec3(1.7, 3.1, 0.9), 3),
      fbm3Fixed(q + vec3(5.2, 1.3, 4.1), 3),
      fbm3Fixed(q + vec3(2.9, 6.2, 7.3), 3)
    ) - 0.5;
    vec3 qw = q + warp * 0.48;
    float h = evalRockyHeight(qw, uPalIdx, 5);
    albedo = shadeRockyBiome(h, uSea, abs(sp.y), uPalIdx, isWater, emissive);
    objN = computeSphereNormalFromHeight(sp, qw, uRough, uRelief, isWater, uPalIdx, 5, 0.0055);
  }

  // Capa de nubes horneada una sola vez [0 coste de ruido por fotograma]
  vec3 cOff = seedOffset(uSeed + 29.0) * 0.25;
  float cld = smoothstep(0.50, 0.78, fbm3Fixed(sp * 3.3 + cOff, 5));

  outAlbedo = vec4(albedo, isWater);
  outNormal = vec4(objN * 0.5 + 0.5, clamp(emissive, 0.0, 1.0));
  outCloud = vec4(cld, cld, cld, 1.0);
}
`;

  /* ---------- 4B. Shader de Visualización del Planeta [Globo 3D + Mapa 2D con Mipmaps] ---------- */
  const PLANET_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uRes;
uniform int uMode;       // 0 = 2D mapa cartográfico, 1 = 3D globo real
uniform vec2 uCamPos;
uniform float uZoom;
uniform float uYaw;
uniform float uTilt;
uniform float uSeed;
uniform int uPalIdx;
uniform float uClouds;
uniform float uRings;
uniform float uRingTilt;
uniform float uRingSize;
uniform float uRingDensity;
uniform vec3 uRingColor;
uniform float uHasRingColor;
uniform float uAtmo;
uniform float uTime;
uniform sampler2D uAlbedoTex;
uniform sampler2D uNormalTex;
uniform sampler2D uCloudTex;
uniform sampler2D uBgTex;
uniform float uHasBg;
uniform float uBgOpacity;
${GLSL_PLANET_MODEL}

vec3 rotateGlobe(vec3 p, float yaw, float tilt) {
  float cy = cos(yaw), sy = sin(yaw);
  vec3 v1 = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  float ct = cos(tilt), st = sin(tilt);
  return vec3(v1.x, v1.y * ct - v1.z * st, v1.y * st + v1.z * ct);
}

vec3 invRotateGlobe(vec3 p, float yaw, float tilt) {
  float ct = cos(tilt), st = sin(tilt);
  vec3 v1 = vec3(p.x, p.y * ct + p.z * st, -p.y * st + p.z * ct);
  float cy = cos(yaw), sy = sin(yaw);
  return vec3(v1.x * cy - v1.z * sy, v1.y, v1.x * sy + v1.z * cy);
}

float starBg(vec2 uv, float scale, float s) {
  vec2 gv = uv * scale;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  float r = hash31(vec3(id, s));
  if (r < 0.962) return 0.0;
  vec2 off = vec2(hash31(vec3(id, s + 3.7)), hash31(vec3(id, s + 9.2))) - 0.5;
  float d = length(f - off * 0.6);
  float b = smoothstep(0.16, 0.0, d);
  return b * b * (0.45 + 0.55 * fract(r * 53.7));
}

void main() {
  vec2 screen = vec2(vUv.x * uRes.x, (1.0 - vUv.y) * uRes.y);
  vec3 cAtmo, cRingAuto;
  getAtmoAndRingTint(uPalIdx, cAtmo, cRingAuto);
  vec3 ringTint = uHasRingColor > 0.5 ? uRingColor : cRingAuto;

  if (uMode == 0) {
    // ===== MODO 2D CARTOGRÁFICO [MUESTREO DIRECTO DEL FBO CON MIPMAPS] =====
    vec2 w = uCamPos + (screen - uRes * 0.5) / max(0.0001, uZoom);
    if (abs(w.x) > 460.0 || abs(w.y) > 460.0) {
      vec3 bg = vec3(0.042, 0.038, 0.082);
      float edgeD = max(abs(w.x) - 460.0, abs(w.y) - 460.0);
      bg += vec3(0.48, 0.42, 0.94) * smoothstep(2.5 / max(0.25, uZoom), 0.0, edgeD) * 0.45;
      fragColor = vec4(bg, 1.0);
      return;
    }

    vec2 uvBg = (w + 460.0) / 920.0;
    // Coordenada UV exacta en el FBO [v = 0 polo sur, v = 1 polo norte]
    float uTex = w.x / 920.0 + 0.5;
    float vTex = 0.5 - (w.y / 920.0) * 0.96;
    float lod2d = max(0.0, log2(2048.0 / max(1.0, 920.0 * uZoom)));

    vec3 col;
    if (uHasBg > 0.5) {
      vec4 texel = texture(uBgTex, uvBg);
      col = mix(vec3(0.04, 0.08, 0.16), texel.rgb, texel.a * uBgOpacity);
    } else {
      vec4 alb = textureLod(uAlbedoTex, vec2(uTex, vTex), lod2d);
      vec4 nrmE = textureLod(uNormalTex, vec2(uTex, vTex), lod2d);
      vec3 objN = normalize(nrmE.rgb * 2.0 - 1.0);
      float lon = (uTex - 0.5) * 6.2831853;
      float lat = (vTex - 0.5) * 3.14159265;
      vec3 sp = normalize(vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon)));
      vec3 dN = objN - sp;
      // Relieve topográfico sutil orientado al noroeste
      vec3 east = normalize(vec3(cos(lon), 0.0, -sin(lon)));
      vec3 north = cross(sp, east);
      float hill = clamp(1.0 + (dot(dN, east) * 0.75 + dot(dN, north) * 0.75) * 1.45, 0.68, 1.32);
      col = alb.rgb * mix(hill, 1.0, alb.a * 0.95);
      col += alb.rgb * nrmE.a * 0.45;
      if (uClouds > 0.5 && uPalIdx != 2 && uPalIdx != 3 && uPalIdx != 4) {
        float cld = textureLod(uCloudTex, vec2(uTex - uTime * 0.003, vTex), lod2d).r;
        col = mix(col, vec3(0.95, 0.97, 1.0), cld * 0.22);
      }
    }

    float gW = 1.25 / max(0.35, uZoom);
    float lonLine = smoothstep(gW, 0.0, abs(fract((w.x + 460.0) / 115.0 + 0.5) - 0.5) * 115.0);
    float latLine = smoothstep(gW, 0.0, abs(fract((w.y + 460.0) / 115.0 + 0.5) - 0.5) * 115.0);
    col = mix(col, vec3(0.82, 0.86, 1.0), max(lonLine, latLine) * 0.08);
    fragColor = vec4(col, 1.0);
    return;
  }

  // ===== MODO 3D GLOBO PLANETARIO REAL [TEXTURA HORNEADA + MIPMAPS TRILINEALES] =====
  float R = min(uRes.x, uRes.y) * 0.36 * uZoom;
  float D = 4.0;
  vec3 ro = vec3(0.0, 0.0, D);
  vec2 rayXY = vec2(screen.x - uRes.x * 0.5, -(screen.y - uRes.y * 0.5)) / (D * max(1.0, R));
  vec3 rd = normalize(vec3(rayXY, -1.0));

  vec2 skyUv = (screen - uRes * 0.5) / min(uRes.x, uRes.y) + vec2(uYaw * 0.14, uTilt * 0.14);
  vec3 col = mix(vec3(0.016, 0.014, 0.038), vec3(0.040, 0.034, 0.078), vUv.y);
  col += vec3(0.80, 0.88, 1.0) * starBg(skyUv, 16.0, uSeed * 0.01 + 2.0) * 0.85;
  col += vec3(1.0, 0.90, 0.78) * starBg(skyUv + 0.41, 29.0, uSeed * 0.01 + 11.0) * 0.55;

  vec3 L = normalize(vec3(0.76, 0.36, 0.54));

  float b = dot(ro, rd);
  float c = dot(ro, ro) - 1.0;
  float disc = b * b - c;
  float sphereT = disc >= 0.0 ? (-b - sqrt(disc)) : 1e9;

  // Anillos 3D inclinados con sombra geométrica real
  float cr = cos(uRingTilt), sr = sin(uRingTilt);
  float ct = cos(uTilt), st = sin(uTilt);
  vec3 ringNorm = normalize(vec3(-sr, cr * ct, cr * st));
  vec3 ringU = normalize(cross(abs(ringNorm.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), ringNorm));
  vec3 ringV = cross(ringNorm, ringU);
  float rIn = 1.26;
  float rOut = clamp(uRingSize, 1.65, 2.65);

  float ringT = -1.0;
  vec3 ringCol = vec3(0.0);
  float ringAlpha = 0.0;
  if (uRings > 0.5) {
    float denom = dot(rd, ringNorm);
    if (abs(denom) > 0.001) {
      float t = -dot(ro, ringNorm) / denom;
      if (t > 0.0) {
        vec3 hp = ro + rd * t;
        float rr = length(hp);
        if (rr > rIn && rr < rOut) {
          ringT = t;
          float ang = atan(dot(hp, ringV), dot(hp, ringU)) - uYaw + uTime * 0.025;
          vec3 rBase;
          float rA;
          evalRingAppearance(rr, rIn, rOut, ang, uSeed, uRingDensity, ringTint, rBase, rA);
          float projL = dot(hp, L);
          vec3 perp = hp - L * projL;
          float inShadow = projL < 0.0 ? smoothstep(0.95, 1.06, length(perp)) : 1.0;
          float scatter = 0.85 + 0.25 * pow(max(0.0, dot(rd, -L)), 2.0);
          ringCol = rBase * scatter * (0.12 + 0.92 * inShadow);
          ringAlpha = rA;
        }
      }
    }
  }

  // Halo atmosférico exterior
  float minRayDist = length(ro - rd * dot(ro, rd));
  float outerGlow = exp(-max(0.0, minRayDist - 0.992) * 8.8) * uAtmo;
  vec3 closestPt = normalize(ro - rd * dot(ro, rd));
  float sunSide = smoothstep(-0.35, 0.65, dot(closestPt, L));
  col += cAtmo * outerGlow * (0.25 + 0.75 * sunSide) * 0.82;

  // 1. Parte trasera del anillo
  if (ringT > 0.0 && (disc < 0.0 || ringT > sphereT)) {
    col = mix(col, ringCol, ringAlpha);
  }

  // 2. Superficie del globo 3D
  if (disc >= 0.0) {
    vec3 hp = ro + rd * sphereT;
    vec3 N = normalize(hp);
    vec3 V = normalize(-rd);
    vec3 sp = normalize(invRotateGlobe(N, uYaw, uTilt));
    float fres = pow(1.0 - max(0.0, dot(N, V)), 3.2);

    float aaWidth = clamp(1.8 / max(16.0, R), 0.0018, 0.055);
    float edgeAA = smoothstep(0.0, aaWidth, sqrt(disc));

    // Coordenadas esféricas exactas + nivel MIP analítico [CERO costura en atan2 y CERO shimmering]
    float lon = atan(sp.x, sp.z);
    float lat = asin(clamp(sp.y, -1.0, 1.0));
    float uTex = lon / 6.28318530718 + 0.5;
    float vTex = lat / 3.14159265359 + 0.5;
    float lod = clamp(log2(1024.0 / (3.14159265 * max(16.0, R))), 0.0, 5.5);

    vec3 albedo;
    float isWater = 0.0;
    float emissive = 0.0;
    vec3 bumpN = N;

    if (uHasBg > 0.5) {
      vec2 buv = vec2(uTex, clamp(1.0 - vTex, 0.0, 1.0));
      vec4 texel = textureLod(uBgTex, buv, lod);
      albedo = mix(vec3(0.04, 0.08, 0.16), texel.rgb, texel.a * uBgOpacity);
    } else {
      float gasDrift = (uPalIdx == 3 || uPalIdx == 4) ? (uTime * 0.0022) : 0.0;
      vec2 uvS = vec2(uTex - gasDrift, clamp(vTex, 0.001, 0.999));
      vec4 albSample = textureLod(uAlbedoTex, uvS, lod);
      vec4 nrmSample = textureLod(uNormalTex, uvS, lod);
      albedo = albSample.rgb;
      isWater = albSample.a;
      emissive = nrmSample.a;
      vec3 objN = normalize(nrmSample.rgb * 2.0 - 1.0);
      bumpN = normalize(rotateGlobe(objN, uYaw, uTilt));
    }

    // Sombra geométrica real de los anillos sobre la superficie del planeta
    float ringShadowOnPlanet = 1.0;
    if (uRings > 0.5) {
      float denomL = dot(L, ringNorm);
      if (abs(denomL) > 0.001) {
        float s = -dot(hp, ringNorm) / denomL;
        if (s > 0.0) {
          vec3 rp = hp + L * s;
          float rr = length(rp);
          if (rr > rIn && rr < rOut) {
            float rAng = atan(dot(rp, ringV), dot(rp, ringU)) - uYaw + uTime * 0.025;
            vec3 dc;
            float da;
            evalRingAppearance(rr, rIn, rOut, rAng, uSeed, uRingDensity, ringTint, dc, da);
            ringShadowOnPlanet = 1.0 - da * 0.72;
          }
        }
      }
    }

    float ndl = max(0.0, dot(bumpN, L));
    float macroNdl = dot(N, L);
    float dayMask = smoothstep(-0.18, 0.25, macroNdl);
    float sunLit = dayMask * ringShadowOnPlanet;
    float twilight = exp(-pow((macroNdl - 0.02) / 0.16, 2.0)) * uAtmo;

    vec3 H = normalize(L + V);
    float spec = isWater * pow(max(0.0, dot(bumpN, H)), 56.0) * 0.72 * sunLit;
    vec3 ambCol = mix(vec3(0.04, 0.05, 0.11), cAtmo * 0.16, 0.45);
    vec3 surf = albedo * (ambCol + vec3(1.06, 1.02, 0.96) * ndl * sunLit);
    surf += mix(vec3(1.0, 0.94, 0.86), cAtmo, 0.25) * spec;
    surf += vec3(0.95, 0.46, 0.26) * twilight * 0.14;
    surf += albedo * emissive * (1.20 - 0.25 * dayMask);

    // Nubes horneadas con deriva suave y sombra proyectada [sin ruido por píxel]
    if (uClouds > 0.5 && uPalIdx != 3 && uPalIdx != 4) {
      float cldDens = uPalIdx == 1 ? 0.28 : (uPalIdx == 2 ? 0.34 : 0.68);
      vec2 uvC = vec2(uTex - uTime * 0.0035, clamp(vTex, 0.001, 0.999));
      vec2 uvCSh = vec2(uvC.x + 0.0035, clamp(uvC.y - 0.0022, 0.001, 0.999));
      float cld = textureLod(uCloudTex, uvC, lod).r;
      float cldSh = textureLod(uCloudTex, uvCSh, lod + 0.5).r;
      surf *= (1.0 - cldSh * 0.28 * sunLit * cldDens);
      vec3 cldTint = uPalIdx == 2 ? vec3(0.42, 0.32, 0.30) : (uPalIdx == 7 ? vec3(0.76, 0.94, 0.74) : vec3(0.96, 0.98, 1.0));
      vec3 cloudLit = cldTint * (0.09 + 0.95 * smoothstep(-0.15, 0.55, macroNdl) * ringShadowOnPlanet);
      surf = mix(surf, cloudLit, cld * cldDens);
    }

    surf += cAtmo * fres * uAtmo * (0.20 + 0.85 * smoothstep(-0.25, 0.55, macroNdl));
    col = mix(col, surf, edgeAA);
  }

  // 3. Parte delantera del anillo
  if (ringT > 0.0 && disc >= 0.0 && ringT < sphereT) {
    col = mix(col, ringCol, ringAlpha);
  }

  fragColor = vec4(col, 1.0);
}
`;

  /* ---------- 5. Shader Escala 3: Maqueta Arquitectónica 3D Ciudad ---------- */
  const CITY_MESH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec4 aMeta;

uniform vec2 uRes;
uniform vec2 uCamPos;
uniform float uZoom;
uniform float uPitch;
uniform float uYaw;

out vec3 vWorldPos;
out vec3 vNormal;
out vec3 vColor;
out vec4 vMeta;
out float vDepth;

void main() {
  vec2 d = aPos.xy - uCamPos;
  float cy = cos(uYaw);
  float sy = sin(uYaw);
  float rx = d.x * cy - d.y * sy;
  float ry = d.x * sy + d.y * cy;
  float rz = aPos.z;
  float cp = cos(uPitch);
  float sp = sin(uPitch);
  float depth = -ry * sp - rz * cp;
  float wClip = 1400.0 + sp * depth;
  float xClip = rx * uZoom * 1400.0 / (uRes.x * 0.5);
  float yClip = -(ry * cp - rz * sp) * uZoom * 1400.0 / (uRes.y * 0.5);
  float zClip = clamp(depth / 1800.0, -0.99, 0.99) * wClip;
  gl_Position = vec4(xClip, yClip, zClip, wClip);

  vWorldPos = aPos;
  vNormal = aNormal;
  vColor = aColor;
  vMeta = aMeta;
  vDepth = depth;
}
`;

  const CITY_MESH_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;
in vec3 vNormal;
in vec3 vColor;
in vec4 vMeta;
in float vDepth;

uniform float uTime;
uniform float uPitch;
uniform sampler2D uBgTex;
uniform float uHasBg;
uniform float uBgOpacity;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(0.58, -0.46, 0.67));
  float ndl = max(0.0, dot(N, L));
  float hemi = 0.5 + 0.5 * N.z;
  vec3 skyCol = vec3(0.24, 0.25, 0.44);
  vec3 groundCol = vec3(0.07, 0.06, 0.12);
  vec3 sunCol = vec3(1.06, 0.98, 0.90);

  vec3 base = vColor;
  int matType = int(vMeta.w + 0.5);

  if (matType == 0) {
    if (uHasBg > 0.5) {
      vec2 buv = clamp((vWorldPos.xy + 460.0) / 920.0, 0.0, 1.0);
      vec4 tx = texture(uBgTex, buv);
      base = mix(base, tx.rgb, tx.a * uBgOpacity);
    } else {
      float gx = smoothstep(0.95, 1.0, abs(fract(vWorldPos.x / 46.0) * 2.0 - 1.0));
      float gy = smoothstep(0.95, 1.0, abs(fract(vWorldPos.y / 46.0) * 2.0 - 1.0));
      base += vec3(0.07, 0.06, 0.14) * max(gx, gy);
    }
    vec3 lit = base * (mix(groundCol, skyCol, hemi) * 0.95 + sunCol * ndl * 0.55);
    float fog = smoothstep(180.0, 960.0, vDepth) * clamp(uPitch * 0.75, 0.0, 0.65);
    fragColor = vec4(mix(lit, vec3(0.055, 0.048, 0.105), fog), 1.0);
    return;
  }

  if (matType == 2) {
    float wave = sin(vWorldPos.x * 0.12 + uTime * 1.4) * cos(vWorldPos.y * 0.16 - uTime * 1.1);
    vec3 wCol = mix(vec3(0.08, 0.24, 0.42), vec3(0.20, 0.52, 0.74), 0.5 + 0.5 * wave);
    float glint = pow(max(0.0, 0.5 + 0.5 * wave), 6.0) * 0.35;
    vec3 lit = wCol * (0.45 + 0.65 * ndl) + vec3(0.55, 0.82, 1.0) * glint;
    float fog = smoothstep(180.0, 960.0, vDepth) * clamp(uPitch * 0.75, 0.0, 0.65);
    fragColor = vec4(mix(lit, vec3(0.055, 0.048, 0.105), fog), 1.0);
    return;
  }

  if (matType == 1) {
    vec3 lit = base * (0.38 + 0.75 * ndl);
    float fog = smoothstep(180.0, 960.0, vDepth) * clamp(uPitch * 0.75, 0.0, 0.65);
    fragColor = vec4(mix(lit, vec3(0.055, 0.048, 0.105), fog), 1.0);
    return;
  }

  float hNorm = clamp(vMeta.y / max(1.0, vMeta.z), 0.0, 1.0);
  float ao = mix(0.46, 1.0, smoothstep(0.0, 0.38, hNorm));
  vec3 lit = base * (mix(groundCol, skyCol, hemi) * 0.75 + sunCol * ndl * 0.88) * ao;

  if (N.z < 0.5) {
    float wx = vMeta.x / 6.5;
    float wy = vMeta.y / 8.0;
    vec2 cell = floor(vec2(wx, wy));
    vec2 f = fract(vec2(wx, wy));
    float winMask = step(0.18, f.x) * step(f.x, 0.82) * step(0.24, f.y) * step(f.y, 0.78);
    float floorGuard = step(4.0, vMeta.y) * step(vMeta.y, vMeta.z - 3.5);
    float rnd = hash21(cell + floor(vWorldPos.xy * 0.05));
    float isLit = step(0.56, rnd) * winMask * floorGuard;
    lit *= (1.0 - winMask * floorGuard * 0.28);
    vec3 winCol = mix(vec3(1.00, 0.82, 0.52), vec3(0.56, 0.88, 1.00), step(0.76, rnd));
    lit += winCol * isLit * (0.55 + 0.45 * fract(rnd * 17.3));
    float cornice = smoothstep(2.6, 0.0, abs(vMeta.z - vMeta.y));
    lit += base * cornice * 0.35;
  } else {
    lit *= 1.12;
    if (matType == 4) {
      float rim = smoothstep(0.32, 0.50, max(abs(vMeta.x - 0.5), abs(vMeta.y - 0.5)));
      lit += vec3(0.48, 0.44, 0.96) * rim * 0.85;
    }
  }

  float fog = smoothstep(180.0, 960.0, vDepth) * clamp(uPitch * 0.72, 0.0, 0.62);
  lit = mix(lit, vec3(0.055, 0.048, 0.105), fog);
  fragColor = vec4(lit, 1.0);
}
`;

  const PALETTE_INDEX = {
    terrestrial: 0,
    desert: 1, arid: 1,
    lava: 2, volcanic: 2,
    gas: 3,
    ice_giant: 4,
    ice: 5,
    ocean: 6,
    toxic: 7
  };
  const SHAPE_INDEX = { spiral: 0, barred: 1, ring: 2, cluster: 3 };

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(sh) || "Shader compile error";
      gl.deleteShader(sh);
      throw new Error(info);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog) || "Program link error";
      gl.deleteProgram(prog);
      throw new Error(info);
    }
    const uniforms = {};
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const u = gl.getActiveUniform(prog, i);
      if (u) uniforms[u.name] = gl.getUniformLocation(prog, u.name);
    }
    return { prog, u: uniforms };
  }

  function createBakeTexture(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function hexToVec3(hex) {
    const [r, g, b] = hexToRgb(hex || "#7c6cf0");
    return [r / 255, g / 255, b / 255];
  }

  /* ---------- Geometría arquitectónica para Escala 3 ---------- */
  function pushTri(arr, p0, p1, p2, n, col, m0, m1, m2) {
    arr.push(
      p0[0], p0[1], p0[2], n[0], n[1], n[2], col[0], col[1], col[2], m0[0], m0[1], m0[2], m0[3],
      p1[0], p1[1], p1[2], n[0], n[1], n[2], col[0], col[1], col[2], m1[0], m1[1], m1[2], m1[3],
      p2[0], p2[1], p2[2], n[0], n[1], n[2], col[0], col[1], col[2], m2[0], m2[1], m2[2], m2[3]
    );
  }

  function pushQuad(arr, p0, p1, p2, p3, n, col, m0, m1, m2, m3) {
    pushTri(arr, p0, p1, p2, n, col, m0, m1, m2);
    pushTri(arr, p0, p2, p3, n, col, m0, m2, m3);
  }

  function pushBox(arr, cx, cy, z0, z1, w, d, col, matType = 3) {
    const hw = w * 0.5, hd = d * 0.5;
    const hTot = Math.max(1, z1 - z0);
    const x0 = cx - hw, x1 = cx + hw, y0 = cy - hd, y1 = cy + hd;
    pushQuad(
      arr,
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
      [0, 0, 1], col,
      [0, 0, hTot, matType], [1, 0, hTot, matType], [1, 1, hTot, matType], [0, 1, hTot, matType]
    );
    const sides = [
      [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], w],
      [[x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [0, -1, 0], w],
      [[x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [1, 0, 0], d],
      [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], d]
    ];
    for (const s of sides) {
      pushQuad(
        arr, s[0], s[1], s[2], s[3], s[4], col,
        [0, 0, hTot, 3], [s[5], 0, hTot, 3], [s[5], hTot, hTot, 3], [0, hTot, hTot, 3]
      );
    }
  }

  function pushRibbon(arr, pts, halfWidth, z, col, matType) {
    if (!pts || pts.length < 2) return;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * halfWidth;
      const ny = (dx / len) * halfWidth;
      pushQuad(
        arr,
        [a.x + nx, a.y + ny, z], [b.x + nx, b.y + ny, z],
        [b.x - nx, b.y - ny, z], [a.x - nx, a.y - ny, z],
        [0, 0, 1], col,
        [0, 0, 1, matType], [1, 0, 1, matType], [1, 1, 1, matType], [0, 1, 1, matType]
      );
    }
  }

  function pushExtrudedZone(arr, pts, height, colHex) {
    if (!pts || pts.length < 3 || height <= 0.5) return;
    const col = hexToVec3(colHex);
    const n = pts.length;
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= n; cy /= n;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      pushTri(
        arr,
        [cx, cy, height], [a.x, a.y, height], [b.x, b.y, height],
        [0, 0, 1], col,
        [0.5, 0.5, height, 4], [0, 0, height, 4], [1, 0, height, 4]
      );
      const ex = b.x - a.x, ey = b.y - a.y;
      const len = Math.hypot(ex, ey) || 1;
      const nx = ey / len, ny = -ex / len;
      pushQuad(
        arr,
        [a.x, a.y, 0], [b.x, b.y, 0], [b.x, b.y, height], [a.x, a.y, height],
        [nx, ny, 0], col,
        [0, 0, height, 3], [len, 0, height, 3], [len, height, height, 3], [0, height, height, 3]
      );
    }
  }

  /* ---------- Clase principal MapGLRenderer ---------- */
  class MapGLRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.gl = null;
      this.ready = false;
      this.programs = {};
      this.textures = new Map();
      this.dummyTex = null;
      this.emptyVao = null;

      this.bakeFbo = null;
      this.bakeAlbedoTex = null;
      this.bakeNormalTex = null;
      this.bakeCloudTex = null;
      this.bakeKey = "";

      this.starCacheKey = "";
      this.starVao = null;
      this.starVbo = null;
      this.starCount = 0;

      this.cityCacheKey = "";
      this.cityVao = null;
      this.cityVbo = null;
      this.cityVertCount = 0;

      try {
        const gl = canvas.getContext("webgl2", {
          antialias: true,
          alpha: false,
          depth: true,
          preserveDrawingBuffer: true,
          powerPreference: "high-performance"
        });
        if (!gl) return;
        this.gl = gl;
        this.emptyVao = gl.createVertexArray();
        const dt = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, dt);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        this.dummyTex = dt;
        this.ready = true;
      } catch (err) {
        console.warn("WebGL 2 no disponible, usando respaldo Canvas 2D:", err);
        this.ready = false;
      }
    }

    getProg(key) {
      if (!this.ready || !this.gl) return null;
      if (this.programs[key]) return this.programs[key];
      try {
        let p = null;
        if (key === "galaxyBg") p = createProgram(this.gl, FULLSCREEN_VS, GALAXY_BG_FS);
        else if (key === "galaxyStars") p = createProgram(this.gl, GALAXY_STARS_VS, GALAXY_STARS_FS);
        else if (key === "sphereBill") p = createProgram(this.gl, SPHERE_BILLBOARD_VS, SPHERE_BILLBOARD_FS);
        else if (key === "planetBake") p = createProgram(this.gl, FULLSCREEN_VS, PLANET_BAKE_FS);
        else if (key === "planetProg") p = createProgram(this.gl, FULLSCREEN_VS, PLANET_FS);
        else if (key === "cityProg") p = createProgram(this.gl, CITY_MESH_VS, CITY_MESH_FS);
        this.programs[key] = p;
        return p;
      } catch (err) {
        console.error(`Error compilando shader WebGL 2 [${key}]:`, err);
        this.ready = false;
        return null;
      }
    }

    resize(pxW, pxH) {
      if (!this.ready) return;
      if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
        this.canvas.width = pxW;
        this.canvas.height = pxH;
      }
      this.gl.viewport(0, 0, pxW, pxH);
    }

    ensurePlanetBaked(map) {
      const gl = this.gl;
      const g = map.gen;
      const key = `${g.seed}:${g.palette}:${g.seaLevel}:${g.roughness}:${g.relief}`;
      if (this.bakeKey === key && this.bakeAlbedoTex) return true;

      const bakeProg = this.getProg("planetBake");
      if (!bakeProg) return false;

      if (!this.bakeFbo) {
        this.bakeAlbedoTex = createBakeTexture(gl, BAKE_W, BAKE_H);
        this.bakeNormalTex = createBakeTexture(gl, BAKE_W, BAKE_H);
        this.bakeCloudTex = createBakeTexture(gl, BAKE_W, BAKE_H);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.bakeAlbedoTex, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.bakeNormalTex, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.bakeCloudTex, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
        const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          console.error("FBO planetario incompleto:", status);
          gl.deleteFramebuffer(fbo);
          this.ready = false;
          return false;
        }
        this.bakeFbo = fbo;
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bakeFbo);
      gl.viewport(0, 0, BAKE_W, BAKE_H);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);

      gl.useProgram(bakeProg.prog);
      const u = bakeProg.u;
      gl.uniform1f(u.uSeed, g.seed || 1);
      gl.uniform1f(u.uSea, g.seaLevel || 0.44);
      gl.uniform1f(u.uRough, g.roughness || 2.6);
      gl.uniform1f(u.uRelief, g.relief || 1.15);
      gl.uniform1i(u.uPalIdx, PALETTE_INDEX[g.palette] ?? 0);

      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // Genera pirámides mipmap trilineales en GPU -> cero shimmering ni popping al hacer zoom
      for (const tex of [this.bakeAlbedoTex, this.bakeNormalTex, this.bakeCloudTex]) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);

      this.bakeKey = key;
      return true;
    }

    ensureBgTexture(ref, onReady) {
      if (!this.ready || !ref) return { tex: this.dummyTex, has: 0 };
      let entry = this.textures.get(ref);
      if (entry) return { tex: entry.loaded ? entry.tex : this.dummyTex, has: entry.loaded ? 1 : 0 };

      const gl = this.gl;
      const tex = gl.createTexture();
      entry = { tex, loaded: false };
      this.textures.set(ref, entry);

      ImageStore.url(ref, "med").then(url => {
        if (!url || !this.gl) return;
        const img = new Image();
        img.onload = () => {
          if (!this.gl) return;
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          entry.loaded = true;
          if (typeof onReady === "function") onReady();
        };
        img.src = url;
      });
      return { tex: this.dummyTex, has: 0 };
    }

    ensureGalaxyStars(map, stars) {
      const key = `${map.id}:${map.gen.seed}:${map.gen.shape}:${map.gen.arms}:${stars.length}`;
      if (this.starCacheKey === key && this.starVao) return;
      const gl = this.gl;
      if (this.starVbo) gl.deleteBuffer(this.starVbo);
      if (this.starVao) gl.deleteVertexArray(this.starVao);

      const data = new Float32Array(stars.length * 8);
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const rgb = hexToVec3(s.color);
        const o = i * 8;
        data[o] = s.x;
        data[o + 1] = s.y;
        data[o + 2] = s.z;
        data[o + 3] = rgb[0];
        data[o + 4] = rgb[1];
        data[o + 5] = rgb[2];
        data[o + 6] = s.size;
        data[o + 7] = s.alpha;
      }

      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 8 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 28);
      gl.bindVertexArray(null);

      this.starVao = vao;
      this.starVbo = vbo;
      this.starCount = stars.length;
      this.starCacheKey = key;
    }

    ensureCityMesh(map, cityData) {
      const zSig = (map.zones || []).map(z => `${z.id}:${z.height}:${z.color}:${z.points.length}`).join("|");
      const key = `${map.id}:${map.gen.seed}:${map.gen.layout}:${map.gen.density}:${map.gen.maxHeight}:${map.gen.hasWall}:${map.gen.hasRiver}:${zSig}`;
      if (this.cityCacheKey === key && this.cityVao) return;

      const gl = this.gl;
      if (this.cityVbo) gl.deleteBuffer(this.cityVbo);
      if (this.cityVao) gl.deleteVertexArray(this.cityVao);

      const verts = [];
      pushQuad(
        verts,
        [-WORLD_HALF, -WORLD_HALF, -0.5], [WORLD_HALF, -WORLD_HALF, -0.5],
        [WORLD_HALF, WORLD_HALF, -0.5], [-WORLD_HALF, WORLD_HALF, -0.5],
        [0, 0, 1], [0.095, 0.085, 0.16],
        [0, 0, 1, 0], [1, 0, 1, 0], [1, 1, 1, 0], [0, 1, 1, 0]
      );

      if (cityData.river.length > 1) {
        pushRibbon(verts, cityData.river, 18, 0.25, [0.14, 0.42, 0.66], 2);
      }

      const roadCol = [0.16, 0.15, 0.25];
      for (const road of cityData.roads) {
        pushRibbon(verts, road, 4.2, 0.85, roadCol, 1);
      }

      if (cityData.wall.length >= 3) {
        const wallCol = [0.46, 0.30, 0.26];
        const wPts = cityData.wall;
        for (let i = 0; i < wPts.length; i++) {
          const a = wPts[i], b = wPts[(i + 1) % wPts.length];
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = (-dy / len) * 4.5, ny = (dx / len) * 4.5;
          const zH = 14;
          pushQuad(
            verts,
            [a.x + nx, a.y + ny, zH], [b.x + nx, b.y + ny, zH],
            [b.x - nx, b.y - ny, zH], [a.x - nx, a.y - ny, zH],
            [0, 0, 1], wallCol,
            [0, 0, zH, 1], [1, 0, zH, 1], [1, 1, zH, 1], [0, 1, zH, 1]
          );
          pushQuad(
            verts,
            [a.x + nx, a.y + ny, 0], [b.x + nx, b.y + ny, 0],
            [b.x + nx, b.y + ny, zH], [a.x + nx, a.y + ny, zH],
            [nx / 4.5, ny / 4.5, 0], wallCol,
            [0, 0, zH, 1], [len, 0, zH, 1], [len, zH, zH, 1], [0, zH, zH, 1]
          );
          pushQuad(
            verts,
            [b.x - nx, b.y - ny, 0], [a.x - nx, a.y - ny, 0],
            [a.x - nx, a.y - ny, zH], [b.x - nx, b.y - ny, zH],
            [-nx / 4.5, -ny / 4.5, 0], wallCol,
            [0, 0, zH, 1], [len, 0, zH, 1], [len, zH, zH, 1], [0, zH, zH, 1]
          );
          pushBox(verts, a.x, a.y, 0, 22, 13, 13, [0.54, 0.34, 0.28], 4);
        }
      }

      for (const b of cityData.buildings) {
        const col = hexToVec3(b.color);
        if (b.h > 44) {
          const podH = Math.round(b.h * 0.28);
          const midH = Math.round(b.h * 0.82);
          pushBox(verts, b.x, b.y, 0, podH, b.w * 1.12, b.d * 1.12, [col[0] * 0.88, col[1] * 0.88, col[2] * 0.92], 3);
          pushBox(verts, b.x, b.y, podH, midH, b.w * 0.86, b.d * 0.86, col, 3);
          pushBox(verts, b.x, b.y, midH, b.h, b.w * 0.56, b.d * 0.56, [col[0] * 1.15, col[1] * 1.15, col[2] * 1.22], 4);
          if (b.glow) {
            pushBox(verts, b.x, b.y, b.h, b.h + 14, b.w * 0.16, b.d * 0.16, hexToVec3(b.accent || "#7c6cf0"), 4);
          }
        } else {
          pushBox(verts, b.x, b.y, 0, b.h, b.w, b.d, col, b.glow ? 4 : 3);
        }
      }

      for (const z of (map.zones || [])) {
        if (z.height > 0) pushExtrudedZone(verts, z.points, z.height, z.color);
      }

      const data = new Float32Array(verts);
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 13 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 36);
      gl.bindVertexArray(null);

      this.cityVao = vao;
      this.cityVbo = vbo;
      this.cityVertCount = data.length / 13;
      this.cityCacheKey = key;
    }

    renderGalaxy(map, cam, viewW, viewH, dpr, timeSec, galaxyStars, projectedSpheres, onTexReady) {
      if (!this.ready) return;
      const galaxyBg = this.getProg("galaxyBg");
      const galaxyStarsP = this.getProg("galaxyStars");
      const sphereBill = this.getProg("sphereBill");
      if (!galaxyBg || !galaxyStarsP || !sphereBill) return;

      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.clearColor(0.02, 0.018, 0.048, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const bgInfo = this.ensureBgTexture(map.bgImg, onTexReady);
      gl.useProgram(galaxyBg.prog);
      const ub = galaxyBg.u;
      gl.uniform2f(ub.uRes, viewW, viewH);
      gl.uniform2f(ub.uCamPos, cam.x, cam.y);
      gl.uniform1f(ub.uZoom, cam.zoom);
      gl.uniform1f(ub.uPitch, cam.pitch);
      gl.uniform1f(ub.uYaw, cam.yaw);
      gl.uniform1f(ub.uSeed, map.gen.seed || 1);
      gl.uniform1i(ub.uShape, SHAPE_INDEX[map.gen.shape] ?? 0);
      gl.uniform1f(ub.uArms, map.gen.arms || 4);
      gl.uniform1f(ub.uTime, timeSec);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgInfo.tex);
      gl.uniform1i(ub.uBgTex, 0);
      gl.uniform1f(ub.uHasBg, bgInfo.has);
      gl.uniform1f(ub.uBgOpacity, map.bgOpacity ?? 0.72);

      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      this.ensureGalaxyStars(map, galaxyStars);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(galaxyStarsP.prog);
      const us = galaxyStarsP.u;
      gl.uniform2f(us.uRes, viewW, viewH);
      gl.uniform2f(us.uCamPos, cam.x, cam.y);
      gl.uniform1f(us.uZoom, cam.zoom);
      gl.uniform1f(us.uPitch, cam.pitch);
      gl.uniform1f(us.uYaw, cam.yaw);
      gl.uniform1f(us.uDpr, dpr);
      gl.bindVertexArray(this.starVao);
      gl.drawArrays(gl.POINTS, 0, this.starCount);

      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(sphereBill.prog);
      const up = sphereBill.u;
      gl.uniform2f(up.uRes, viewW, viewH);
      gl.uniform1f(up.uTime, timeSec);
      gl.bindVertexArray(this.emptyVao);

      for (const s of projectedSpheres) {
        gl.uniform2f(up.uCenter, s.sx, s.sy);
        gl.uniform1f(up.uRadiusPx, s.radiusPx);
        gl.uniform1i(up.uNodeMode, s.nodeMode);
        gl.uniform1i(up.uPalIdx, PALETTE_INDEX[s.palette] ?? 0);
        gl.uniform1f(up.uSeed, s.seed);
        gl.uniform1f(up.uSea, s.sea);
        gl.uniform1f(up.uRough, s.rough);
        gl.uniform1f(up.uHasRings, s.hasRings ? 1.0 : 0.0);
        gl.uniform1f(up.uRingTilt, s.ringTilt ?? 0.26);
        gl.uniform1f(up.uRingSize, s.ringSize ?? 2.25);
        gl.uniform1f(up.uHasClouds, s.hasClouds ? 1.0 : 0.0);
        gl.uniform1f(up.uSelected, s.selected ? 1.0 : 0.0);
        const rgb = hexToVec3(s.color);
        gl.uniform3f(up.uColor, rgb[0], rgb[1], rgb[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    }

    renderPlanet(map, cam, globeTilt, isGlobe, viewW, viewH, timeSec, onTexReady) {
      if (!this.ready) return;
      if (!map.bgImg && !this.ensurePlanetBaked(map)) return;
      const planetProg = this.getProg("planetProg");
      if (!planetProg) return;

      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.clearColor(0.016, 0.014, 0.038, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const bgInfo = this.ensureBgTexture(map.bgImg, onTexReady);
      gl.useProgram(planetProg.prog);
      const u = planetProg.u;
      gl.uniform2f(u.uRes, viewW, viewH);
      gl.uniform1i(u.uMode, isGlobe ? 1 : 0);
      gl.uniform2f(u.uCamPos, cam.x, cam.y);
      gl.uniform1f(u.uZoom, cam.zoom);
      gl.uniform1f(u.uYaw, cam.yaw);
      gl.uniform1f(u.uTilt, globeTilt);
      gl.uniform1f(u.uSeed, map.gen.seed || 1);
      gl.uniform1i(u.uPalIdx, PALETTE_INDEX[map.gen.palette] ?? 0);
      gl.uniform1f(u.uClouds, map.gen.clouds !== false ? 1.0 : 0.0);
      gl.uniform1f(u.uRings, map.gen.rings ? 1.0 : 0.0);
      gl.uniform1f(u.uRingTilt, map.gen.ringTilt ?? 0.26);
      gl.uniform1f(u.uRingSize, map.gen.ringSize ?? 2.25);
      gl.uniform1f(u.uRingDensity, map.gen.ringDensity ?? 0.95);
      const hasCustomRingCol = Boolean(map.gen.ringColor && isValidHex(map.gen.ringColor));
      const rc = hasCustomRingCol ? hexToVec3(map.gen.ringColor) : [0.9, 0.85, 0.78];
      gl.uniform3f(u.uRingColor, rc[0], rc[1], rc[2]);
      gl.uniform1f(u.uHasRingColor, hasCustomRingCol ? 1.0 : 0.0);
      gl.uniform1f(u.uAtmo, map.gen.atmo ?? 0.9);
      gl.uniform1f(u.uTime, timeSec);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.bakeAlbedoTex || this.dummyTex);
      gl.uniform1i(u.uAlbedoTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.bakeNormalTex || this.dummyTex);
      gl.uniform1i(u.uNormalTex, 1);

      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.bakeCloudTex || this.dummyTex);
      gl.uniform1i(u.uCloudTex, 2);

      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, bgInfo.tex);
      gl.uniform1i(u.uBgTex, 3);
      gl.uniform1f(u.uHasBg, bgInfo.has);
      gl.uniform1f(u.uBgOpacity, map.bgOpacity ?? 0.85);

      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }

    renderCity(map, cam, viewW, viewH, timeSec, cityData, onTexReady) {
      if (!this.ready) return;
      const cityProg = this.getProg("cityProg");
      if (!cityProg) return;

      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.ensureCityMesh(map, cityData);
      const bgInfo = this.ensureBgTexture(map.bgImg, onTexReady);

      gl.clearColor(0.055, 0.048, 0.105, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);

      gl.useProgram(cityProg.prog);
      const u = cityProg.u;
      gl.uniform2f(u.uRes, viewW, viewH);
      gl.uniform2f(u.uCamPos, cam.x, cam.y);
      gl.uniform1f(u.uZoom, cam.zoom);
      gl.uniform1f(u.uPitch, cam.pitch);
      gl.uniform1f(u.uYaw, cam.yaw);
      gl.uniform1f(u.uTime, timeSec);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, bgInfo.tex);
      gl.uniform1i(u.uBgTex, 0);
      gl.uniform1f(u.uHasBg, bgInfo.has);
      gl.uniform1f(u.uBgOpacity, map.bgOpacity ?? 0.78);

      gl.bindVertexArray(this.cityVao);
      gl.drawArrays(gl.TRIANGLES, 0, this.cityVertCount);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    }

    dispose() {
      const gl = this.gl;
      if (!gl) return;
      Object.values(this.programs).forEach(p => { if (p?.prog) gl.deleteProgram(p.prog); });
      this.programs = {};
      if (this.bakeFbo) gl.deleteFramebuffer(this.bakeFbo);
      if (this.bakeAlbedoTex) gl.deleteTexture(this.bakeAlbedoTex);
      if (this.bakeNormalTex) gl.deleteTexture(this.bakeNormalTex);
      if (this.bakeCloudTex) gl.deleteTexture(this.bakeCloudTex);
      if (this.starVbo) gl.deleteBuffer(this.starVbo);
      if (this.starVao) gl.deleteVertexArray(this.starVao);
      if (this.cityVbo) gl.deleteBuffer(this.cityVbo);
      if (this.cityVao) gl.deleteVertexArray(this.cityVao);
      if (this.emptyVao) gl.deleteVertexArray(this.emptyVao);
      if (this.dummyTex) gl.deleteTexture(this.dummyTex);
      this.textures.forEach(t => gl.deleteTexture(t.tex));
      this.textures.clear();
      this.ready = false;
      this.gl = null;
    }
  }

  window.MapGLRenderer = MapGLRenderer;
})();
