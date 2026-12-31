uniform vec3 uSunDirection;

varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vColor;
varying float vPart;
varying float vSelected;
varying float vAlong;
varying float vFungus;
varying float vWood;
varying float vPoison;
varying float vSeed;

#include <common>
#include <packing>
#include <bsdfs>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>

void main() {
    int part = int(vPart + 0.5);

    // the genes set the color, but whatever catches light has to be green
    vec3 own = pow(max(vColor, 0.0), vec3(1.7)) * 0.62 + 0.03;
    vec3 leaf = mix(vec3(0.05, 0.16, 0.035), own, 0.42);
    leaf = mix(vec3(dot(leaf, vec3(0.33))), leaf, 0.85);
    // flowers and fruit stand out against their own leaves
    vec3 bright = pow(clamp(vec3(vColor.g, vColor.b, vColor.r) * 1.25 + vec3(0.12, -0.12, 0.05), 0.0, 1.0), vec3(1.6)) * 0.85 + 0.03;
    vec3 color = leaf * (0.62 + 0.6 * vAlong);

    if (part == 0) {
        color = mix(color, vec3(0.13, 0.085, 0.05), vWood);
        color = mix(color, vec3(0.62, 0.56, 0.45), vFungus);
    } else if (part == 4) {
        // the poisonous ones carry spots
        color = mix(own * 1.15, vec3(0.5, 0.44, 0.34), step(vLocal.y, 0.11) * step(length(vLocal.xz), 0.99));
        vec3 spot = sin(vLocal * vec3(9.0, 7.0, 9.0) + vSeed * 40.0);
        color = mix(color, vec3(0.8, 0.76, 0.66), step(0.25, vPoison) * step(0.3, spot.x * spot.y * spot.z) * step(0.12, vLocal.y));
    } else if (part == 6) {
        color = vec3(0.7, 0.66, 0.5);
    } else if (part == 7) {
        color = bright;
    } else if (part == 8) {
        color = mix(vec3(0.42, 0.03, 0.06), leaf * 1.3, smoothstep(0.75, 1.05, length(vLocal.xy)));
    } else if (part == 9) {
        color = mix(vec3(0.75, 0.5, 0.06), mix(bright, vec3(0.8), 0.25), smoothstep(0.1, 0.25, vLocal.y));
    }

    vec3 normal = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);
    bool thin = part == 3 || part == 8 || part == 9;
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
    if (vSelected > 0.5) lit += vec3(0.0, 1.0, 0.4) * (0.08 + rim);

    gl_FragColor = vec4(lit, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
