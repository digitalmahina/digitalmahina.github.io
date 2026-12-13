(()=>{

const cv = document.getElementById('c');
const W = 320, H = 320, R = 130, CX = 160, CY = 160;
// the graphics card draws him (WebGL2): smooth 60 fps at full sharpness; the old CPU path stays as a fallback
const gl = cv.getContext('webgl2', { antialias: false, alpha: false });
const dpr = gl ? Math.min(window.devicePixelRatio || 1, 2) : 0.66;
cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
const ctx = gl ? null : cv.getContext('2d');
const img = ctx ? ctx.createImageData(cv.width, cv.height) : null;
const d = img ? img.data : null;
const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;
uniform float uScale;
uniform mat3 uM, uF, uHM, uBMX;
uniform vec3 uHead, uBody, uLf;
uniform vec4 uSpk[18];
uniform vec3 uEye;   // pupils x, y (-1..1) and how open the lids are (0..1)
const float W = 320.0, H = 320.0, R = 130.0, CX = 160.0, CY = 160.0, IOR = 1.18;
const vec3 HEAD_RAD = vec3(0.42, 0.37, 0.41), BODY_RAD = vec3(1.06, 1.04, 0.95);

// a ray in an ellipsoid's own unit space
void ellLocal(vec3 o, vec3 d, vec3 C, mat3 A, vec3 r, out vec3 p, out vec3 q) {
  p = ((o - C) * A) / r; q = (d * A) / r;
}
float hitEll(vec3 o, vec3 d, vec3 C, mat3 A, vec3 r) {
  vec3 p, q; ellLocal(o, d, C, A, r, p, q);
  float a = dot(q, q), b = dot(p, q), c = dot(p, p) - 1.0, h = b*b - a*c;
  if (h < 0.0) return -1.0;
  float t = (-b - sqrt(h)) / a; return t > 1e-4 ? t : -1.0;
}
bool inEll(vec3 p, vec3 C, mat3 A, vec3 r) { vec3 l = ((p - C) * A) / r; return dot(l, l) < 1.0; }
vec3 nEll(vec3 p, vec3 C, mat3 A, vec3 r) { vec3 l = (p - C) * A; return normalize(A * (l / (r * r))); }
float nearEll(vec3 o, vec3 d, vec3 C, mat3 A, vec3 r, float tmax) {
  vec3 p, q; ellLocal(o, d, C, A, r, p, q);
  float t = clamp(-dot(p, q) / dot(q, q), 0.0, tmax);
  return (length(p + q * t) - 1.0) * r.y;
}

// two big round eyes on the face, like a little screen creature
float gEye = 0.0;   // where the eye whites are: the liquid veils them less
vec3 eyes(vec3 hl, vec3 c, float dif) {
  float front = smoothstep(0.12, 0.4, hl.z);
  if (front <= 0.0) return c;
  float open = max(uEye.z, 0.04);
  for (int k = 0; k < 2; k++) {
    float sd = k == 0 ? -1.0 : 1.0;
    vec2 e = vec2(hl.x - sd * 0.235, hl.y + 0.02);
    vec2 er = vec2(0.195, 0.265 * open);
    float d = length(e / er);
    float w = fwidth(d) * 1.2 + 0.02;
    float ring = 1.0 - smoothstep(1.16, 1.16 + w, d);
    float inside = 1.0 - smoothstep(1.0 - w, 1.0, d);
    if (ring <= 0.0) continue;
    vec3 ew = vec3(241.0, 247.0, 239.0) * (0.92 + 0.08 * dif);
    vec2 pc = uEye.xy * vec2(0.08, 0.1) + vec2(0.0, 0.02);
    float pd = length((e - pc) / vec2(0.104, 0.127));
    float pw = fwidth(pd) * 1.2 + 0.02;
    vec3 eye = mix(ew, vec3(29.0, 29.0, 29.0), 1.0 - smoothstep(1.0 - pw, 1.0, pd));
    float gs = length((e - pc - vec2(-0.038, -0.045)) / 0.031);
    eye = mix(eye, vec3(255.0, 206.0, 222.0), (1.0 - smoothstep(0.8, 1.0, gs)) * 0.9);   // a rosy glint, the site's accent
    eye = mix(eye, ew * 0.78, smoothstep(0.55, 1.0, -e.y / er.y) * 0.35);   // the upper lid's soft shade
    c = mix(c, vec3(29.0, 29.0, 29.0), ring * front * 0.6);   // softer outline
    c = mix(c, eye, inside * front);
    gEye = max(gEye, inside * front);
  }
  return c;
}

void main() {
  float px = gl_FragCoord.x / uScale, py = H - gl_FragCoord.y / uScale;
  float X = (px - CX) / R, Y = (py - CY) / R, rr = X*X + Y*Y;
  vec3 bg = vec3(168.0, 213.0, 161.0);
  if (rr >= 1.0) { outColor = vec4(bg / 255.0, 1.0); return; }
  float Z = sqrt(1.0 - rr), rho = sqrt(rr);
  vec3 P = vec3(X, Y, Z);
  // refract into the ball
  vec3 t = normalize(refract(vec3(0.0, 0.0, -1.0), P, 1.0 / IOR));
  float tExit = -2.0 * dot(P, t);
  vec3 o = P * uF, dv = t * uF;           // into his own space
  float best = tExit; int what = 0;
  float th = hitEll(o, dv, uHead, uHM, HEAD_RAD); if (th > 0.0 && th < best) { best = th; what = 1; }
  if (inEll(o, uBody, uBMX, BODY_RAD)) { best = 0.0; what = 2; }
  else { float tb = hitEll(o, dv, uBody, uBMX, BODY_RAD); if (tb > 0.0 && tb < best) { best = tb; what = 2; } }
  vec3 c;
  if (what == 0) {
    // the blue liquid, brighter toward the light
    float up = -t.y;
    c = vec3(142.0 + 20.0*up, 204.0 + 16.0*up, 134.0 + 10.0*up);
    // cyan light along the top edge of the shoulders
    float gd = nearEll(o, dv, uBody, uBMX, BODY_RAD, best);
    c = mix(c, vec3(226.0, 246.0, 216.0), exp(-gd*gd / 0.035) * 0.95);
    // soft darkness under his chin
    float hd = nearEll(o, dv, uHead, uHM, HEAD_RAD, best);
    float chin = clamp((o.y + dv.y*best*0.5 - uHead.y) / 0.3, 0.0, 1.0);
    c = mix(c, vec3(44.0, 50.0, 44.0), exp(-hd*hd / 0.03) * chin * 0.6);
  } else {
    vec3 q = o + dv * best, N, base;
    float dif, faceK = 1.0, chinK = 0.0;
    if (what == 1) {
      N = nEll(q, uHead, uHM, HEAD_RAD); base = vec3(236.0, 236.0, 236.0);
      dif = clamp((dot(N, uLf) + 0.5) / 1.3, 0.0, 1.0);    // soft wrap light: a pale top half
      vec3 hl = ((q - uHead) * uHM) / HEAD_RAD;
      faceK = 1.0 + 0.12 * smoothstep(0.55, 0.95, hl.z) * (1.0 - smoothstep(0.1, 0.5, hl.y));   // a soft lighter face
      chinK = smoothstep(0.35, 0.85, hl.y * 0.8 + hl.z * 0.45) * 0.4;                              // shadow under the chin
    } else {
      N = nEll(q, uBody, uBMX, BODY_RAD);
      float deep = clamp((q.y - 0.3) / 0.35, 0.0, 1.0);    // lit on top, deep in the middle, greyer below
      base = mix(vec3(112.0, 112.0, 112.0), vec3(34.0, 34.0, 34.0), deep);
      dif = max(0.0, dot(N, uLf));
      if (hitEll(q, uLf, uHead, uHM, HEAD_RAD) > 0.0) dif *= 0.25;   // the head's shadow
    }
    float amb = what == 1 ? 0.2 : 0.3;
    c = base * (amb + (1.0 - amb) * dif);
    if (what == 1) c = mix(c, vec3(33.0, 33.0, 33.0), clamp((0.35 - dif) / 0.3, 0.0, 1.0) * 0.95);
    if (what == 1) c = mix(c * faceK, vec3(40.0, 40.0, 40.0), chinK);
    if (what == 1) c = eyes(((q - uHead) * uHM) / HEAD_RAD, c, dif);
    c = mix(c, vec3(122.0, 186.0, 116.0), (1.0 - exp(-best * 0.25)) * (1.0 - 0.7 * gEye));   // liquid between us and him
  }
  // the glass: specks that turn with the ball, a highlight, a light shell, darker bottom
  vec3 ob = P * uM;
  float spk = 0.0;
  for (int n = 0; n < 18; n++) {
    vec3 dd3 = ob - uSpk[n].xyz; float dd = dot(dd3, dd3), s2 = uSpk[n].w * uSpk[n].w;
    if (dd < s2 * 4.0) spk = max(spk, exp(-dd / s2));
  }
  float hx = (X + 0.03) / 0.08, hy = (Y + 0.68) / 0.04;
  float hi = exp(-(hx*hx*hx*hx + hy*hy*hy*hy) * 0.8) * 0.9;
  float low = clamp((Y - 0.25) / 0.6, 0.0, 1.0);
  c = mix(c, vec3(188.0, 230.0, 178.0), pow(rho, 2.5) * 0.5 * (1.0 - low));
  c = mix(c, vec3(58.0, 78.0, 58.0), rho * rho * low * 0.6);
  c = mix(c, vec3(216.0, 236.0, 210.0), clamp((-Y - 0.35) / 0.55, 0.0, 1.0) * 0.55 + 0.03);
  c = mix(c, vec3(198.0, 234.0, 190.0), clamp((rho - 0.8) / 0.17, 0.0, 1.0) * (1.0 - low) * 0.5);
  c = clamp(c + vec3(18.0, 20.0, 18.0) * spk * Z + 200.0 * hi, 0.0, 255.0);
  float e = min(1.0, (1.0 - rho) * R * uScale * 0.25);
  outColor = vec4(mix(bg, c, e) / 255.0, 1.0);
}`;
let GLU = null;
function initGL() {
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(pr, 0, 'a'); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = n => gl.getUniformLocation(pr, n);
  GLU = { scale: u('uScale'), M: u('uM'), F: u('uF'), HM: u('uHM'), BMX: u('uBMX'), head: u('uHead'), body: u('uBody'), lf: u('uLf'), spk: u('uSpk'), eye: u('uEye') };
  gl.uniform1f(GLU.scale, dpr);
  gl.uniform4fv(GLU.spk, new Float32Array(SPK.flat()));
  gl.viewport(0, 0, cv.width, cv.height);
}
function drawGL() {
  const f = F;
  gl.uniformMatrix3fv(GLU.M, true, M); gl.uniformMatrix3fv(GLU.F, true, f);
  gl.uniformMatrix3fv(GLU.HM, true, HM); gl.uniformMatrix3fv(GLU.BMX, true, BMX);
  gl.uniform3fv(GLU.eye, [EYX.x, EYY.x, LID]); gl.uniform3fv(GLU.head, HEAD); gl.uniform3fv(GLU.body, BODY);
  gl.uniform3fv(GLU.lf, [f[0]*LV[0]+f[3]*LV[1]+f[6]*LV[2], f[1]*LV[0]+f[4]*LV[1]+f[7]*LV[2], f[2]*LV[0]+f[5]*LV[1]+f[8]*LV[2]]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

// ---- the scene: a glass ball with a little person floating inside ----
// view space: x right, y down, z toward the viewer; ball radius 1
const IOR = 1.18;                       // glass + liquid, gentle bending
// he is made of two soft ellipsoids: a round head and wide round shoulders
const HEAD_RAD = [0.42, 0.37, 0.41], BODY_RAD = [1.06, 1.04, 0.95];
const LOW = [0, 1.05, 0];             // he leans from low down, like from the hips
const NECK0 = [0, 0.15, 0], HEAD_UP = 0.4, BODY0 = [0, 1.28, 0];
const dof = (k, damp) => ({ x: 0, v: 0, g: 0, k, damp });
// the little body: chest, round shoulders, a short neck and arms that hang in the liquid
const CHEST0 = [0, 0.98, 0], CHEST_RAD = [0.62, 0.58, 0.38];
const SH0 = [[-0.5, 0.52, 0], [0.5, 0.52, 0]], SH_R = 0.21, ARM_R = 0.15, ARM_L = 0.6;
let CHEST = CHEST0.slice(), SH = SH0.map(v => v.slice()), HAND = [[-0.6, 1.1, 0], [0.6, 1.1, 0]], NECK_A = [0, 0.1, 0], NECK_B = [0, -0.2, 0];
const NECKX = dof(0.018, 0.78), NECKZ = dof(0.018, 0.78), NECKF = dof(0.018, 0.78), NECKP = dof(0.018, 0.78), ARM = dof(0.015, 0.8), ARMF = dof(0.015, 0.8), SHRUG = dof(0.018, 0.78);
let BMX = [1,0,0,0,1,0,0,0,1];
let HEAD = [0, -0.26, 0], HM = [1,0,0,0,1,0,0,0,1], BODY = BODY0.slice(), BM = [1,0,0,0,1,0,0,0,1];
let look = null, tNow = 0;
const HIST = [];                     // he reacts a moment after the cursor moves
let still = 0, lastLook = null, cock = 0, nextCock = 0;
// eyes: the pupils dart ahead of the head, the lids blink now and then
const EYX = dof(0.3, 0.5), EYY = dof(0.3, 0.5);
let LID = 1, blinkAt = 1.5, blinkT = -1, dbl = false, sacX = 0, sacY = 0, nextSac = 0;
let idle = 0, glanceT = -1, glanced = false, rawY = 0, rawP = 0;
// springy degrees of freedom: lean side, lean forward, head yaw, pitch, roll
const LR = dof(0.02, 0.78), LP = dof(0.02, 0.78), HY = dof(0.03, 0.8), HP = dof(0.03, 0.8), HRL = dof(0.025, 0.78);   // calm, nearly without overshoot
let LV = [0.05, -1, 0.3]; { const l = Math.hypot(...LV); LV = LV.map(v => v / l); }

// rotations: M = the glass ball (follows your hand), F = the person (own physics)
let M = [1,0,0, 0,1,0, 0,0,1], F = [1,0,0, 0,1,0, 0,0,1];
let axis = [0, 1, 0], omega = 0, drag = false, px = 0, py = 0, lastMove = 0;
let fvx = 0, fvy = 0, fvz = 0;          // person's angular velocity (in liquid)

const norm = v => { const l = Math.sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2]) || 1; return [v[0]/l, v[1]/l, v[2]/l]; };
function rotMat(ax, ang) {
  const [x,y,z] = norm(ax), c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return [t*x*x+c, t*x*y-s*z, t*x*z+s*y, t*x*y+s*z, t*y*y+c, t*y*z-s*x, t*x*z-s*y, t*y*z+s*x, t*z*z+c];
}
function mul(A, B) { const N = new Array(9); for (let i=0;i<3;i++) for (let j=0;j<3;j++) N[i*3+j]=A[i*3]*B[j]+A[i*3+1]*B[3+j]+A[i*3+2]*B[6+j]; return N; }
function ortho(A) {  // keep a rotation matrix clean
  let a = norm([A[0],A[3],A[6]]), b = [A[1],A[4],A[7]];
  const dp = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]; b = norm([b[0]-dp*a[0], b[1]-dp*a[1], b[2]-dp*a[2]]);
  const c = [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  return [a[0],b[0],c[0], a[1],b[1],c[1], a[2],b[2],c[2]];
}
function rotateBall(ax, ang) { M = ortho(mul(rotMat(ax, ang), M)); }

// physics of the person: the liquid drags him after the ball, buoyancy keeps him upright
function stepPerson() {
  // rotation that takes F toward M:  D = M * F^T
  const Ft = [F[0],F[3],F[6], F[1],F[4],F[7], F[2],F[5],F[8]];
  const D = mul(M, Ft);
  const ang = Math.acos(Math.max(-1, Math.min(1, (D[0]+D[4]+D[8]-1)/2)));
  let wx = 0, wy = 0, wz = 0;
  if (ang > 1e-4) {
    const s = 2 * Math.sin(ang);
    wx = (D[7]-D[5]) / s * ang; wy = (D[2]-D[6]) / s * ang; wz = (D[3]-D[1]) / s * ang;
  }
  // he turns together with the ball, a breath behind it, like something held in thick liquid
  if (ang > 1e-4) { const k = 0.45; F = ortho(mul(rotMat([wx, wy, wz], ang * k), F)); }
  fvx = fvy = fvz = 0;
  return ang > 0.002;
}

// faint specks on the glass so you can see the ball itself turn
const SPK = []; let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let i = 0; i < 18; i++) { const u = rnd()*2-1, p = rnd()*6.283, q = Math.sqrt(1-u*u); SPK.push([q*Math.cos(p), u, q*Math.sin(p), 0.02 + rnd()*0.03]); }

function hitSphere(o, dv, c, r) {
  const ox = o[0]-c[0], oy = o[1]-c[1], oz = o[2]-c[2];
  const b = ox*dv[0]+oy*dv[1]+oz*dv[2], cc = ox*ox+oy*oy+oz*oz-r*r, h = b*b-cc;
  if (h < 0) return -1; const t = -b - Math.sqrt(h); return t > 1e-4 ? t : -1;
}
function hitNeck(o, dv) {   // vertical cylinder around y axis
  const a = dv[0]*dv[0]+dv[2]*dv[2]; if (a < 1e-8) return -1;
  const b = o[0]*dv[0]+o[2]*dv[2], c = o[0]*o[0]+o[2]*o[2]-NECK_R*NECK_R, h = b*b-a*c;
  if (h < 0) return -1; const t = (-b - Math.sqrt(h)) / a; if (t < 1e-4) return -1;
  const y = o[1] + dv[1]*t; return y > NECK_Y0 && y < NECK_Y1 ? t : -1;
}
const mv = (A, v) => [A[0]*v[0]+A[1]*v[1]+A[2]*v[2], A[3]*v[0]+A[4]*v[1]+A[5]*v[2], A[6]*v[0]+A[7]*v[1]+A[8]*v[2]];
const mtv = (A, v) => [A[0]*v[0]+A[3]*v[1]+A[6]*v[2], A[1]*v[0]+A[4]*v[1]+A[7]*v[2], A[2]*v[0]+A[5]*v[1]+A[8]*v[2]];
function ellLocal(o, dv, C, A, rad) {
  const l = mtv(A, [o[0]-C[0], o[1]-C[1], o[2]-C[2]]), ld = mtv(A, dv);
  return [[l[0]/rad[0], l[1]/rad[1], l[2]/rad[2]], [ld[0]/rad[0], ld[1]/rad[1], ld[2]/rad[2]]];
}
function hitEll(o, dv, C, A, rad) {
  const [p, q] = ellLocal(o, dv, C, A, rad);
  const a = q[0]*q[0]+q[1]*q[1]+q[2]*q[2], b = p[0]*q[0]+p[1]*q[1]+p[2]*q[2], c = p[0]*p[0]+p[1]*p[1]+p[2]*p[2]-1, h = b*b - a*c;
  if (h < 0) return -1; const t = (-b - Math.sqrt(h)) / a; return t > 1e-4 ? t : -1;
}
function inEll(p, C, A, rad) { const l = mtv(A, [p[0]-C[0], p[1]-C[1], p[2]-C[2]]); return (l[0]/rad[0])**2 + (l[1]/rad[1])**2 + (l[2]/rad[2])**2 < 1; }
function nEll(p, C, A, rad) { const l = mtv(A, [p[0]-C[0], p[1]-C[1], p[2]-C[2]]); return norm(mv(A, [l[0]/rad[0]**2, l[1]/rad[1]**2, l[2]/rad[2]**2])); }
// how close a ray passes to an ellipsoid's surface (roughly, in its own units)
function nearEll(o, dv, C, A, rad, tmax) {
  const [p, q] = ellLocal(o, dv, C, A, rad), a = q[0]*q[0]+q[1]*q[1]+q[2]*q[2];
  const t = Math.max(0, Math.min(tmax, -(p[0]*q[0]+p[1]*q[1]+p[2]*q[2]) / a));
  const ax = p[0]+q[0]*t, ay = p[1]+q[1]*t, az = p[2]+q[2]*t; return (Math.sqrt(ax*ax + ay*ay + az*az) - 1) * rad[1];
}
function hitCap(ro, rd, pa, pb, r) {
  const bx = pb[0]-pa[0], by = pb[1]-pa[1], bz = pb[2]-pa[2], ox = ro[0]-pa[0], oy = ro[1]-pa[1], oz = ro[2]-pa[2];
  const baba = bx*bx+by*by+bz*bz, bard = bx*rd[0]+by*rd[1]+bz*rd[2], baoa = bx*ox+by*oy+bz*oz;
  if (baba < 1e-9) { const b0 = rd[0]*ox+rd[1]*oy+rd[2]*oz, h0 = b0*b0 - (ox*ox+oy*oy+oz*oz - r*r); if (h0 < 0) return -1; const t0 = -b0 - Math.sqrt(h0); return t0 > 1e-4 ? t0 : -1; }
  const rdoa = rd[0]*ox+rd[1]*oy+rd[2]*oz, oaoa = ox*ox+oy*oy+oz*oz;
  const a = baba - bard*bard, b = baba*rdoa - baoa*bard, c = baba*oaoa - baoa*baoa - r*r*baba;
  let h = b*b - a*c;
  if (h < 0) return -1;
  let t = (-b - Math.sqrt(h)) / a; const y = baoa + t*bard;
  if (y > 0 && y < baba) return t > 1e-4 ? t : -1;
  const e = y <= 0 ? pa : pb, cx = ro[0]-e[0], cy = ro[1]-e[1], cz = ro[2]-e[2];
  const b2 = rd[0]*cx+rd[1]*cy+rd[2]*cz, c2 = cx*cx+cy*cy+cz*cz - r*r; h = b2*b2 - c2;
  if (h < 0) return -1; t = -b2 - Math.sqrt(h); return t > 1e-4 ? t : -1;
}
function capPoint(p, pa, pb) {  // closest point on the bone
  const bx = pb[0]-pa[0], by = pb[1]-pa[1], bz = pb[2]-pa[2];
  const L2 = bx*bx+by*by+bz*bz; if (L2 < 1e-9) return pa;
  const u = Math.max(0, Math.min(1, ((p[0]-pa[0])*bx + (p[1]-pa[1])*by + (p[2]-pa[2])*bz) / L2));
  return [pa[0]+bx*u, pa[1]+by*u, pa[2]+bz*u];
}
function inCap(p, pa, pb, r) { const c = capPoint(p, pa, pb); return (p[0]-c[0])**2 + (p[1]-c[1])**2 + (p[2]-c[2])**2 < r*r; }
const ID = [1,0,0,0,1,0,0,0,1], SHR3 = [SH_R, SH_R, SH_R];
// every part of him except the head: [kind, ...geometry, color]
function parts() {
  return [
    ['e', BODY, BMX, BODY_RAD, [112, 112, 112]],   // one smooth arch of shoulders, like the photo
  ];
}
let PARTS = [];
const BIG_RAD = [1.2, 1.2, 1.15];
let ROOT = [0, 0.2, 0], ROOT_R = 0.34;            // the hidden root of a neck, under his chin
function ellSdf(p, C, A, r) {
  const l = mtv(A, [p[0]-C[0], p[1]-C[1], p[2]-C[2]]);
  const k0 = Math.sqrt((l[0]/r[0])**2 + (l[1]/r[1])**2 + (l[2]/r[2])**2), k1 = Math.sqrt((l[0]/(r[0]*r[0]))**2 + (l[1]/(r[1]*r[1]))**2 + (l[2]/(r[2]*r[2]))**2);
  return k0 * (k0 - 1) / k1;
}
function bodySdf(p) {
  const a = ellSdf(p, BODY, BMX, BODY_RAD);
  const b = Math.sqrt((p[0]-ROOT[0])**2 + (p[1]-ROOT[1])**2 + (p[2]-ROOT[2])**2) - ROOT_R;
  const k = 0.12, h = Math.max(k - Math.abs(a - b), 0) / k;   // smooth union: flesh, not parts
  return Math.min(a, b) - h * h * k * 0.25;
}
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
const sstep = (e0, e1, x) => { const u = Math.max(0, Math.min(1, (x-e0)/(e1-e0))); return u*u*(3-2*u); };
let gEye = 0;   // where the eye whites are: the liquid veils them less
function eyesCPU(hl, c, dif) {
  const front = sstep(0.12, 0.4, hl[2]); if (front <= 0) return c;
  const open = Math.max(LID, 0.04), w = 0.06;
  for (const sd of [-1, 1]) {
    const ex = hl[0] - sd * 0.235, ey = hl[1] + 0.02, ry = 0.265 * open;
    const d = Math.hypot(ex / 0.195, ey / ry);
    const ring = 1 - sstep(1.16, 1.16 + w, d), inside = 1 - sstep(1 - w, 1, d);
    if (ring <= 0) continue;
    const kw = 0.92 + 0.08 * dif; let eye = [241*kw, 247*kw, 239*kw];
    const pcx = EYX.x * 0.08, pcy = EYY.x * 0.1 + 0.02;
    const pin = 1 - sstep(1 - w, 1, Math.hypot((ex - pcx) / 0.104, (ey - pcy) / 0.127));
    eye = eye.map(v => v + (29 - v) * pin);
    const gk = (1 - sstep(0.8, 1, Math.hypot(ex - pcx + 0.038, ey - pcy + 0.045) / 0.031)) * 0.9;
    const GL = [255, 206, 222]; eye = eye.map((v, i) => v + (GL[i] - v) * gk);
    const lid = sstep(0.55, 1, -ey / ry) * 0.35; eye = eye.map(v => v * (1 - lid * 0.22));
    c = c.map(v => v + (29 - v) * ring * front * 0.6);
    c = c.map((v, i) => v + (eye[i] - v) * inside * front);
    gEye = Math.max(gEye, inside * front);
  }
  return c;
}

function draw() {
  if (gl) return drawGL();
  const m = M, f = F, w = cv.width, h = cv.height, s = dpr;
  // light in the person's space
  const Lf = [f[0]*LV[0]+f[3]*LV[1]+f[6]*LV[2], f[1]*LV[0]+f[4]*LV[1]+f[7]*LV[2], f[2]*LV[0]+f[5]*LV[1]+f[8]*LV[2]];
  const toF = v => [f[0]*v[0]+f[3]*v[1]+f[6]*v[2], f[1]*v[0]+f[4]*v[1]+f[7]*v[2], f[2]*v[0]+f[5]*v[1]+f[8]*v[2]];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 4;
    const X = (i / s - CX) / R, Y = (j / s - CY) / R, rr = X*X + Y*Y;
    let cr = 168, cg = 213, cb = 161;
    if (rr < 1) {
      const Z = Math.sqrt(1 - rr), rho = Math.sqrt(rr);
      // refract into the ball (incoming ray (0,0,-1), normal (X,Y,Z))
      const eta = 1 / IOR, cosi = Z, k2 = 1 - eta*eta*(1 - cosi*cosi);
      const ct = Math.sqrt(Math.max(0, k2));
      let t = [eta*0 + (eta*cosi - ct)*X, (eta*cosi - ct)*Y, -eta + (eta*cosi - ct)*Z];
      t = norm(t);
      const P = [X, Y, Z];
      const tExit = -2 * (P[0]*t[0]+P[1]*t[1]+P[2]*t[2]);
      const o = toF(P), dv = toF(t);
      let best = tExit, what = 0;
      const th = hitEll(o, dv, HEAD, HM, HEAD_RAD); if (th > 0 && th < best) { best = th; what = 1; }
      let part = PARTS[0], gmin = 9;
      if (inEll(o, BODY, BMX, BODY_RAD)) { best = 0; what = 2; }
      else { const tb = hitEll(o, dv, BODY, BMX, BODY_RAD); if (tb > 0 && tb < best) { best = tb; what = 2; } }
      let c;
      if (what === 0) {
        // nothing hit: the blue liquid, brighter toward the light, deeper below
        const up = -t[1];
        c = [142 + 20*up, 204 + 16*up, 134 + 10*up];
        // closest approach of the ray to the shoulders: light glows cyan along their top edge
        const gd = nearEll(o, dv, BODY, BMX, BODY_RAD, best);
        const glow = Math.exp(-gd*gd / 0.035) * 0.95;
        c = [c[0] + (226-c[0])*glow, c[1] + (246-c[1])*glow, c[2] + (216-c[2])*glow];
        // the shadow of the head hangs in the liquid under it
        const hd = nearEll(o, dv, HEAD, HM, HEAD_RAD, best);
        // soft darkness right under his chin
        const chin = Math.max(0, Math.min(1, (o[1] + dv[1]*best*0.5 - HEAD[1]) / 0.3));
        const pool = Math.exp(-hd*hd / 0.03) * chin * 0.6;
        c = [c[0]*(1-pool) + 44*pool, c[1]*(1-pool) + 50*pool, c[2]*(1-pool) + 44*pool];
        // bright band where light skims over the shoulders
      } else {
        const q = [o[0]+dv[0]*best, o[1]+dv[1]*best, o[2]+dv[2]*best];
        let N, base, faceK = 1, chinK = 0;
        if (what === 1) {
          N = nEll(q, HEAD, HM, HEAD_RAD); base = [236, 236, 236];
          { const l = mtv(HM, [q[0]-HEAD[0], q[1]-HEAD[1], q[2]-HEAD[2]]), ly = l[1]/HEAD_RAD[1], lz = l[2]/HEAD_RAD[2];
            const sm = (e0, e1, x) => { const u = Math.max(0, Math.min(1, (x-e0)/(e1-e0))); return u*u*(3-2*u); };
            faceK = 1 + 0.12 * sm(0.55, 0.95, lz) * (1 - sm(0.1, 0.5, ly));          // a soft lighter face shows where he looks
            chinK = sm(0.35, 0.85, ly * 0.8 + lz * 0.45) * 0.4; }                      // and the shadow under his chin
          // a quiet face, so you can see which way he looks
        }
        else if (what === 2) {
          N = nEll(q, BODY, BMX, BODY_RAD);
          // volume: lit on top, deepest in the middle, greyer toward the bottom, like the photo
          const deep = Math.max(0, Math.min(1, (q[1] - 0.3) / 0.35));
          base = [part[4][0] + (34 - part[4][0])*deep, part[4][1] + (34 - part[4][1])*deep, part[4][2] + (34 - part[4][2])*deep];
        }
        else { N = norm([q[0], 0, q[2]]); base = [70, 70, 70]; }
        let dif = Math.max(0, N[0]*Lf[0] + N[1]*Lf[1] + N[2]*Lf[2]);
        if (what === 1) dif = Math.max(0, Math.min(1, (N[0]*Lf[0] + N[1]*Lf[1] + N[2]*Lf[2] + 0.5) / 1.3));   // soft wrap light: a pale top half, like the photo
        // shadow of the head on the shoulders and neck
        if (what !== 1 && hitEll(q, Lf, HEAD, HM, HEAD_RAD) > 0) dif *= 0.25;
        const amb = what === 1 ? 0.2 : 0.3;
        { const kk = amb + (1 - amb) * dif; c = [base[0]*kk, base[1]*kk, base[2]*kk]; }
        if (what === 1) { const dk = Math.max(0, Math.min(1, (0.35 - dif) / 0.3)) * 0.95; c = [c[0] + (33-c[0])*dk, c[1] + (33-c[1])*dk, c[2] + (33-c[2])*dk]; }
        if (what === 1) { c = [c[0]*faceK, c[1]*faceK, c[2]*faceK]; c = [c[0] + (40-c[0])*chinK, c[1] + (40-c[1])*chinK, c[2] + (40-c[2])*chinK]; }
        gEye = 0;
        if (what === 1) c = eyesCPU([0,1,2].map(i => mtv(HM, [q[0]-HEAD[0], q[1]-HEAD[1], q[2]-HEAD[2]])[i] / HEAD_RAD[i]), c, dif);
        // a little blue from the liquid between us and him
        const fog = (1 - Math.exp(-best * 0.25)) * (1 - 0.7 * gEye);
        c = [c[0] + (122 - c[0])*fog, c[1] + (186 - c[1])*fog, c[2] + (116 - c[2])*fog];
      }
      // the glass itself: specks that turn with the ball, a soft highlight, darker rim
      const ox = m[0]*X + m[3]*Y + m[6]*Z, oy = m[1]*X + m[4]*Y + m[7]*Z, oz = m[2]*X + m[5]*Y + m[8]*Z;
      let spk = 0;
      for (let n = 0; n < SPK.length; n++) { const S = SPK[n], dd = (ox-S[0])**2 + (oy-S[1])**2 + (oz-S[2])**2; if (dd < S[3]*S[3]*4) spk = Math.max(spk, Math.exp(-dd/(S[3]*S[3]))); }
      const hx = (X + 0.03) / 0.08, hy = (Y + 0.68) / 0.04, hi = Math.exp(-(hx**4 + hy**4) * 0.8) * 0.9;
      const rim = 1; const low = Math.max(0, Math.min(1, (Y - 0.25) / 0.6));
      const rl = Math.pow(rho, 2.5) * 0.5 * (1 - low); c = [c[0] + (188-c[0])*rl, c[1] + (230-c[1])*rl, c[2] + (178-c[2])*rl];
      const dk = Math.pow(rho, 2) * low * 0.6; c = [c[0] + (58-c[0])*dk, c[1] + (78-c[1])*dk, c[2] + (58-c[2])*dk];
      // the glass catches a soft white sky over its upper half
      const hz = Math.max(0, Math.min(1, (-Y - 0.35) / 0.55)) * 0.55 + 0.03;   // milky glass, whiter toward the top
      const ring = Math.max(0, Math.min(1, (rho - 0.8) / 0.17)) * (1 - low) * 0.5;  // the thick glass shell at the edge
      c = [c[0] + (216-c[0])*hz, c[1] + (236-c[1])*hz, c[2] + (210-c[2])*hz];
      c = [c[0] + (198-c[0])*ring, c[1] + (234-c[1])*ring, c[2] + (190-c[2])*ring];
      cr = clamp(c[0]*rim + 18*spk*Z + 200*hi); cg = clamp(c[1]*rim + 20*spk*Z + 200*hi); cb = clamp(c[2]*rim + 20*spk*Z + 200*hi);
      const e = Math.min(1, (1 - rho) * R * s * 0.25);
      cr = 168 + (cr - 168)*e; cg = 213 + (cg - 213)*e; cb = 161 + (cb - 161)*e;
    }
    d[k] = cr; d[k+1] = cg; d[k+2] = cb; d[k+3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function spring(D) { D.v = D.v * D.damp + (D.g - D.x) * D.k; D.x += D.v; }
const clampA = (v, a) => Math.max(-a, Math.min(a, v));
function stepHead() {
  tNow += 1 / 60;
  HIST.push(look ? look.slice() : null); if (HIST.length > 9) HIST.shift();
  const seen = HIST[0];                                   // ~150 ms ago
  if (seen) {
    // where the cursor is, in his own space, seen from his neck
    const Tv = [seen[0], seen[1], 1.7], Tf = mtv(F, Tv);
    const dx = Tf[0]-NECK0[0], dy = Tf[1]-NECK0[1], dz = Tf[2]-NECK0[2], hz = Math.hypot(dx, dz);
    const near = Math.max(0, 1 - Math.hypot(seen[0], seen[1]) / 1.6);
    rawY = Math.atan2(dx, dz); HY.g = clampA(rawY * 0.9, 0.85);
    rawP = Math.atan2(-dy, hz); const pg = rawP * 0.9;
    HP.g = pg > 0 ? Math.min(pg, 0.8) : Math.max(pg, -0.35);   // he mostly looks up: a big range upward, a small one down
    // the body helps a little: leans toward what interests him, forward when it's close
    LR.g = clampA(dx * 0.14, 0.16);
    LP.g = -0.12 * near + Math.max(0, HP.g) * 0.14;          // leans toward what is close, back a little to look up
    // curious: when the cursor rests, he cocks his head and peers at it
    const moved = lastLook ? Math.hypot(seen[0]-lastLook[0], seen[1]-lastLook[1]) : 1;
    lastLook = seen;
    still = moved < 0.004 ? still + 1/60 : 0;
    if (still > 0.5 && tNow > nextCock) { cock = (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.1); nextCock = tNow + 1.8 + Math.random() * 1.5; }
    if (still === 0) cock *= 0.96;
    HRL.g = clampA(cock + clampA(dx, 1) * 0.08, 0.3);
  } else {
    // nobody there: he glances around on his own
    HY.g = Math.sin(tNow * 0.31) * 0.5 + Math.sin(tNow * 0.83) * 0.15;
    HP.g = 0.3 + Math.sin(tNow * 0.23) * 0.15;              // alone, he gazes upward
    HRL.g = Math.sin(tNow * 0.17) * 0.1; LR.g = HY.g * 0.08; LP.g = 0;
    lastLook = null; cock = 0;
  }
  [LR, LP, HY, HP, HRL].forEach(spring);
  // pupils: where the head still has to turn, the eyes are already there
  const moving = seen && still === 0;
  idle = moving || drag ? 0 : idle + 1/60;
  if (tNow > nextSac) { sacX = (Math.random()*2-1) * (seen ? 0.15 : 0.6); sacY = (Math.random()*2-1) * (seen ? 0.1 : 0.4); nextSac = tNow + 0.8 + Math.random() * 2.2; }
  let gx, gy;
  if (seen) { gx = (rawY - HY.x) * 1.8 + sacX; gy = -(rawP - HP.x) * 1.8 + sacY; }
  else { gx = sacX; gy = sacY - 0.2; }
  // after a quiet while he steals one glance toward the manifest, then looks back
  if (idle > 7 && !glanced) { glanceT = 0; glanced = true; }
  if (idle === 0) glanced = false;
  if (glanceT >= 0) { glanceT += 1/60; if (glanceT < 1.4) { gx = 1; gy = 0.35; } else glanceT = -1; }
  EYX.g = clampA(gx, 1); EYY.g = clampA(gy, 1);
  spring(EYX); spring(EYY);
  // blinks: every few seconds, sometimes twice; also when you grab the ball
  if (blinkT < 0 && tNow > blinkAt) blinkT = 0;
  if (blinkT >= 0) {
    blinkT += 1/60;
    LID = blinkT < 0.07 ? 1 - blinkT / 0.07 : blinkT < 0.1 ? 0 : Math.min(1, (blinkT - 0.1) / 0.13);
    if (blinkT > 0.23) { blinkT = -1; LID = 1; if (!dbl && Math.random() < 0.2) { dbl = true; blinkAt = tNow + 0.12; } else { dbl = false; blinkAt = tNow + 2.5 + Math.random() * 3.5; } }
  }
  // pose: lean from the hips, then turn the head on the neck
  const Rb = mul(rotMat([0,0,1], LR.x), rotMat([1,0,0], LP.x));
  const breath = Math.sin(tNow * 1.6) * 0.012;
  const lean = v => { const w = mv(Rb, [v[0]-LOW[0], v[1]-LOW[1], v[2]-LOW[2]]); return [LOW[0]+w[0], LOW[1]+w[1]+breath, LOW[2]+w[2]]; };
  BM = Rb;
  const neck = lean(NECK0);
  // shoulders lift a touch when he's curious; arms hang down in the liquid and swing behind his lean
  SHRUG.g = Math.abs(cock) > 0.05 ? 0.045 : 0; ARM.g = -LR.x * 0.9; ARMF.g = -LP.x * 0.8;
  NECKF.g = HRL.x * 0.35 + Math.sin(HY.x) * 0.15; NECKP.g = HP.x * 0.2;
  NECKX.g = (HEAD[0] - LOW[0]) * 0.12; NECKZ.g = Math.sin(HY.x) * 0.05 - HP.x * 0.06;   // the shoulders follow the head, as if joined
  [ARM, ARMF, SHRUG, NECKF, NECKP, NECKX, NECKZ].forEach(spring);
  SH = SH0.map(v => lean([v[0], v[1] - SHRUG.x, v[2]]));
  HAND = SH.map((p, i) => {
    const sideA = (i ? 1 : -1) * 0.2, a = LR.x + ARM.x + sideA, f = LP.x + ARMF.x;  // a slight A-pose
    return [p[0] + Math.sin(a) * ARM_L, p[1] + Math.cos(a) * Math.cos(f) * ARM_L, p[2] - Math.sin(f) * ARM_L];
  });
  // the shoulders are soft: they roll a little further than the lean and catch up late, and lift when he's curious
  BMX = mul(Rb, mul(rotMat([0,0,1], -ARM.x * 0.35 + NECKF.x), rotMat([1,0,0], -ARMF.x * 0.3 + NECKP.x)));
  BODY = lean([BODY0[0] + NECKX.x, BODY0[1] - SHRUG.x, BODY0[2] + NECKZ.x]);
  HM = mul(Rb, mul(rotMat([0,1,0], HY.x), mul(rotMat([1,0,0], HP.x), rotMat([0,0,1], HRL.x))));
  const up = mv(HM, [0, -HEAD_UP - Math.max(0, HP.x) * 0.06, 0]);   // the head lifts as he looks up
  HEAD = [neck[0]+up[0], neck[1]+up[1] - breath*0.5, neck[2]+up[2]];
  // the body answers the head as if they were joined: the swell under the chin follows it,
  // and the shoulders lean a little after the head
  const top = [BODY[0], BODY[1] - BODY_RAD[1], BODY[2]];
  const chin = mv(HM, [0, HEAD_RAD[1] * 0.9, 0]);
  const hb = [HEAD[0]+chin[0], HEAD[1]+chin[1], HEAD[2]+chin[2]];
  ROOT = [top[0] + (hb[0]-top[0]) * 0.55, top[1] + 0.3 + (hb[1]-top[1]) * 0.03, top[2] + (hb[2]-top[2]) * 0.55];
  PARTS = parts();
  return true;
}

let glOK = true;
if (gl) { try { initGL(); } catch (err) { glOK = false; console.warn(err);  } }   // no GPU: the hover-scrub picture stays
let dirty = true, lastT = 0, acc = 0;
function frame(now) {
  // physics at a fixed 60 steps a second, whatever the screen's refresh rate (fast screens made him twitch)
  now = now || 0; acc += lastT ? Math.min(100, now - lastT) : 1000 / 60; lastT = now;
  let steps = 0;
  while (acc >= 1000 / 60 && steps < 6) {
    acc -= 1000 / 60; steps++;
    stepHead();
    if (!drag && omega > 0.0005) { omega *= 0.95; rotateBall(axis, omega); }
    stepPerson();
  }
  if (steps) dirty = true;
  if (dirty) { draw(); dirty = false; }
  if (glOK) requestAnimationFrame(frame);
}

cv.addEventListener('pointerdown', e => { if (blinkT < 0) blinkT = 0; drag = true; px = e.clientX; py = e.clientY; omega = 0; lastMove = performance.now(); cv.setPointerCapture(e.pointerId); });
const toView = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left - CX*r.width/W) / (R*r.width/W), (e.clientY - r.top - CY*r.height/H) / (R*r.height/H)]; };
document.addEventListener('pointerleave', () => { look = null; });
window.addEventListener('blur', () => { look = null; });
window.addEventListener('pointermove', e => {
  look = toView(e);
  if (!drag) return;
  const dx = e.clientX - px, dy = e.clientY - py; px = e.clientX; py = e.clientY;
  const dist = Math.hypot(dx, dy); if (!dist) return;
  axis = norm([-dy, dx, 0]); omega = dist / R; rotateBall(axis, omega); dirty = true; lastMove = performance.now();
});
const release = () => { if (!drag) return; drag = false; if (performance.now() - lastMove > 80) omega = 0; omega = Math.min(omega, 0.12); };
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);
window.addEventListener('keydown', e => {
  const k = {ArrowLeft:[0,-1], ArrowRight:[0,1], ArrowUp:[1,0], ArrowDown:[-1,0]}[e.key];
  if (k) { axis = norm([k[0], k[1], 0]); omega = 0.1; }
});

frame();

})();
