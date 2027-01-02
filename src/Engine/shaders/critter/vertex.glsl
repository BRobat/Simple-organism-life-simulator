// The geometry is one closed skin, with every part a critter can have. Here each critter gets its own body: traits decide
// which parts grow and how big, and the pose comes from what it is doing. Every corner hangs on one or two bones
// (see critter-geometry.ts). Each of them is posed on its own, and mixing them makes the joints bend.

attribute vec4 aFirst;    // place in the space of a bone, and which one
attribute vec4 aSecond;
attribute vec4 aTissue;   // how much head, limb, horn and leaf this is
attribute vec4 aBare;     // the normal without the growth that is here or next to it, which one that is, and how much each
                          // bone counts. Fins, leaves and spikes are added to the skin they grow on

attribute vec4 aPrevious; // position, how far the legs went round since the previous snapshot
attribute vec4 aCurrent;  // position, radius
attribute vec4 aHeading;  // direction, how far round the legs are. See gait.ts
attribute vec4 aGait;     // pose at the previous snapshot and now, turned since then, how steeply it goes up
attribute vec4 aColor;    // rgb, state bits
attribute vec4 aTraits;   // four numbers in each: swimming, armor, diet, photosynthesis; and the genes for size, fat, climbing, vision
attribute vec4 aBody;     // four numbers in each: walking, climbing, attack, vision; and the genes for height, lifespan, fertility, thrift;
                          // aggression, fear, social, immunity; poison, fruit, waterAffinity, hands
attribute vec4 aHands;    // colour of its sign plus 1 or 0 for none, brain, how far it sits up, what it holds with 0.5 more while using it
attribute vec4 aLook;     // growth, fullness, individual number 0 to 1, activity. Corpses: freshness and what still shows

uniform float uBlend;     // 0 at the previous snapshot, 1 at the current one
uniform float uTime;
uniform float uHop;
uniform vec3 uEye;         // the viewer, also while the shadows are drawn

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vRest;       // where it is on an average critter, for the patterns. For things, the place on the thing
varying vec3 vFace;       // where it is on the head, in head radii
varying vec4 vTissue;     // how much head, limb, horn and leaf this is
flat varying vec3 vColor;
flat varying vec4 vTraits;
flat varying vec4 vState; // 0 alive, 1 just died, 2 nothing but bones; selected; what just happened; sick
flat varying vec4 vMarks; // individual number, sign, what it wears, which thing this is or 0 for skin
flat varying vec4 vFaceX; // the head's own axes, and how far the lids are shut
flat varying vec4 vFaceY; // and how big the eyes are
flat varying vec3 vEyes;  // how far they look to the side, where they glance, and how much paler the belly is than the back
flat varying vec4 vCoat;  // which pattern, how fine, how bold, and how far its colour is from that of the skin

#ifndef SHADOW_PASS
#include <common>
#include <shadowmap_pars_vertex>
#endif

float bit(float state, float value) {
    return mod(floor(state / value), 2.0);
}

mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
mat3 turnZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }

// Front legs that are off the ground, relative to a body that sits up. The right one holds things.
float armAngle(float side, float rear, float full, float strike, float stride) {
    return rear - (side > 0.0 ? mix(0.5, 1.15, full) - strike : 0.5) - 0.25 * stride * side;
}

// Four numbers in one: see packed() in body.ts. For a pose they are asleep, eating, in water and speed, see gait.ts.
vec4 unpacked(float pose) {
    return mod(floor(pose / vec4(1.0, 64.0, 4096.0, 262144.0) + 0.0001), 64.0) / 63.0;
}

// The critter's shape and pose, shared by all its bones.
float swim, diet, attack, baby, fat, own, feeding, moving, running, air, round_, reach, stride, land, asleep, corpse, alive, water, climbing, walking, leafy, spiky;
float legLength, rear, chest, full, strike, headSize, slim, crouch, held, haft, head, worn, eyeSize, eyeAngle;
float tailSize, tailWide, bushy, curl, earSize, earWide, floppy, hornSize, hornLean, hornBend, stout, paws, hump, snout, beak;
vec3 body, skull;
mat3 pose, sit;

