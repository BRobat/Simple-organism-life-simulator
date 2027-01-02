uniform vec3 uSunDirection;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vRound;
varying vec3 vPart;
varying vec2 vStep;
varying float vAlong;
flat varying vec3 vColor;
flat varying vec4 vKind;
flat varying vec3 vState;

#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>

// A line between two colours, as sharp as the screen allows.
float above(float edge, float x) {
    float soft = max(fwidth(x), 1e-4) * 0.5;
    return smoothstep(edge - soft, edge + soft, x);
}

void main() {
    // the genes set the color, but whatever catches light has to be green
    vec3 own = pow(max(vColor, 0.0), vec3(1.7)) * 0.62 + 0.03;
    vec3 leaf = mix(vec3(0.05, 0.16, 0.035), own, 0.42);
    leaf = mix(vec3(dot(leaf, vec3(0.33))), leaf, 0.85);
    // flowers and fruit stand out against their own leaves
    vec3 bright = pow(clamp(vec3(vColor.g, vColor.b, vColor.r) * 1.25 + vec3(0.12, -0.12, 0.05), 0.0, 1.0), vec3(1.6)) * 0.85 + 0.03;
    vec3 color = leaf * (0.62 + 0.6 * vAlong);

    float crown = above(-0.3, vStep.y);
    if (vKind.y > 0.5) color = mix(vec3(0.13, 0.085, 0.05), color, crown);
    if (vKind.x > 0.5) {
        // the poisonous ones carry spots
        vec3 spot = sin(vRound * vec3(9.0, 7.0, 9.0) + vState.y * 40.0);
        vec3 cap = mix(own * 1.15, vec3(0.8, 0.76, 0.66), step(0.25, vState.x) * above(0.3, spot.x * spot.y * spot.z) * step(2.2, vStep.y));
        color = mix(vec3(0.62, 0.56, 0.45), mix(vec3(0.5, 0.44, 0.34), cap, above(1.5, vStep.y)), crown);
    }
    if (vKind.z > 0.5) color = mix(mix(color, mix(bright, vec3(0.8), 0.25), above(1.15, vStep.y)), vec3(0.75, 0.5, 0.06), above(3.0, vStep.y));
    if (vKind.w > 0.5) color = mix(color, vec3(0.42, 0.03, 0.06), above(2.6, vStep.y));
    color = mix(color, leaf * (0.62 + 0.6 * vAlong), above(0.1, vPart.x));
    color = mix(color, vec3(0.7, 0.66, 0.5), above(0.96, vPart.y));
    color = mix(color, bright, above(0.96, vPart.z));

    vec3 normal = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);
    // leaves are thin, and lit from both sides
    bool thin = vPart.x > 0.5 || (vKind.z + vKind.w > 0.5 && vStep.y > 1.2);
    if (thin) normal = dot(normal, view) < 0.0 ? -normal : normal;

    vec3 up = normalize(vWorld);
    float day = smoothstep(-0.15, 0.25, dot(up, uSunDirection));
    float wrap = thin ? 0.7 : 0.3;
    float sun = max(0.0, (dot(normal, uSunDirection) + wrap) / (1.0 + wrap)) * day * getShadowMask();
    float sky = 0.5 + 0.5 * dot(normal, up);
    vec3 light = vec3(1.4, 1.27, 1.06) * sun + mix(vec3(0.1, 0.08, 0.06), vec3(0.2, 0.26, 0.36), sky) * (0.45 + 0.55 * day)
        + 0.1 * max(0.0, dot(normal, view));
    vec3 lit = color * light;

    float rim = pow(1.0 - max(0.0, dot(normal, view)), 3.0);
    if (vState.z > 0.5) lit += vec3(0.0, 1.0, 0.4) * (0.08 + rim);

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
