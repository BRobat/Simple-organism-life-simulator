// The geometry holds every part a critter can have. Here each critter gets its own body:
// traits decide which parts grow and how big, and the pose comes from what it is doing.

attribute float aPart;
attribute float aSide;    // -1 left, 1 right; a running number for leaves and spikes
attribute vec3 aBase;     // where on the body it grows

attribute vec4 aPrevious; // position, hop phase advanced since the previous snapshot
attribute vec4 aCurrent;  // position, radius
attribute vec4 aHeading;  // direction, hop phase
attribute vec4 aColor;    // rgb, state bits
attribute vec4 aTraits;   // swimming, armor, diet, photosynthesis
attribute vec4 aBody;     // walking, climbing, attack, vision
attribute vec4 aHands;    // colour of its sign plus 1 or 0 for none, brain, how far it sits up, what it holds with 0.5 more while using it
attribute vec4 aLook;     // growth, fullness, individual number 0 to 1, activity. Corpses: freshness and what still shows

uniform float uBlend;     // 0 at the previous snapshot, 1 at the current one
uniform float uTime;
uniform float uHop;
uniform vec3 uEye;         // the viewer, also while the shadows are drawn

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vColor;
varying vec4 vTraits;
varying vec3 vGaze;       // eyes: where the pupil is
varying float vLid;       // eyes: 0 open, 1 shut
varying float vPart;
varying float vWorn;
varying float vCorpse;   // 0 alive, 1 just died, 2 nothing but bones
varying float vSelected;
varying float vEffect;
varying float vSick;
varying float vPattern;
varying float vSign;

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