const float REST_LEAN = 0.12; // of the legs, see rest() in critter-geometry.ts

// How much there is of something that not everybody has.
float grown(int bone) {
    if (bone == 7 || bone == 8) return (1.0 - 0.85 * swim) * (1.0 - 0.45 * diet);
    if (bone == 9 || bone == 10) return smoothstep(0.25, 0.8, attack);
    if (bone == 11 || bone == 12) return swim;
    if (bone == 13) return leafy;
    if (bone == 14) return spiky;
    return 1.0;
}

vec3 onBody(vec3 p) {
    // narrow at the hips, deep at the chest
    p.xy *= 1.0 - slim * (1.0 - smoothstep(-1.0, 0.3, p.z));
    p.y += 0.1 * p.z;
    // who sits up carries the weight on the hips, and has a small chest
    float upper = chest * smoothstep(-0.5, 0.6, p.z), breast = max(0.0, -p.y);
    p.xy *= 1.0 - upper;
    p.y += 1.15 * upper * breast;
    p.z -= 0.9 * upper * breast;
    // a hump over the shoulders
    p.y += hump * max(0.0, p.y) * exp(-3.0 * p.z * p.z);
    return p * body;
}

// sitting up, everything but the hind legs turns around the hips
vec3 sitUp(vec3 p) {
    vec3 hips = vec3(0.0, -body.y * 0.35, -body.z * 0.5);
    return sit * (p - hips) + hips;
}

vec3 onHead(vec3 p, vec3 neck) {
    return sitUp(pose * p + neck);
}

vec3 onTail(vec3 p) {
    float t = -p.z, size = (0.55 + 0.45 * walking + 0.35 * swim) * tailSize;
    // thin as a whip or as bushy as that of a squirrel, hanging down or curled over the back
    float wide = mix(tailWide * (1.0 + bushy * 2.6 * smoothstep(0.15, 0.8, t)), 0.27, swim);
    p = vec3(p.xy * wide, p.z * size);
    p.y += (1.0 - swim) * (curl * t * t - 0.5 * corpse * t) * size;
    p.z += (1.0 - swim) * max(0.0, curl - 0.6) * 0.75 * t * t * t * size;
    p.x += sin(uTime * 3.2 + own - t * 2.0) * 0.22 * t * t * alive * (1.0 - 0.7 * asleep) * (1.0 - swim);
    // it starts inside the hips, and keeps level when they turn
    return sitUp(turnX(rear) * p + vec3(0.0, 0.03 - 0.1 * (1.0 - swim), -body.z * 0.88));
}

// The head before it is scaled and turned: meat eaters have a longer, narrower muzzle.
vec3 muzzled(vec3 p) {
    float muzzle = smoothstep(0.1, 1.0, p.z);
    p.xy *= 1.0 - (0.12 + 0.2 * diet + 0.5 * beak) * muzzle;
    p.y -= (0.16 + 0.15 * max(0.0, snout)) * muzzle;
    p.z *= 1.0 + snout * muzzle;
    return p;
}

// Which of the things in the model it has in its paw, by number: 1 stone, 2 stick, 3 bone, 6 blade. Coal (4) and ore (5)
// are lumps like a stone, and copper (6) sits on a stick. Two things joined: the head sits on top of the other one.
bool isTop(float slot) {
    // a bronze axe (14) looks like one of copper, but for the colour
    if (abs(head - 14.0) < 0.5) return slot == 6.0;
    return (head > 3.5 && head < 5.5) || head > 6.5 ? slot == 1.0 : slot == head;
}

bool isHaft(float slot) {
    if (haft < 0.5 && slot == 2.0 && (abs(head - 6.0) < 0.5 || abs(head - 14.0) < 0.5)) return true;
    return slot == haft || (slot == 1.0 && ((haft > 3.5 && haft < 5.5) || haft > 6.5));
}

