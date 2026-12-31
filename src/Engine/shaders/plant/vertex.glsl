// The geometry holds every part a plant can have. The traits decide which ones grow here, so all the kinds
// of plants, and whatever lies between them, come out of the same numbers that the simulation uses.

attribute float aPart;
attribute vec2 aSpot;     // which one of its kind, 0 to 1, and its angle around the stem

attribute vec4 aPlace;    // position, radius of the crown
attribute vec4 aColor;    // rgb, state bits
attribute vec4 aForm;     // height, how woody, thick skin, leaves
attribute vec4 aWays;     // feeds on meat, traps, ripeness, poison
attribute vec4 aLook;     // individual number 0 to 1, growth, leaves left, hardy

uniform float uTime;
uniform vec3 uEye;        // the viewer, also while the shadows are drawn

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vColor;
varying float vPart;
varying float vSelected;
varying float vAlong;     // 0 at the foot of a part, 1 at its tip
varying float vFungus;
varying float vWood;
varying float vPoison;
varying float vSeed;

#ifndef SHADOW_PASS
#include <common>
#include <shadowmap_pars_vertex>
#endif

float bit(float state, float value) {
    return mod(floor(state / value), 2.0);
}

mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }

void main() {
    int part = int(aPart + 0.5);
    float radius = aPlace.w, tall = aForm.x, woody = aForm.y, shell = aForm.z, leaves = aForm.w;
    float seed = aLook.x, own = seed * 40.0, hardy = aLook.w;
    float asleep = bit(aColor.w, 2.0), water = bit(aColor.w, 4.0);
    // grazed plants are thin
    float full = 0.35 + 0.65 * sqrt(aLook.z);

    // What it is. Every plant is one of these, by what it has most of.
    float meat = step(leaves, aWays.x);
    float trap = meat * step(0.02, aWays.y);
    float fungus = meat * (1.0 - trap);
    float green = 1.0 - meat;
    float weed = green * water;
    float tree = green * (1.0 - water) * step(0.55, woody);
    float palm = tree * step(0.42, shell);
    float conifer = tree * (1.0 - palm) * step(0.42, hardy);
    float broad = tree - palm - conifer;
    float cactus = green * (1.0 - water) * (1.0 - tree) * step(0.35, shell);
    float low = green * (1.0 - water) * (1.0 - tree) * (1.0 - cactus);
    float bush = low * step(0.5, fract(seed * 7.0) * 0.6 + woody);
    float herb = low - bush;

    float stem = tall * (1.0 - 0.2 * broad - 0.75 * bush);
    float sway = sin(uTime * 1.3 + own) * (0.03 + 0.05 * water) + sin(uTime * 0.7 + own * 2.0) * 0.02;

    vec3 p = position, n = normal;
    float grow = 0.0;
    float turn = aSpot.y + own;
    vAlong = clamp(p.y, 0.0, 1.0);

    if (part == 0) {
        float thick = radius * (0.05 + 0.1 * tree) + 0.022 * tree * tall + radius * (0.42 * cactus + 0.17 * fungus + 0.05 * trap);
        grow = 1.0 - herb * (1.0 - step(0.2, aWays.z)) - weed;
        // trunks are wider at the foot, cacti bulge and have ribs, mushrooms have a bulb
        float shape = mix(1.0, 1.5 - 0.8 * p.y, tree) * mix(1.0, 0.85 + 0.35 * sin(p.y * 2.7), cactus) * mix(1.0, 1.4 - 0.7 * p.y, fungus);
        float height = mix(stem, max(tall * 1.1, radius), cactus);
        height = mix(height, tall * 0.7 + radius * 0.25, fungus);
        p = vec3(p.x * thick * shape, p.y * height, p.z * thick * shape);
        // palms lean
        p.x += palm * vAlong * vAlong * tall * 0.22 * (seed - 0.2);
    } else if (part == 1) {
        // round crowns, a few lumps each
        grow = max(broad, bush);
        float i = aSpot.x, first = step(i, 0.3);
        float size = radius * full * mix(0.62, 0.8, first) * mix(1.0, 0.75, i);
        vec3 at = vec3(sin(turn), 0.0, cos(turn)) * radius * 0.52 * (1.0 - first) * full;
        at.y = stem + size * 0.35 + radius * 0.45 * (fract(i * 3.7 + seed) - 0.2) * (1.0 - first);
        n = normalize(p * vec3(1.0, 1.25, 1.0));
        p = p * size * vec3(1.0, mix(0.82, 0.95, broad), 1.0) + at;
        vAlong = clamp((p.y - stem) / (radius * 1.4) + 0.4, 0.0, 1.0);
    } else if (part == 2) {
        // firs: skirts that get smaller towards the top
        grow = conifer;
        float i = aSpot.x;
        float size = radius * 0.8 * full * (1.15 - 0.85 * i);
        p = vec3(p.x * size, p.y * tall * 0.5, p.z * size);
        p.y += tall * (0.18 + 0.72 * i);
        n = normalize(n * vec3(1.0, 0.7, 1.0));
    } else if (part == 3) {
        grow = max(max(herb, palm), max(weed, trap));
        float t = p.y, i = aSpot.x;
        float reach = mix(max(radius * 1.1, tall), radius * 1.35, palm);
        reach = mix(reach, max(tall, radius) * (1.3 + 0.5 * fract(i * 5.3)), weed);
        reach = mix(reach, radius * 0.95, trap) * (0.55 + 0.45 * full);
        float width = mix(0.7 + 0.8 * fract(seed * 3.0), 0.75, palm);
        width = mix(width, 0.42, weed);
        // herbs stand up, palm leaves hang down, seaweed goes straight for the light
        float open = mix(0.35 + 0.75 * i, 1.15, palm);
        open = mix(open, 0.22 * i, weed);
        open = mix(open, 1.3, trap) * (1.0 - 0.35 * asleep);
        float bend = mix(0.7, 1.15, palm) * (1.0 - 0.9 * weed);
        float angle = open + bend * t;
        p = vec3(p.x * width * reach, 0.0, 0.0);
        p.y = reach * (sin(1.5708 - open) * t - 0.45 * bend * t * t);
        p.z = reach * (sin(open) * t + 0.12 * t * t) + position.z * reach * 0.5;
        n = vec3(position.x * -1.2, sin(angle), -cos(angle));
        n.y = abs(n.y) + 0.35;
        // currents
        p.x += weed * t * t * reach * 0.22 * sin(uTime * 1.1 + own - t * 3.0 + i * 5.0);
        mat3 around = turnY(turn);
        p = around * p;
        n = normalize(around * n);
        p.y += palm * tall;
        p.x += palm * tall * 0.22 * (seed - 0.2);
    } else if (part == 4) {
        grow = fungus;
        // flat, round or pointed
        float dome = 0.55 + 0.9 * fract(seed * 5.0);
        p = vec3(p.x * radius * 0.85, p.y * radius * dome, p.z * radius * 0.85);
        p.y += tall * 0.7 + radius * 0.2;
        n = normalize(n * vec3(1.0, 1.0 / dome, 1.0));
    } else if (part == 5) {
        grow = cactus * step(0.35, aLook.y) * step(0.3 + 0.35 * aSpot.x, fract(seed * 9.0) + 0.3);
        float t = p.y, height = max(tall * 1.1, radius), thick = radius * 0.2;
        // out from the side, then up
        float out_ = min(1.0, t * 2.2), up = max(0.0, t - 0.4);
        vec3 centre = vec3(0.0, height * (0.38 + 0.14 * aSpot.x) + up * height * 0.75, radius * (0.25 + 0.55 * sin(out_ * 1.5708)));
        vec3 round = mix(vec3(p.x, -p.z, 0.0), vec3(p.x, 0.0, p.z), smoothstep(0.1, 0.6, t));
        mat3 around = turnY(turn);
        p = around * (centre + round * thick);
        n = around * mix(vec3(n.x, -n.z, 0.0), n, smoothstep(0.1, 0.6, t));
    } else if (part == 6) {
        // thorns stick out all over a cactus
        grow = cactus;
        float t = aSpot.x, height = max(tall * 1.1, radius);
        float girth = radius * 0.42 * (0.85 + 0.35 * sin(t * 2.7));
        mat3 lean = turnY(turn) * turnX(1.35);
        n = lean * n;
        p = lean * (p * vec3(0.05, 0.3, 0.05) * radius) + turnY(turn) * vec3(0.0, height * (0.08 + 0.88 * t), girth);
    } else if (part == 7) {
        grow = green * step(0.15, aWays.z);
        float i = aSpot.x, size = radius * 0.17 * (0.4 + 0.6 * aWays.z);
        float ring = radius * (0.62 * max(broad, bush) + 0.18 * palm + 0.5 * conifer + 0.3 * cactus * i + 0.25 * weed);
        float height = stem + radius * (0.05 + 0.5 * i) * max(broad, bush);
        height = mix(height, tall * 0.95, palm);
        height = mix(height, tall * (0.3 + 0.4 * i), conifer);
        height = mix(height, max(tall * 1.1, radius) * 1.02, cactus);
        height = mix(height, tall * 0.85 * i, weed);
        // herbs carry one on top of the stem
        grow *= 1.0 - herb * step(0.3 + 0.3 * step(0.4, i), i);
        p = p * size + vec3(sin(turn) * ring, height, cos(turn) * ring);
        p.x += palm * tall * 0.22 * (seed - 0.2);
    } else if (part == 8) {
        // two lobes that open and shut
        grow = trap;
        float open = 0.5 + 0.12 * sin(uTime * 0.8 + own);
        mat3 pose = turnY(turn) * turnX(open);
        p = pose * (p * radius * 0.9) + vec3(0.0, tall * 0.6 + radius * 0.1, 0.0);
        n = pose * n;
    } else {
        // herbs flower until the fruit is ripe
        grow = herb * step(0.2, aLook.y) * step(0.45, fract(seed * 11.0)) * (1.0 - step(0.5, aWays.z)) * (1.0 - 0.45 * asleep);
        mat3 pose = turnY(turn) * turnX(1.05 - 0.5 * asleep);
        p = pose * (p * vec3(1.5, 1.0, 1.0) * radius * 0.42) + vec3(0.0, max(stem, radius * 0.75), 0.0);
        n = vec3(0.0, 1.0, 0.0);
    }

    // everything moves with the wind, more so higher up
    float up01 = clamp(p.y / max(tall + radius, 0.01), 0.0, 1.5);
    p.xz += vec2(sway, sway * 0.6) * up01 * up01 * (tall + radius) * (1.0 - 0.8 * cactus);

    // from orbit they are drawn a little bigger, or they would hardly be seen
    vec3 ground = aPlace.xyz;
    p *= grow * (1.0 + 0.35 * smoothstep(8.0, 35.0, distance(uEye, ground)));

    vec3 up = normalize(ground);
    // seaweed grows up to the surface
    // the rest stands a little in the ground, so that no trunk hangs in the air on a slope
    ground -= up * (0.02 + 0.06 * tree + weed * max(tall, radius) * 1.2 * (1.0 + 0.35 * smoothstep(8.0, 35.0, distance(uEye, ground))));
    vec3 forward = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 right = cross(up, forward);
    vec3 world = ground + right * p.x + up * p.y + forward * p.z;

    vNormal = right * n.x + up * n.y + forward * n.z;
    vWorld = world;
    vLocal = position;
    vColor = aColor.rgb;
    vPart = aPart;
    vSelected = bit(aColor.w, 1.0);
    vFungus = fungus;
    vWood = tree;
    vPoison = aWays.w;
    vSeed = seed;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

#ifndef SHADOW_PASS
    vec4 worldPosition = vec4(world, 1.0);
    vec3 transformedNormal = (viewMatrix * vec4(normalize(vNormal), 0.0)).xyz;
    #include <shadowmap_vertex>
#endif
}
