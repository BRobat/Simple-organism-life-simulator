uniform vec3 uSunDirection;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vRest;
varying vec3 vFace;
varying vec4 vTissue;
flat varying vec3 vColor;
flat varying vec4 vTraits;
flat varying vec4 vState;
flat varying vec4 vMarks;
flat varying vec4 vFaceX;
flat varying vec4 vFaceY;
flat varying vec2 vEyes;

#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>

// A line between two colours, as sharp as the screen allows.
float above(float edge, float x) {
    float soft = max(fwidth(x), 1e-4) * 0.7;
    return smoothstep(edge - soft, edge + soft, x);
}

void main() {
    int thing = int(vMarks.w + 0.5);
    float armor = vTraits.y, diet = vTraits.z;
    float dead = vState.x, selected = vState.y, effect = vState.z, sick = vState.w, worn = vMarks.z;
    vec3 normal = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);

    // One flat color from the genes, a pale belly and a darker shade for the rest. Nothing else.
    vec3 skin = pow(max(vColor, 0.0), vec3(1.7));
    skin = mix(vec3(dot(skin, vec3(0.33))), skin, 0.8) * 0.62 + 0.03;
    vec3 dark = skin * 0.45;
    vec3 color = skin;
    float eyes = 0.0, leaf = 0.0;

    if (thing == 0) {
        // on the unit ball of the body, and on that of the head
        vec3 at = vRest / vec3(0.68, 0.66, 0.95), face = vFace;
        float onHead = smoothstep(0.3, 0.7, vTissue.x), limb = smoothstep(0.0, 1.0, vTissue.y), trunk = (1.0 - smoothstep(0.3, 0.7, vTissue.x + vTissue.z)) * (1.0 - smoothstep(0.02, 0.3, vTissue.y));
        color = mix(color, dark, above(0.25, at.y) * smoothstep(0.3, 0.32, armor) * trunk);
        color = mix(color, mix(skin, vec3(0.8), 0.45), (1.0 - above(-0.4, at.y)) * trunk);
        color = mix(color, mix(skin, dark, 0.4), limb);

        // a cloak of hide over the back
        if (worn > 0.5 && worn < 1.5) color = mix(color, vec3(0.2, 0.1, 0.05), above(-0.25 + 0.1 * sin(at.z * 14.0), at.y) * (1.0 - above(0.45, at.z)) * step(-1.0, at.z) * step(0.5, trunk));

        // the sign of its people, painted around the chest and over the head
        if (vMarks.y > 0.5) {
            vec3 paint = clamp(abs(fract(vMarks.y + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            float chest = above(0.2, at.z) * (1.0 - above(0.42, at.z)) * step(0.5, trunk);
            float brow = (1.0 - above(0.16, abs(face.x))) * above(0.1, face.y) * step(0.5, onHead);
            color = mix(color, paint * 0.75 + 0.04, max(chest, brow));
        }

        color = mix(color, vec3(0.72, 0.68, 0.58), above(0.5, vTissue.z));
        leaf = above(0.12, vTissue.w);
        color = mix(color, vec3(0.07, 0.3, 0.04), leaf);

        // Plain dark eyes with a glint, and amber ones for the hunters. They are painted on as if they were balls.
        float side = face.x < 0.0 ? -1.0 : 1.0, size = vFaceY.w;
        vec3 socket = normalize(vec3(sin(vEyes.x) * side, 0.42, cos(vEyes.x)));
        // the same muzzle as in the vertex shader
        float muzzle = smoothstep(0.1, 1.0, socket.z);
        vec3 centre = vec3(socket.x * (1.0 - (0.12 + 0.3 * diet) * muzzle), socket.y * (1.0 - (0.12 + 0.3 * diet) * muzzle) - 0.16 * muzzle, socket.z * (1.0 + (0.12 + 0.4 * diet) * muzzle));
        vec3 off = (face - centre) / size;
        off -= socket * dot(off, socket);
        float rim = length(off);
        eyes = (1.0 - above(1.0, rim)) * step(0.5, vTissue.x);
        if (eyes > 0.0) {
            vec3 eye = normalize(off + socket * sqrt(max(0.0, 1.0 - rim * rim)));
            vec3 gaze = normalize(socket * vec3(1.0, 0.35, 1.0) + vec3(vEyes.y, 0.0, 0.45));
            vec3 iris = mix(vec3(0.012), vec3(0.8, 0.42, 0.02), step(0.55, diet) * above(0.3, acos(clamp(dot(eye, gaze), -1.0, 1.0))));
            iris = mix(iris, vec3(0.9), above(0.93, dot(eye, normalize(gaze + vec3(0.25, 0.55, 0.0)))));
            iris = mix(iris, dark, step(1.0 - 2.0 * vFaceX.w, eye.y));
            color = mix(color, iris, eyes);
            normal = normalize(mix(normal, mat3(vFaceX.xyz, vFaceY.xyz, cross(vFaceX.xyz, vFaceY.xyz)) * eye, eyes));
        }
    } else if (thing == 11) {
        color = vec3(0.2, 0.2, 0.21);
    } else if (thing == 12) {
        color = vec3(0.2, 0.11, 0.05);
    } else if (thing == 13) {
        color = vec3(0.75, 0.7, 0.58);
    } else if (thing == 14) {
        color = vec3(0.012, 0.012, 0.015);
    } else if (thing == 15) {
        color = vec3(0.08, 0.32, 0.24);
    } else if (thing == 16) {
        color = vec3(0.65, 0.22, 0.07);
    } else if (thing == 17) {
        color = vec3(0.3, 0.2, 0.13);
    } else if (thing == 18) {
        color = vec3(0.09, 0.1, 0.12);
    } else if (thing == 19) {
        color = vec3(0.5, 0.17, 0.08);
    } else if (thing == 10 || thing == 20 || thing == 22) {
        color = vec3(0.42, 0.3, 0.1) * (0.75 + 0.25 * step(0.5, fract(vRest.y * 9.0)));
    } else if (thing == 21 || thing == 23) {
        color = vec3(0.2, 0.1, 0.05);
    } else if (thing == 24) {
        color = vec3(0.6, 0.4, 0.1);
    }

    // the sick are pale, with purple spots
    if (sick > 0.5 && thing == 0 && eyes < 0.5) {
        color = mix(color, vec3(0.42, 0.45, 0.3), 0.55);
        vec3 spot = sin(vRest * 10.0 + vMarks.x * 40.0);
        color = mix(color, vec3(0.28, 0.02, 0.22), step(0.32, spot.x * spot.y * spot.z));
    }
    // the dead lose their color and turn to earth, so that they do not stand out among the living
    if (dead > 0.5) color = mix(mix(vec3(dot(color, vec3(0.33))), color, 0.6) * 0.6, vec3(0.11, 0.065, 0.035), smoothstep(1.0, 1.5, dead) * 0.85 + 0.1);

    // leaves are lit from both sides
    if (leaf > 0.5 && dot(normal, view) < 0.0) normal = -normal;

    vec3 up = normalize(vWorld);
    float day = smoothstep(-0.15, 0.25, dot(up, uSunDirection));
    // light bleeds a little around soft bodies, and through thin leaves
    float wrap = mix(0.25, 0.6, leaf);
    float sun = max(0.0, (dot(normal, uSunDirection) + wrap) / (1.0 + wrap)) * day * getShadowMask();
    float sky = 0.5 + 0.5 * dot(normal, up);
    vec3 light = vec3(1.4, 1.27, 1.06) * sun + mix(vec3(0.1, 0.08, 0.06), vec3(0.2, 0.26, 0.36), sky) * (0.45 + 0.55 * day)
        + 0.16 * max(0.0, dot(normal, view));
    vec3 lit = color * light;
    float rim = pow(1.0 - max(0.0, dot(normal, view)), 3.0);
    lit += skin * rim * 0.25 * (0.3 + 0.7 * day) * step(dead, 0.5);

    // what just happened to it: attacked someone, got hurt, gave birth
    if (effect > 2.5) lit += vec3(0.02, 0.3, 0.06) * (0.4 + rim);
    else if (effect > 1.5) lit += vec3(0.5, 0.42, 0.38) * (0.4 + rim);
    else if (effect > 0.5) lit += vec3(0.4, 0.01, 0.01) * (0.4 + rim);

    if (selected > 0.5) lit += vec3(0.0, 1.0, 0.4) * (0.08 + rim);

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