void main() {
    float state = aColor.w;
    float water = bit(state, 1.0);
    float corpse = bit(state, 2.0);
    float asleep = bit(state, 8.0);
    float alive = 1.0 - corpse;

    float swim = smoothstep(0.22, 0.7, aTraits.x);
    float armor = aTraits.y;
    float diet = aTraits.z;
    float leafy = smoothstep(0.08, 0.45, aTraits.w);
    float walking = aBody.x, climbing = aBody.y, attack = aBody.z, vision = aBody.w;
    float baby = 1.0 - smoothstep(0.4, 1.0, aLook.x);
    float fat = aLook.y;
    float own = aLook.z * 40.0;
    float feeding = max(step(1.5, aLook.w) * step(aLook.w, 2.5), step(3.5, aLook.w) * step(aLook.w, 4.5)) * alive;

    float moving = smoothstep(0.02, 0.2, aPrevious.w) * alive;
    float phase = aHeading.w - aPrevious.w * (1.0 - uBlend);
    float hop = abs(sin(phase));
    float stride = cos(phase * 2.0) * moving;
    float land = (1.0 - water) * alive;
    float breath = sin(uTime * mix(2.6, 1.3, asleep) + own) * alive;

    // Proportions, in body radii. Swimmers are long and low, the well fed are round.
    vec3 body = vec3(0.6 + 0.16 * fat, 0.58 + 0.14 * fat, 0.95 + 0.4 * swim - 0.1 * baby);
    body.xy *= 1.0 + 0.03 * breath;
    float legLength = (0.42 + 0.5 * walking) * (1.0 - 0.55 * swim) * (1.0 - 0.3 * baby);
    float crouch = asleep * (1.0 - water) * 0.75;
    // Hands are front legs that have better things to do than walk. On all fours one of them is lifted to hold something.
    float code = floor(aHands.w + 0.01);
    float worn = floor(code / 256.0 + 0.001), held = code - worn * 256.0;
    float full = step(0.5, held);
    // see materials.ts
    float haft = floor(held / 16.0 + 0.01), head = held - haft * 16.0;
    float rear = 0.95 * smoothstep(0.08, 0.9, aHands.z) * land * (1.0 - asleep) * (1.0 - 0.6 * feeding);
    float strike = step(0.25, aHands.w - code) * full * sin(uTime * 14.0) * 0.6;
    float headSize = 0.5 + 0.13 * baby + 0.07 * diet + 0.1 * aHands.y;

    // the body is narrow at the hips, and what grows on it has to follow
    float slim = 0.28 + 0.25 * swim;
    vec3 base = aBase;
    base.xy *= 1.0 - slim * (1.0 - smoothstep(-1.0, 0.3, base.z));
    base.y += 0.1 * base.z;

    int part = int(aPart + 0.5);
    vec3 p = position;
    vec3 n = normal;
    float grow = 1.0; // 0 leaves the part out
    vGaze = vec3(0.0, 0.0, 1.0);
    vLid = 0.0;
    float along = 0.0;        // legs, tail, leaves: 0 at the joint, 1 at the tip

    if (part == 0) {
        // narrow at the hips, deep at the chest
        float hips = 1.0 - smoothstep(-1.0, 0.3, p.z);
        p.xy *= 1.0 - slim * hips;
        p.y += 0.1 * p.z;
        p *= body;
        n = normalize(n / body + vec3(0.0, 0.0, -0.25 * hips));
    } else if (part <= 4) {
        // everything on the head is posed on the head first, then moves with it
        vec3 shape = headSize * vec3(0.95, 0.88, 1.0);
        if (part == 1) {
            // meat eaters have a longer, narrower muzzle
            float muzzle = smoothstep(0.1, 1.0, p.z);
            p.xy *= 1.0 - (0.12 + 0.3 * diet) * muzzle;
            p.y -= 0.16 * muzzle;
            p.z *= 1.0 + (0.12 + 0.4 * diet) * muzzle;
            p *= shape;
        } else if (part == 2) {
            // hunters look ahead, the hunted look around
            float angle = mix(1.05, 0.52, diet);
            vec3 socket = normalize(vec3(sin(angle) * aSide, 0.42, cos(angle)));
            float size = headSize * (0.13 + 0.1 * vision) * (1.0 + 0.35 * baby);
            p = socket * shape * vec3(0.93, 0.95, 0.95) + p * size;
            vGaze = normalize(socket * vec3(1.0, 0.35, 1.0) + vec3(0.12 * sin(uTime * 0.9 + own), 0.0, 0.45));
            // a quick blink every few seconds, each in its own time
            float blink = smoothstep(0.97, 0.99, sin(uTime * (0.9 + 0.4 * aLook.z) + own * 3.0));
            vLid = max(max(asleep, corpse), max(blink, 0.18 * smoothstep(0.5, 0.6, diet)));
        } else if (part == 3) {
            along = p.y;
            float size = (1.0 - 0.85 * swim) * (1.0 - 0.45 * diet);
            p = vec3(p.x * 0.17, p.y * 0.62, p.z * 0.08) * (0.35 + 0.65 * size);
            n = normalize(n * vec3(1.0, 0.3, 2.0));
            float twitch = 0.12 * sin(uTime * 1.7 + own + aSide) + 0.5 * moving * hop + 0.5 * asleep;
            mat3 lean = turnZ(-aSide * (0.4 + 0.5 * diet)) * turnX(-0.25 - twitch);
            p = lean * p + shape * vec3(0.5 * aSide, 0.72, -0.25);
            n = lean * n;
            grow = step(0.12, size);
        } else {
            along = p.y;
            float size = smoothstep(0.25, 0.8, attack);
            p = vec3(p.x * 0.11, p.y * 0.65, p.z * 0.11) * size;
            p.z += p.y * p.y * 0.7;
            mat3 lean = turnZ(-aSide * 0.45) * turnX(0.55);
            p = lean * p + shape * vec3(0.42 * aSide, 0.78, 0.15);
            n = lean * n;
            grow = step(0.05, size);
        }
        // nose to the ground when eating, looking around when idle
        float nod = feeding * land * (0.75 + 0.18 * sin(uTime * 7.0 + own)) + asleep * 0.35 - 0.12 * stride * land;
        float look = (1.0 - moving) * (1.0 - asleep) * (1.0 - feeding) * alive * 0.45 * sin(uTime * 0.6 + own) * sin(uTime * 0.23 + own * 2.0);
        // the head stays level when the body sits up
        mat3 pose = turnX(rear) * turnY(look) * turnX(nod);
        p = pose * p;
        n = pose * n;
        p += vec3(0.0, mix(0.42, 0.12, swim) - nod * 0.35, body.z * 0.86 + 0.12 + nod * 0.1);
    } else if (part == 5) {
        along = -p.y;
        float front = aBase.z;
        // good climbers have big feet, swimmers have flippers
        float thick = 0.13 + 0.05 * climbing + 0.03 * fat;
        p.xz *= thick * (1.0 + 0.5 * climbing * smoothstep(0.7, 1.0, -p.y));
        p.xz *= mix(vec2(1.0), vec2(0.45, 2.2), swim);
        p.y *= legLength;
        float swing = front * stride * 0.75 * land + water * swim * 0.5 * sin(uTime * 5.0 + own + front);
        // in the air the legs are tucked in, asleep they are folded away
        float tuck = land * moving * hop * 0.35 + crouch * 1.2 * -front + corpse * 0.3 * front;
        float arm = front > 0.0 ? max(smoothstep(0.0, 0.3, rear), full * step(0.0, aSide)) : 0.0;
        p.xz *= 1.0 - 0.25 * arm;
        p.y *= 1.0 - 0.1 * arm;
        mat3 hip = turnX(mix(swing + tuck * front, armAngle(aSide, rear, full, strike, stride), arm)) * turnZ(aSide * (0.12 + 0.9 * swim));
        p = hip * p + vec3(aSide * body.x * 0.62, -body.y * 0.35, front * body.z * 0.5);
        n = hip * n;
    } else if (part == 6) {
        along = -p.z;
        float t = along;
        float size = 0.55 + 0.45 * walking + 0.35 * swim;
        p = vec3(p.xy * mix(0.17, 0.27, swim), p.z * size);
        p.y += (1.0 - swim) * (0.75 * t * t - 0.5 * corpse * t) * size;
        p.x += sin(uTime * 3.2 + own - t * 2.0) * 0.22 * t * t * alive * (1.0 - 0.7 * asleep) * (1.0 - swim);
        p = turnX(rear) * p + vec3(0.0, 0.03 - 0.1 * (1.0 - swim), -body.z * 0.88);
        n = turnX(rear) * n;
    } else if (part == 7) {
        grow = step(0.05, swim);
        p *= swim * (aBase.z < -0.5 ? 0.85 : 0.75);
        p += aBase.z < -0.5 ? vec3(0.0, 0.03, -body.z * 0.88 - (0.7 + 0.45 * walking)) : vec3(0.0, body.y * 0.93, 0.0);
    } else if (part == 8) {
        grow = step(0.03, leafy);
        along = length(p);
        // leaves turn to the sun by day and fold at night
        float size = leafy * 0.95 * (1.0 - 0.45 * baby);
        vec3 fold = vec3(p.x * 0.6, p.y * 0.4, p.z - 0.5 * along);
        p = mix(p, fold, asleep * 0.8) * size;
        p.xz += along * along * 0.09 * vec2(sin(uTime * 1.8 + aSide + own), cos(uTime * 1.5 + aSide)) * alive;
        p += base * body * 0.96;
    } else if (part == 10) {
        // a basket on the back
        grow = step(1.5, worn);
        p = p * vec3(0.85, 0.8, 0.85) + vec3(0.0, body.y * 0.75, -body.z * 0.25);
    } else if (part >= 11) {
        // what it holds stands upright in its right front paw
        // coal (4) and ore (5) are lumps like a stone (1), and copper (6) sits on a stick (2)
        // two things joined: the head sits on top of the other one
        float slot = float(part) - 10.0;
        bool lump = (head > 3.5 && head < 5.5) || head > 6.5, onHead = lump ? slot == 1.0 : slot == head, onHaft = slot == haft || (slot == 1.0 && ((haft > 3.5 && haft < 5.5) || haft > 6.5));
        if (abs(head - 6.0) < 0.5 && haft < 0.5 && slot == 2.0) onHaft = true;
        // a bronze axe looks like one of copper, but for the colour
        if (abs(head - 14.0) < 0.5) { lump = false; onHead = slot == 6.0; if (haft < 0.5 && slot == 2.0) onHaft = true; }
        grow = onHead || onHaft ? 1.0 : 0.0;
        float size = part == 11 ? (abs(head - 8.0) < 0.5 ? 0.5 : 0.75) : part == 13 ? 1.15 : 1.5;
        mat3 tilt = turnX(rear + 0.35 + strike);
        vec3 top = onHead && haft > 0.5 && slot < 4.0 ? vec3(0.0, haft > 1.5 && haft < 3.5 ? 1.2 : 0.35, 0.0) : vec3(0.0);
        p = tilt * ((p - vec3(0.0, 0.2, 0.0)) * size + top);
        n = tilt * n;
        p += turnX(armAngle(1.0, rear, full, strike, stride)) * turnZ(0.12) * vec3(0.0, -legLength * 0.9, 0.0)
            + vec3(body.x * 0.62, -body.y * 0.35, body.z * 0.5);
    } else {
        grow = step(0.12, armor);
        float size = smoothstep(0.1, 0.65, armor);
        p = p * vec3(0.17, 0.42, 0.17) * size + base * body * 0.97;
    }

    // sitting up, everything but the hind legs turns around the hips
    if (part != 5 || aBase.z > 0.0) {
        vec3 hips = vec3(0.0, -body.y * 0.35, -body.z * 0.5);
        p = turnX(-rear) * (p - hips) + hips;
        n = turnX(-rear) * n;
    }

    // the whole spine swings when swimming
    float wave = water * alive * (0.35 + 0.65 * swim);
    p.x += wave * sin(uTime * 7.0 + own + p.z * 1.7) * 0.13 * (1.2 - p.z);

    // stretch in the air, squash on landing
    float squash = 1.0 + land * moving * 0.18 * (hop - 0.4);
    p.y *= squash;
    p.xz /= sqrt(squash);

    // body height: standing on its legs, afloat, or lying on its side
    float stand = (legLength * (1.0 - crouch) + body.y * 0.35) * squash;
    float height = mix(stand + moving * hop * 0.85 * uHop, -0.12 + 0.06 * sin(uTime * 2.2 + own), water);
    if (corpse > 0.5) {
        // on its back, legs in the air, until it sinks into the ground
        mat3 fall = turnZ(2.85);
        p = fall * p;
        n = fall * n;
        p.y *= 0.8;
        height = body.y * 0.75 - 0.9 * (1.0 - aLook.w);
        p *= 0.45 + 0.55 * aLook.w;
    }
    p.y += height;
    vec3 ground = mix(aPrevious.xyz, aCurrent.xyz, uBlend);
    // from orbit they are drawn a little bigger, or they would hardly be seen
    p *= grow * (0.92 + 0.5 * smoothstep(8.0, 35.0, distance(uEye, ground)));

    vec3 up = normalize(ground);
    vec3 forward = aHeading.xyz - up * dot(aHeading.xyz, up);
    forward = length(forward) < 0.01 ? normalize(cross(up, vec3(1.0, 0.0, 0.3))) : normalize(forward);
    vec3 right = cross(up, forward);
    vec3 world = ground + aCurrent.w * (right * p.x + up * p.y + forward * p.z);

    vNormal = right * n.x + up * n.y + forward * n.z;
    vWorld = world;
    vLocal = position;
    vColor = aColor.rgb;
    vTraits = aTraits;
    vPart = part == 11 && ((head > 3.5 && head < 5.5) || head > 6.5) ? head + 10.0 : part == 16 && head > 13.5 ? 24.0 : aPart;
    vWorn = worn;
    vCorpse = corpse * (2.0 - aLook.y);
    vSelected = bit(state, 4.0);
    vSick = bit(state, 16.0);
    vEffect = floor(state / 32.0);
    vPattern = aLook.z;
    vSign = aHands.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);

#ifndef SHADOW_PASS
    vec4 worldPosition = vec4(world, 1.0);
    vec3 transformedNormal = (viewMatrix * vec4(normalize(vNormal), 0.0)).xyz;
    #include <shadowmap_vertex>
#endif
}
