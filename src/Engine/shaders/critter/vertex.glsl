attribute float aPart;   // 0 body, 1 tail and fins
attribute float aSpike;  // 1 on vertices that armor pulls into spikes

attribute vec4 aPrevious; // position, hop phase advanced since the previous snapshot
attribute vec4 aCurrent;  // position, radius
attribute vec4 aHeading;  // direction, hop phase
attribute vec4 aColor;    // rgb, state bits
attribute vec4 aTraits;   // swimming, armor, diet, photosynthesis

uniform float uBlend;     // 0 at the previous snapshot, 1 at the current one
uniform float uTime;
uniform float uHop;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vColor;
varying vec4 vTraits;
varying float vPart;
varying float vCorpse;
varying float vSelected;
varying float vAsleep;
varying float vEffect;
varying float vSick;

float bit(float state, float value) {
    return mod(floor(state / value), 2.0);
}

void main() {
    float state = aColor.w;
    float water = bit(state, 1.0);
    vCorpse = bit(state, 2.0);
    vSelected = bit(state, 4.0);
    vAsleep = bit(state, 8.0);
    vSick = bit(state, 16.0);
    vEffect = floor(state / 32.0);

    vec3 ground = mix(aPrevious.xyz, aCurrent.xyz, uBlend);
    vec3 up = normalize(ground);

    // Beyond the horizon: drop it before it costs any pixels.
    if (dot(up, normalize(cameraPosition - ground)) < -0.35) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }

    vec3 forward = aHeading.xyz - up * dot(aHeading.xyz, up);
    forward = length(forward) < 0.01 ? normalize(cross(up, vec3(1.0, 0.0, 0.3))) : normalize(forward);
    vec3 right = cross(up, forward);

    float radius = aCurrent.w;
    float swim = smoothstep(0.25, 0.8, aTraits.x);
    float hop = abs(sin(aHeading.w - aPrevious.w * (1.0 - uBlend)));
    float land = (1.0 - water) * (1.0 - vCorpse);

    vec3 p = position * (1.0 + 0.45 * aTraits.y * aSpike * (1.0 - aPart));
    vec3 n = normal;
    if (aPart > 0.5) {
        // fins grow with the swimming trait, and the tail wags
        p = mix(vec3(0.0), p, swim);
        p.x += sin(uTime * 9.0 + aHeading.w) * 0.35 * swim * step(p.z, -0.9) * (0.25 + water);
    }

    // stretch in the air, squash on landing
    float squash = 1.0 + land * 0.28 * (hop - 0.45);
    vec3 shape = vec3((1.0 - 0.22 * swim) / sqrt(squash), squash, (1.0 + 0.4 * swim) / sqrt(squash));
    shape = mix(shape, vec3(1.15, 0.16, 1.15), vCorpse);
    p *= shape;
    n = normalize(n / shape);

    float lift = mix(0.85, 0.12, vCorpse) + land * hop * 1.5 * uHop;
    lift -= water * (0.6 + 0.12 * sin(uTime * 3.0 + aHeading.w)) * (1.0 - vCorpse);

    vec3 world = ground + up * radius * lift + radius * (right * p.x + up * p.y + forward * p.z);

    vNormal = right * n.x + up * n.y + forward * n.z;
    vWorld = world;
    vLocal = position;
    vColor = aColor.rgb;
    vTraits = aTraits;
    vPart = aPart;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