// Poses one bone. `n` is turned along with it. The back fin, leaves and spikes come back as what they add to the skin.
// `face` is where it is on the head, for the patterns there.
vec3 place(vec4 joint, vec3 neck, inout vec3 n, out vec3 face) {
    vec3 p = joint.xyz;
    int bone = int(joint.w + 0.01);
    face = vec3(0.0);
    if (bone == 0) {
        face = (p * vec3(0.68, 0.66, 0.95) - vec3(0.0, 0.42, 0.94)) / headSize;
        n = sit * (n / (body / vec3(0.68, 0.66, 0.95)));
        return sitUp(onBody(p));
    }
    if (bone == 1) {
        face = p = muzzled(p);
        // the eyes bulge a little
        vec3 socket = normalize(vec3(sin(eyeAngle) * sign(p.x), 0.42, cos(eyeAngle)));
        float off = distance(p, muzzled(socket)) / eyeSize;
        p += socket * eyeSize * 0.3 * max(0.0, 1.0 - off * off);
        n = sit * pose * n;
        return onHead(p * skull, neck);
    }
    if (bone < 6) {
        float side = bone == 2 || bone == 4 ? -1.0 : 1.0, front = bone < 4 ? -1.0 : 1.0;
        // good climbers have big feet, swimmers have flippers
        float thick = (0.13 + 0.05 * climbing + 0.03 * fat) * stout * (front > 0.0 ? 1.0 + paws * smoothstep(0.5, 1.0, -p.y) : 1.0);
        p.xz *= thick * (1.0 + 0.3 * climbing * smoothstep(0.7, 1.0, -p.y));
        p.xz *= mix(vec2(1.0), vec2(0.45, 2.2), swim);
        p.y *= legLength;
        // At a walk, legs across from each other go together. Those who run bound: the front legs land, then the hind legs push.
        float turn = mix(step(0.0, side * front) * 3.1416, 1.5708 + 0.45 * front + 0.15 * side, running * (1.0 - step(0.05, rear)));
        float at = round_ + turn, lift = max(0.0, -sin(at));
        float swing = -reach * cos(at) * moving * (1.0 - 0.5 * water) + water * swim * 0.5 * sin(uTime * 5.0 + own + front);
        // on its way forward the foot is off the ground
        p.y *= 1.0 - (0.3 + 0.15 * running) * lift * lift * moving * land;
        // asleep they are folded away
        float tuck = crouch * 1.2 * -front + corpse * 0.3 * front;
        float arm = front > 0.0 ? max(smoothstep(0.0, 0.3, rear), full * step(0.0, side)) : 0.0;
        p.xz *= 1.0 - 0.25 * arm;
        p.y *= 1.0 - 0.1 * arm;
        mat3 hip = turnX(mix(swing + tuck * front, armAngle(side, rear, full, strike, stride), arm)) * turnZ(side * (0.12 + 0.9 * swim));
        p = hip * p + vec3(side * body.x * 0.62, -body.y * 0.35, front * body.z * 0.5) * vec3(1.0 - chest * step(0.0, front), 1.0 - 2.0 * chest * step(0.0, front), 1.0);
        n = hip * turnZ(-side * REST_LEAN) * n;
        if (front < 0.0) return p;
        n = sit * n;
        return sitUp(p);
    }
    if (bone == 6) return onTail(p);
    if (bone < 11) {
        bool ear = bone < 9;
        float side = bone == 7 || bone == 9 ? -1.0 : 1.0, size = grown(bone);
        mat3 lean;
        if (ear) {
            // round like a mouse's, long like a hare's, or hanging like a hound's
            p = vec3(p.x * 0.17 * earWide * (1.0 + 0.9 * (earWide - 1.0) * smoothstep(0.3, 0.9, p.y)), p.y * 0.62, p.z * 0.08) * (0.35 + 0.65 * size) * step(0.12, size) * earSize;
            float twitch = 0.12 * sin(uTime * 1.7 + own + side) + 0.45 * moving * running * sin(round_ - 0.6) + 0.5 * asleep;
            lean = turnZ(-side * (0.3 + 0.5 * diet + 0.35 * (earWide - 1.0) + 1.9 * floppy)) * turnX(-0.25 - twitch * (1.0 - 0.7 * floppy));
        } else {
            p = vec3(p.x * 0.11, p.y * 0.65, p.z * 0.11 + p.y * p.y * hornBend) * size * hornSize;
            lean = turnZ(-side * 0.45) * turnX(hornLean);
        }
        n = sit * pose * n;
        p = lean * p + skull * (ear ? vec3(0.5 * side, 0.72, -0.25) : vec3(0.42 * side, 0.78, 0.15));
        face = p / skull;
        return onHead(p, neck);
    }
    if (bone == 11) return onTail(vec3(0.0, 0.0, -1.0)) + p * swim * 0.85;
    if (bone == 12) { n = sit * n; return sit * p * swim * 0.75; }
    if (bone == 13) {
        // leaves turn to the sun by day and fold at night
        float along = length(p), number = fract(joint.w) * 16.0;
        vec3 fold = vec3(p.x * 0.6, p.y * 0.4, p.z - 0.5 * along);
        p = mix(p, fold, asleep * 0.8) * leafy * 0.95 * (1.0 - 0.45 * baby);
        p.xz += along * along * 0.09 * leafy * vec2(sin(uTime * 1.8 + number + own), cos(uTime * 1.5 + number)) * alive;
        n = sit * n;
        return sit * p;
    }
    if (bone == 14) { n = sit * n; return sit * p * 0.38 * spiky; }
    // what follows is not part of the body
    if (bone == 20) {
        // a basket on the back
        n = sit * n;
        return sitUp(p * vec3(0.85, 0.8, 0.85) + vec3(0.0, body.y * 0.75, -body.z * 0.25));
    }
    // what it holds stands upright in its right front paw
    float slot = float(bone) - 20.0;
    bool atTop = isTop(slot);
    float size = bone == 21 ? (abs(head - 8.0) < 0.5 ? 0.5 : 0.75) : bone == 23 ? 1.15 : 1.5;
    mat3 tilt = turnX(rear + 0.35 + strike);
    vec3 top = atTop && haft > 0.5 && slot < 4.0 ? vec3(0.0, haft > 1.5 && haft < 3.5 ? 1.2 : 0.35, 0.0) : vec3(0.0);
    p = tilt * ((p - vec3(0.0, 0.2, 0.0)) * size + top);
    n = sit * tilt * n;
    return sitUp(p + turnX(armAngle(1.0, rear, full, strike, stride)) * turnZ(0.12) * vec3(0.0, -legLength * 0.9, 0.0)
        + vec3(body.x * 0.62 * (1.0 - chest), -body.y * 0.35 * (1.0 - 2.0 * chest), body.z * 0.5));
}

