// Every plant is one closed skin: a tube from the root to the top, and what is pulled out of it (see plant-geometry.ts).
// The traits decide its outline and what grows on it, so all the kinds of plants, and whatever lies between them, come out
// of the same numbers that the simulation uses.

attribute vec3 aTube;     // where on the stem it is or hangs: angle, 0 to 1 along the stem, then 0 to 6 up the crown or -1
attribute vec2 aPart;     // what it belongs to, and which one of its kind, 0 to 1

attribute vec4 aPlace;    // position, radius of the crown
attribute vec4 aColor;    // rgb, state bits
attribute vec4 aForm;     // height, how woody, thick skin, leaves
attribute vec4 aWays;     // feeds on meat, traps, ripeness, poison
attribute vec4 aLook;     // individual number 0 to 1, growth, leaves left, hardy

uniform float uTime;
uniform vec3 uEye;        // the viewer, also while the shadows are drawn

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vRound;      // for the spots
varying vec3 vPart;       // how much leaf, thorn and fruit this is
varying vec2 vStep;       // along the stem, up the crown
varying float vAlong;     // 0 in the shade, 1 in the light
flat varying vec3 vColor;
flat varying vec4 vKind;  // mushroom, tree, flower, trap
flat varying vec3 vState; // poison, individual number, selected

#ifndef SHADOW_PASS
#include <common>
#include <shadowmap_pars_vertex>
#endif

float bit(float state, float value) {
    return mod(floor(state / value), 2.0);
}

mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }

// Outlines of the crown in seven steps: radius and height.
const vec2 BALL[7] = vec2[7](vec2(0.3, 0.0), vec2(0.8, 0.1), vec2(1.0, 0.4), vec2(0.98, 0.75), vec2(0.8, 1.08), vec2(0.45, 1.34), vec2(0.0, 1.44));
const vec2 DOME[7] = vec2[7](vec2(1.0, 0.0), vec2(1.0, 0.2), vec2(0.98, 0.45), vec2(0.9, 0.66), vec2(0.7, 0.84), vec2(0.4, 0.96), vec2(0.0, 1.0));
const vec2 CAP[7] = vec2[7](vec2(0.2, 0.1), vec2(0.88, -0.02), vec2(1.0, 0.06), vec2(0.92, 0.32), vec2(0.68, 0.6), vec2(0.34, 0.77), vec2(0.0, 0.82));
const vec2 CUP[7] = vec2[7](vec2(0.07, -1.0), vec2(0.1, 0.0), vec2(1.0, 0.75), vec2(0.84, 0.76), vec2(0.55, 0.6), vec2(0.28, 0.5), vec2(0.0, 0.46));
const vec2 FLOWER[7] = vec2[7](vec2(0.07, -1.0), vec2(0.1, 0.0), vec2(1.0, 0.25), vec2(0.42, 0.1), vec2(0.26, 0.14), vec2(0.14, 0.2), vec2(0.0, 0.22));
const vec2 STALK[7] = vec2[7](vec2(1.0, 0.0), vec2(0.9, 0.2), vec2(0.9, 0.4), vec2(0.8, 0.6), vec2(0.7, 0.8), vec2(0.5, 0.95), vec2(0.0, 1.0));

float radius, tall, full, seed, own, girth, stem;
float fungus, trap, weed, palm, conifer, broad, cactus, bush, herb, tree, bloom, stalk;

