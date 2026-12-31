uniform vec3 uSunDirection;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vColor;
varying vec4 vTraits;
varying vec3 vGaze;
varying float vLid;
varying float vPart;
varying float vWorn;
varying float vCorpse;
varying float vSelected;
varying float vEffect;
varying float vSick;
varying float vPattern;
varying float vSign;

#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>

void main() {
    int part = int(vPart + 0.5);
    float armor = vTraits.y;
    float diet = vTraits.z;

    // One flat color from the genes, a pale belly and a darker shade for the rest. Nothing else.
    vec3 skin = pow(max(vColor, 0.0), vec3(1.7));
    skin = mix(vec3(dot(skin, vec3(0.33))), skin, 0.8) * 0.62 + 0.03;
    vec3 dark = skin * 0.45;
    vec3 color = skin;

    if (part == 0) {
        color = mix(color, dark, smoothstep(0.3, 0.32, armor) * smoothstep(0.24, 0.26, vLocal.y));
        color = mix(color, mix(skin, vec3(0.8), 0.45), 1.0 - smoothstep(-0.4, -0.38, vLocal.y));
    } else if (part == 2) {
        // plain dark eyes with a glint, and amber ones for the hunters
        vec3 eye = normalize(vLocal);
        color = mix(vec3(0.012), vec3(0.8, 0.42, 0.02), step(0.55, diet) * step(0.3, acos(clamp(dot(eye, vGaze), -1.0, 1.0))));
        color = mix(color, vec3(0.9), step(0.93, dot(eye, normalize(vGaze + vec3(0.25, 0.55, 0.0)))));
        color = mix(color, dark, step(1.0 - 2.0 * vLid, eye.y));
    } else if (part == 4 || part == 9) {
        color = vec3(0.72, 0.68, 0.58);
    } else if (part == 8) {
        color = vec3(0.07, 0.3, 0.04);
    } else if (part == 11) {
        color = vec3(0.2, 0.2, 0.21);
    } else if (part == 12) {
        color = vec3(0.2, 0.11, 0.05);
    } else if (part == 13) {
        color = vec3(0.75, 0.7, 0.58);
    } else if (part == 14) {
        color = vec3(0.012, 0.012, 0.015);
    } else if (part == 15) {
        color = vec3(0.08, 0.32, 0.24);
    } else if (part == 16) {
        color = vec3(0.65, 0.22, 0.07);
    } else if (part == 17) {
        color = vec3(0.3, 0.2, 0.13);
    } else if (part == 18) {
        color = vec3(0.09, 0.1, 0.12);
    } else if (part == 19) {
        color = vec3(0.5, 0.17, 0.08);
    } else if (part == 10 || part == 20 || part == 22) {
        color = vec3(0.42, 0.3, 0.1) * (0.75 + 0.25 * step(0.5, fract(vLocal.y * 9.0)));
    } else if (part == 21 || part == 23) {
        color = vec3(0.2, 0.1, 0.05);
    } else if (part == 24) {
        color = vec3(0.6, 0.4, 0.1);
    } else if (part == 3 || part == 5 || part == 7) {
        color = mix(skin, dark, 0.4);
    }

    // a cloak of hide over the back
    if (part == 0 && vWorn > 0.5 && vWorn < 1.5 && vLocal.y > -0.25 + 0.1 * sin(vLocal.z * 14.0) && vLocal.z < 0.45) color = vec3(0.2, 0.1, 0.05);

    // the sign of its people, painted around the chest and over the head
    if (vSign > 0.5) {
        vec3 paint = clamp(abs(fract(vSign + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
        float band = part == 0 ? step(0.2, vLocal.z) * step(vLocal.z, 0.42) : part == 1 ? step(abs(vLocal.x), 0.16) * step(0.1, vLocal.y) : 0.0;
        color = mix(color, paint * 0.75 + 0.04, band);
    }

    // the sick are pale, with purple spots
    if (vSick > 0.5 && part != 2 && part < 11) {
        color = mix(color, vec3(0.42, 0.45, 0.3), 0.55);
        vec3 spot = sin(vLocal * 7.0 + vPattern * 40.0);
        color = mix(color, vec3(0.28, 0.02, 0.22), step(0.32, spot.x * spot.y * spot.z));
    }
    // the dead lose their color and end up as pale as bone
    if (vCorpse > 0.5) color = mix(mix(vec3(dot(color, vec3(0.33))), color, 0.35), vec3(0.62, 0.57, 0.46), smoothstep(1.0, 1.6, vCorpse) * 0.85 + 0.1);

    vec3 normal = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);
    // fins and leaves are lit from both sides
    if (part == 7 || part == 8) normal = dot(normal, view) < 0.0 ? -normal : normal;

    vec3 up = normalize(vWorld);
    float day = smoothstep(-0.15, 0.25, dot(up, uSunDirection));
    // light bleeds a little around soft bodies, and through thin leaves
    float wrap = part == 7 || part == 8 ? 0.6 : 0.25;
    float sun = max(0.0, (dot(normal, uSunDirection) + wrap) / (1.0 + wrap)) * day * getShadowMask();
    float sky = 0.5 + 0.5 * dot(normal, up);
    vec3 light = vec3(1.4, 1.27, 1.06) * sun + mix(vec3(0.1, 0.08, 0.06), vec3(0.2, 0.26, 0.36), sky) * (0.45 + 0.55 * day)
        + 0.16 * max(0.0, dot(normal, view));
    vec3 lit = color * light;
    float rim = pow(1.0 - max(0.0, dot(normal, view)), 3.0);
    lit += skin * rim * 0.25 * (0.3 + 0.7 * day) * step(vCorpse, 0.5);

    // what just happened to it: attacked someone, got hurt, gave birth
    if (vEffect > 2.5) lit += vec3(0.02, 0.3, 0.06) * (0.4 + rim);
    else if (vEffect > 1.5) lit += vec3(0.5, 0.42, 0.38) * (0.4 + rim);
    else if (vEffect > 0.5) lit += vec3(0.4, 0.01, 0.01) * (0.4 + rim);

    if (vSelected > 0.5) lit += vec3(0.0, 1.0, 0.4) * (0.08 + rim);

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