void main() {
    // Hands are front legs that have better things to do than walk. On all fours one of them is lifted to hold something.
    float code = floor(aHands.w + 0.01);
    worn = floor(code / 256.0 + 0.001);
    held = code - worn * 256.0;
    full = step(0.5, held);
    // see materials.ts
    haft = floor(held / 16.0 + 0.01);
    head = held - haft * 16.0;
    if (aFirst.w > 19.5) {
        // most have nothing in their paws or on their backs: no need to work out where it would be
        float slot = aFirst.w - 20.0;
        if (slot < 0.5 ? worn < 1.5 : !isTop(slot) && !isHaft(slot)) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    }

    float state = aColor.w;
    vec4 doing = mix(unpacked(aGait.x), unpacked(aGait.y), uBlend);
    water = doing.z;
    corpse = bit(state, 2.0);
    asleep = doing.x;
    alive = 1.0 - corpse;

    vec4 traits = unpacked(aTraits.x), frame = unpacked(aTraits.y);
    vec4 able = unpacked(aBody.x), build = unpacked(aBody.y), temper = unpacked(aBody.z), rest = unpacked(aBody.w);
    swim = smoothstep(0.22, 0.7, traits.x);
    diet = traits.z;
    leafy = smoothstep(0.18, 0.5, traits.w);
    // armour is a shell on the round ones, and quills on the slender ones
    spiky = smoothstep(0.25, 0.65, traits.y) * smoothstep(0.35, 0.5, build.w);
    // what is left of the dead has neither
    if (corpse > 0.5) { leafy *= aLook.y; spiky *= aLook.y; }
    walking = able.x; climbing = able.y; attack = able.z;
    baby = 1.0 - smoothstep(0.4, 1.0, aLook.x);
    fat = aLook.y;
    own = aLook.z * 40.0;
    feeding = doing.y * alive;

    // in body radii per tick
    float speed = doing.w * doing.w * 0.64;
    moving = smoothstep(0.004, 0.035, speed) * alive;
    running = smoothstep(0.12, 0.24, speed);
    reach = mix(0.25 + 0.35 * min(1.0, speed / 0.1), 0.75, running);
    round_ = aHeading.w - aPrevious.w * (1.0 - uBlend);
    // smooth at the top and on the ground
    air = 0.5 - 0.5 * cos(round_);
    air = air * air * (3.0 - 2.0 * air) * running * moving;
    stride = cos(round_) * moving;
    land = (1.0 - water) * alive;
    float breath = sin(uTime * mix(2.6, 1.3, asleep) + own) * alive;

    // Proportions, in body radii. Swimmers are long and low, the well fed are round.
    body = vec3(0.6 + 0.16 * fat, 0.58 + 0.14 * fat, 0.95 + 0.4 * swim - 0.1 * baby);
    // the thrifty are long and lean, the others short and round
    float lean_ = smoothstep(0.1, 0.9, build.w), shell = smoothstep(0.25, 0.65, traits.y) * (1.0 - smoothstep(0.35, 0.5, build.w));
    body *= mix(vec3(1.22, 1.15, 0.8), vec3(0.78, 0.78, 1.2 - 0.1 * swim), lean_);
    // those drawn to water are flat and wide, the others narrow and deep
    body.xy *= mix(vec2(0.88, 1.08), vec2(1.28, 0.78), rest.z * (1.0 - 0.6 * swim));
    body *= 1.0 + shell * vec3(0.15, 0.15, 0.1);
    // reserves are carried on the back
    hump = 0.3 * smoothstep(0.55, 0.95, frame.y) * (1.0 - swim);
    body.xy *= 1.0 + 0.03 * breath;
    // many young need wide hips, and who is made to last has stout legs
    slim = mix(0.5, -0.3, build.z) + 0.25 * swim;
    stout = mix(0.6, 1.1, build.y);
    paws = 0.35 * rest.w;
    // a tail to signal with, ears for the fearful, and horns and jaws for the fierce
    tailSize = mix(0.18, 1.45, temper.z);
    tailWide = mix(0.08, 0.24, build.y);
    bushy = smoothstep(0.55, 0.8, build.z) * smoothstep(0.2, 0.5, temper.z);
    curl = mix(-0.35, 1.3, temper.w);
    earSize = 0.35 + 1.25 * temper.y;
    earWide = mix(0.8, 2.4, smoothstep(0.55, 0.75, temper.z));
    floppy = smoothstep(0.35, 0.2, temper.x);
    hornSize = 0.55 + 0.6 * temper.x;
    // straight up, forward, or back over the neck
    hornLean = mix(-0.9, 0.9, rest.y);
    hornBend = mix(-0.9, 0.9, rest.x);
    // fruit are best picked with a beak, and meat torn off with a long muzzle
    beak = smoothstep(0.62, 0.72, rest.y);
    snout = mix(-0.05, 0.5, temper.w * temper.w) + 0.2 * diet + 0.2 * beak;
    legLength = (0.42 + 0.5 * walking) * (1.0 - 0.55 * swim) * (1.0 - 0.3 * baby);
    // the same way in the same time, so longer legs swing less
    float longer = mix(0.45, 2.5, pow(build.x, 1.4)) * (1.0 - 0.25 * shell);
    stout /= sqrt(max(1.0, longer));
    legLength *= longer;
    reach *= min(1.35, 1.0 / longer);
    crouch = asleep * (1.0 - water) * 0.75;
    rear = 0.95 * smoothstep(0.08, 0.9, aHands.z) * land * (1.0 - asleep) * (1.0 - 0.6 * feeding);
    sit = turnX(-rear);
    chest = 0.36 * rear;
    slim *= 1.0 - 0.6 * rear;
    strike = step(0.25, aHands.w - code) * full * sin(uTime * 14.0) * 0.6;
    // the small have big heads
    headSize = mix(0.72, 0.48, frame.x) + 0.13 * baby + 0.07 * diet + 0.16 * aHands.y;
    skull = headSize * vec3(0.85 + 0.25 * temper.x, 0.88, 1.06 - 0.14 * temper.x);
    // hunters look ahead, the hunted look around
    eyeAngle = mix(1.0, 0.74, diet);
    eyeSize = (0.19 + 0.13 * able.w) * (1.0 + 0.35 * baby);

    // nose to the ground when eating, looking around when idle
    float nod = feeding * land * (0.75 + 0.18 * sin(uTime * 7.0 + own)) + asleep * 0.35 + 0.04 * cos(2.0 * round_) * moving * land;
    float look = (1.0 - moving) * (1.0 - asleep) * (1.0 - feeding) * alive * 0.45 * sin(uTime * 0.6 + own) * sin(uTime * 0.23 + own * 2.0);
    // the head stays level when the body sits up
    pose = turnX(rear) * turnY(look) * turnX(nod);
    float longNeck = 1.7 * pow(rest.y, 1.6) * (1.0 - 0.8 * swim) * (1.0 - 0.5 * baby);
    vec3 neck = vec3(0.0, mix(0.25 + 0.27 * body.y / 0.66, 0.12, swim) + longNeck - nod * (0.35 + 1.1 * longNeck), body.z * 0.86 + 0.12 + 0.2 * longNeck + nod * (0.1 + 0.4 * longNeck));

    // the growth that is here or next to it, and how much of it there is
    int packed_ = int(aBare.w + 0.5), growth = packed_ % 32;
    vec2 weights = vec2(packed_ / 32 % 256, packed_ / 8192) / 255.0;
    float amount = grown(growth);
    vec3 start = normalize(mix(aBare.xyz, normal, amount) + 1e-5), n = start;
    vec3 p = place(aFirst, neck, n, vFace);
    if (weights.y > 0.0) {
        vec3 m = start, face;
        p = p * weights.x + place(aSecond, neck, m, face) * weights.y;
        n = n * weights.x + m * weights.y;
        vFace = vFace * weights.x + face * weights.y;
    }

    // the whole spine swings when swimming
    float wave = water * alive * (0.35 + 0.65 * swim);
    p.x += wave * sin(uTime * 7.0 + own + p.z * 1.7) * 0.13 * (1.2 - p.z);

    // stretch in the air, squash on landing
    float squash = 1.0 + land * moving * running * 0.2 * (air - 0.4);
    p.y *= squash;
    p.xz /= sqrt(squash);

    // body height: standing on its legs, afloat, or lying on its side
    // legs that reach out carry it lower, which keeps the feet on the ground
    float stand = (legLength * (1.0 - crouch) * mix(cos(reach * stride), 1.0, running) + body.y * 0.35) * squash;
    float height = mix(stand + air * 0.6 * uHop, -0.12 + 0.06 * sin(uTime * 2.2 + own), water);
    // the nose goes up before a jump and uphill, and a walk sways a little
    mat3 tip = turnX(-aGait.w * land - 0.2 * sin(round_) * running * moving * land) * turnZ(0.05 * stride * (1.0 - running) * land);
    p = tip * p;
    n = tip * n;
    mat3 fall = turnZ(aLook.z < 0.5 ? 1.5 : -1.5);
    if (corpse > 0.5) {
        // on its side. The less there is left of it, the smaller and flatter it gets, until it is gone into the ground
        float fresh = aLook.y, flat_ = mix(0.3, 0.9, fresh), left = mix(0.45, 1.0, smoothstep(0.0, 0.85, fresh)) * (0.3 + 0.7 * aLook.w);
        p = fall * p;
        n = fall * n;
        p *= vec3(1.0, flat_, 1.0) * left;
        n.y /= flat_;
        // in water it goes down
        height = water > 0.5 ? -0.5 - 0.5 * (1.0 - fresh) : body.x * flat_ * left * 0.8;
    }
    p.y += height;
    vec3 ground = mix(aPrevious.xyz, aCurrent.xyz, uBlend);
    // from orbit they are drawn a little bigger, or they would hardly be seen
    p *= (0.92 + 0.5 * smoothstep(8.0, 35.0, distance(uEye, ground)));

    vec3 up = normalize(ground);
    vec3 forward = aHeading.xyz - up * dot(aHeading.xyz, up);
    forward = length(forward) < 0.01 ? normalize(cross(up, vec3(1.0, 0.0, 0.3))) : normalize(forward);
    // from where it faced before
    float back = aGait.z * (1.0 - uBlend);
    forward = forward * cos(back) - cross(up, forward) * sin(back);
    vec3 right = cross(up, forward);
    vec3 world = ground + aCurrent.w * (right * p.x + up * p.y + forward * p.z);

    vNormal = right * n.x + up * n.y + forward * n.z;
    vWorld = world;
    vRest = position;
    vTissue = aTissue;
    if (growth > 0 && amount < 0.06) {
        // what it does not have leaves no mark
        if (growth < 11) vTissue = vec4(aTissue.x + aTissue.y + aTissue.z, 0.0, 0.0, 0.0);
        else vTissue.yzw = vec3(0.0);
    }
    vColor = aColor.rgb;
    vTraits = vec4(traits.xyz, build.w);
    float thing = aFirst.w > 19.5 ? aFirst.w - 10.0 : 0.0;
    if (thing == 11.0 && ((head > 3.5 && head < 5.5) || head > 6.5)) thing = head + 10.0;
    if (thing == 16.0 && head > 13.5) thing = 24.0;
    vMarks = vec4(aLook.z, aHands.x, worn, thing);
    vState = vec4(corpse * (2.0 - aLook.y), bit(state, 4.0), floor(state / 32.0), bit(state, 16.0));
    // a quick blink every few seconds, each in its own time
    float blink = smoothstep(0.97, 0.99, sin(uTime * (0.9 + 0.4 * aLook.z) + own * 3.0));
    float lid = max(max(asleep, corpse), blink);
    vec3 faceX = tip * sit * pose * vec3(1.0, 0.0, 0.0), faceY = tip * sit * pose * vec3(0.0, 1.0, 0.0);
    if (corpse > 0.5) { faceX = fall * faceX; faceY = fall * faceY; }
    vFaceX = vec4(right * faceX.x + up * faceX.y + forward * faceX.z, lid);
    vFaceY = vec4(right * faceY.x + up * faceY.y + forward * faceY.z, eyeSize);
    vEyes = vec3(eyeAngle, 0.12 * sin(uTime * 0.9 + own), rest.z);
    vCoat = vec4(temper.w, build.z, rest.x, rest.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

#ifndef SHADOW_PASS
    vec4 worldPosition = vec4(world, 1.0);
    vec3 transformedNormal = (viewMatrix * vec4(normalize(vNormal), 0.0)).xyz;
    #include <shadowmap_vertex>
#endif
}