// A point on the tube. `tip` is 1 for every other corner around.
vec3 onTube(float angle, float along, float step_, float tip) {
    float r, y;
    if (step_ < 0.0) {
        // trunks are wider at the foot, cacti bulge, mushrooms have a bulb
        r = girth * mix(1.0, 1.5 - 0.8 * along, tree) * mix(1.0, 0.85 + 0.35 * sin(along * 2.2), cactus) * mix(1.0, 1.4 - 0.7 * along, fungus);
        y = along * stem;
    } else {
        int k = int(min(step_, 5.999));
        float part = step_ - float(k);
        vec2 at = broad + bush > 0.5 ? mix(BALL[k], BALL[k + 1], part) : fungus > 0.5 ? mix(CAP[k], CAP[k + 1], part) : trap > 0.5 ? mix(CUP[k], CUP[k + 1], part)
            : bloom > 0.5 ? mix(FLOWER[k], FLOWER[k + 1], part) : cactus > 0.5 ? mix(DOME[k], DOME[k + 1], part) : mix(STALK[k], STALK[k + 1], part);
        if (broad + bush > 0.5) {
            // round crowns with a few lumps
            float lump = (0.17 * sin(3.0 * angle + own + step_ * 0.25) + 0.13 * sin(2.0 * angle + own * 1.7 + step_ * 1.1)) * sin(step_ * 0.5236);
            r = max(at.x * radius * full * (1.0 + lump), girth * 0.6 * (1.0 - step_ / 6.0));
            y = stem + at.y * radius * full * mix(0.95, 1.1, broad) * (1.0 + 0.6 * lump);
        } else if (conifer > 0.5) {
            // firs: three skirts that get smaller towards the top
            float tier = floor(step_ / 2.0 + 0.01), rise = step_ - 2.0 * tier;
            float size = radius * 0.85 * full * (1.0 - 0.27 * tier);
            r = step_ > 5.9 ? 0.0 : size * (1.0 - 0.55 * rise);
            y = tall * (step_ > 5.9 ? 1.1 : 0.2 + 0.27 * tier + 0.25 * rise);
        } else if (fungus > 0.5) {
            // flat, round or pointed
            r = at.x * radius * 0.9;
            y = stem + at.y * radius * (0.55 + 0.9 * fract(seed * 5.0));
        } else if (trap > 0.5) {
            // two lobes that open and shut, with teeth along their rims
            float rim = smoothstep(1.0, 2.0, step_) * (1.0 - smoothstep(2.0, 3.0, step_)), lobe = abs(sin(angle));
            float spread = 0.75 + 0.14 * sin(uTime * 0.8 + own);
            r = at.x * radius * 0.8 * (1.0 + 0.3 * rim * tip);
            y = tall * 0.6 * min(1.0, 1.0 + at.y) + radius * (max(at.y, 0.0) * (0.2 + 1.15 * lobe) + 0.42 * rim * tip * lobe);
            return vec3(cos(angle) * r, y, sin(angle) * r * spread);
        } else if (bloom > 0.5) {
            // herbs flower until the fruit is ripe, and shut the flower at night
            float petal = smoothstep(1.0, 2.0, step_) * (1.0 - smoothstep(2.0, 3.0, step_)), shut = bit(aColor.w, 2.0);
            r = at.x * radius * 0.5 * (1.0 - petal * (0.62 * (1.0 - tip) + 0.5 * shut));
            y = max(tall * 0.9, radius * 0.75) * min(1.0, 1.0 + at.y) + max(at.y, 0.0) * radius * (1.0 + petal * shut);
        } else {
            r = at.x * girth * (cactus > 0.5 ? 1.15 : 1.0);
            y = stem + at.y * (cactus > 0.5 ? max(tall * 1.1, radius) * 0.3 : stalk);
        }
    }
    // palms lean
    float lean = palm * tall * 0.22 * (seed - 0.2) * (step_ < 0.0 ? along * along : 1.0);
    return vec3(cos(angle) * r + lean, y, sin(angle) * r);
}

void main() {
    int part = int(aPart.x + 0.5);
    float number = aPart.y;
    radius = aPlace.w;
    tall = aForm.x;
    float woody = aForm.y, shell = aForm.z, leaves = aForm.w, hardy = aLook.w, ripe = aWays.z;
    seed = aLook.x;
    own = seed * 40.0;
    float asleep = bit(aColor.w, 2.0), water = bit(aColor.w, 4.0);
    // grazed plants are thin
    full = 0.35 + 0.65 * sqrt(aLook.z);

    // What it is. Every plant is one of these, by what it has most of.
    float meat = step(leaves, aWays.x);
    trap = meat * step(0.02, aWays.y);
    fungus = meat * (1.0 - trap);
    float green = 1.0 - meat;
    weed = green * water;
    tree = green * (1.0 - water) * step(0.55, woody);
    palm = tree * step(0.42, shell);
    conifer = tree * (1.0 - palm) * step(0.42, hardy);
    broad = tree - palm - conifer;
    cactus = green * (1.0 - water) * (1.0 - tree) * step(0.35, shell);
    float low = green * (1.0 - water) * (1.0 - tree) * (1.0 - cactus);
    bush = low * step(0.5, fract(seed * 7.0) * 0.6 + woody);
    herb = low - bush;


    bloom = herb * step(0.2, aLook.y) * step(0.45, fract(seed * 11.0)) * (1.0 - step(0.5, ripe));
    girth = radius * (0.05 + 0.1 * tree) + 0.022 * tree * tall + radius * (0.42 * cactus + 0.17 * fungus + 0.02 * trap);
    // what has its leaves at the foot has no stem, only a stalk for its fruit
    girth *= 1.0 - (herb + weed) * (1.0 - step(0.15, ripe)) * (1.0 - bloom);
    stem = tall * (1.0 - 0.2 * broad - 0.75 * bush) * (1.0 - herb - weed - trap);
    stem = mix(stem, max(tall * 1.1, radius) * 0.7, cactus);
    stem = mix(stem, tall * 0.7 + radius * 0.2, fungus);
    stem = mix(stem, tall * 0.2, conifer);
    stalk = mix(girth * 0.5, tall * 0.85, max(herb, weed)) * step(0.001, girth);
    float sway = sin(uTime * 1.3 + own) * (0.03 + 0.05 * water) + sin(uTime * 0.7 + own * 2.0) * 0.02;

    // the kinds that carry it, or none of it
    float grow = part == 1 ? max(max(herb, palm), max(weed, trap)) : part == 2 ? cactus * step(0.35, aLook.y) * step(0.3 + 0.35 * number, fract(seed * 9.0) + 0.3)
        : part == 3 ? cactus : part == 4 ? green * step(0.15, ripe) * (1.0 - herb * step(0.1, number)) : 0.0;
    float angle = aTube.x, tip = part == 0 ? position.x : 0.0;
    vec3 p = onTube(angle, aTube.y, aTube.z, tip), side = vec3(cos(angle), 0.0, sin(angle)), n = side;
    if (part == 0 || grow < 0.5) {
        // at right angles to two lines on the surface
        if (conifer > 0.5 && aTube.z >= 0.0) n = side + vec3(0.0, 0.6, 0.0);
        else if (aTube.z > 5.9) n = vec3(0.0, 1.0, 0.0);
        else {
            vec3 around = onTube(angle + 0.2, aTube.y, aTube.z, tip) - p;
            vec3 upwards = aTube.z < 0.0 ? onTube(angle, aTube.y + 0.06, -1.0, tip) - p
                : aTube.z < 5.0 ? onTube(angle, 1.0, aTube.z + 0.7, tip) - p : p - onTube(angle, 1.0, aTube.z - 0.7, tip);
            n = cross(upwards, around);
            n = dot(n, n) < 1e-14 ? vec3(0.0, 1.0, 0.0) : normalize(n);
        }
    }
    vAlong = clamp(aTube.z < 0.0 ? aTube.y : 0.25 + aTube.z / 6.5, 0.0, 1.0);
    // firs are dark below each skirt
    if (conifer > 0.5 && aTube.z >= 0.0) vAlong = aTube.z > 5.9 ? 1.0 : -0.4 + 1.5 * (aTube.z - 2.0 * floor(aTube.z / 2.0 + 0.01));
    vRound = aTube.z < 0.0 ? vec3(0.0) : vec3(side.x * CAP[int(aTube.z)].x, aTube.z / 6.0, side.z * CAP[int(aTube.z)].x);

    if (grow > 0.5) {
        // out of the stem, in the direction of `side`
        vec3 across = vec3(side.z, 0.0, -side.x), up = vec3(0.0, 1.0, 0.0), q = position;
        if (part == 1) {
            float t = q.y, i = number;
            float reach = mix(max(radius * 1.1, tall), radius * 1.35, palm);
            reach = mix(reach, max(tall, radius) * (1.3 + 0.5 * fract(i * 5.3)), weed);
            reach = mix(reach, radius * 0.95, trap) * (0.55 + 0.45 * full);
            float width = mix(0.7 + 0.8 * fract(seed * 3.0), 0.75, palm);
            width = mix(width, 0.42, weed);
            // herbs stand up, palm leaves hang down, seaweed goes straight for the light
            float open = mix(0.35 + 0.75 * i, 1.15, palm);
            open = mix(open, 0.22 * i, weed);
            open = mix(open, 1.3, trap) * (1.0 - 0.35 * asleep);
            float bend = mix(0.7, 1.15, palm) * (1.0 - 0.9 * weed), slope = open + bend * t;
            p += across * q.x * width * reach + up * (reach * (sin(1.5708 - open) * t - 0.45 * bend * t * t) + q.z * reach * 0.6) + side * reach * (sin(open) * t + 0.12 * t * t);
            // currents
            p.x += weed * t * t * reach * 0.22 * sin(uTime * 1.1 + own - t * 3.0 + i * 5.0);
            n = across * q.x * 1.2 + up * (abs(sin(slope)) + 0.35) - side * cos(slope);
            vAlong = t;
        } else if (part == 2) {
            // out from the side, then up
            float t = q.y, out_ = min(1.0, t * 2.2), rise = max(0.0, t - 0.4), flat_ = smoothstep(0.1, 0.6, t);
            vec3 round = across * q.x + mix(up, -side, flat_) * q.z;
            p += side * radius * 0.5 * sin(out_ * 1.5708) + up * rise * max(tall * 1.1, radius) * (0.6 + 0.3 * number) + round * radius * 0.17 * (t > 0.99 ? 0.0 : 1.0);
            n = t > 0.99 ? up : round;
            vAlong = 0.4 + 0.5 * t;
        } else if (part == 3) {
            p += (across * q.x + up * q.z) * radius * 0.07 + side * q.y * radius * 0.3;
            n = across * q.x + up * q.z + side * 0.5;
        } else {
            float size = radius * 0.17 * (0.4 + 0.6 * ripe);
            vec3 out_ = normalize(side + up * (herb > 0.5 ? 6.0 : 0.15));
            p += (across * q.x * 1.3 + cross(out_, across) * q.z * -1.3 + out_ * q.y) * size;
            n = across * q.x + cross(out_, across) * -q.z + out_ * (q.y < 0.3 ? 1.5 : q.y - 0.9);
        }
        n = normalize(n);
    }
    vPart = vec3(part == 1 ? 1.0 : 0.0, part == 3 ? 1.0 : 0.0, part == 4 ? 1.0 : 0.0) * grow;
    vStep = vec2(aTube.y, aTube.z);

    // everything moves with the wind, more so higher up
    float up01 = clamp(p.y / max(tall + radius, 0.01), 0.0, 1.5);
    p.xz += vec2(sway, sway * 0.6) * up01 * up01 * (tall + radius) * (1.0 - 0.8 * cactus);

    // from orbit they are drawn a little bigger, or they would hardly be seen
    vec3 ground = aPlace.xyz;
    p *= (1.0 + 0.35 * smoothstep(8.0, 35.0, distance(uEye, ground)));

    vec3 up = normalize(ground);
    // seaweed grows up to the surface
    // the rest stands a little in the ground, so that no trunk hangs in the air on a slope
    ground -= up * (0.02 + 0.06 * tree + weed * max(tall, radius) * 1.2 * (1.0 + 0.35 * smoothstep(8.0, 35.0, distance(uEye, ground))));
    vec3 forward = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 right = cross(up, forward);
    vec3 world = ground + right * p.x + up * p.y + forward * p.z;

    vNormal = right * n.x + up * n.y + forward * n.z;
    vWorld = world;
    vColor = aColor.rgb;
    vKind = vec4(fungus, tree, bloom, trap);
    vState = vec3(aWays.w, seed, bit(aColor.w, 1.0));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

#ifndef SHADOW_PASS
    vec4 worldPosition = vec4(world, 1.0);
    vec3 transformedNormal = (viewMatrix * vec4(normalize(vNormal), 0.0)).xyz;
    #include <shadowmap_vertex>
#endif
}
