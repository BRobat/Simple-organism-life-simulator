uniform vec3 uSunDirection;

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

void main() {
    vec3 local = normalize(vLocal);
    vec3 color = vColor;
    float diet = vTraits.z;

    if (vPart < 0.5 && vCorpse < 0.5) {
        // leaves on the back of those who live off the sun
        float leaf = smoothstep(0.15, 0.5, vTraits.w) * smoothstep(0.35, 0.6, local.y + 0.12 * sin(local.x * 14.0) * sin(local.z * 14.0));
        color = mix(color, vec3(0.08, 0.45, 0.06), leaf);
        // pale belly
        color = mix(color, color * 0.5 + 0.4, smoothstep(-0.35, -0.8, local.y));

        // the sick turn pale and get purple spots
        if (vSick > 0.5) {
            float spots = sin(local.x * 11.0) * sin(local.y * 11.0 + 1.0) * sin(local.z * 11.0);
            color = mix(mix(color, vec3(0.45, 0.5, 0.3), 0.5), vec3(0.35, 0.0, 0.3), smoothstep(0.25, 0.4, spots));
        }

        if (local.z > 0.0) {
            vec2 face = local.xy;
            vec2 eye = vec2(abs(face.x) - 0.34, face.y - 0.18);
            // meat eaters frown
            float brow = eye.y - 0.13 + diet * 0.28 * (0.16 - eye.x) * 2.0;
            float open = vAsleep > 0.5 ? smoothstep(0.05, 0.02, abs(eye.y)) : step(brow, 0.0);
            float white = step(length(eye), 0.2) * open;
            float pupil = step(length(eye - vec2(-0.04, 0.0)), 0.1) * open;
            color = mix(color, vec3(vAsleep > 0.5 ? 0.03 : 0.95), white);
            color = mix(color, vec3(0.02), pupil);

            // a smile that turns into a wide mouth with fangs
            vec2 mouth = vec2(face.x, face.y + 0.3 - face.x * face.x * mix(0.9, -0.4, diet));
            float lips = step(abs(mouth.x), 0.26) * step(abs(mouth.y), 0.035 + 0.06 * diet);
            float fang = step(0.55, diet) * step(abs(abs(mouth.x) - 0.14), 0.045) * step(-0.03, mouth.y);
            color = mix(color, mix(vec3(0.05, 0.01, 0.01), vec3(0.95), fang), lips);
        }
    }
    if (vPart > 0.5) color *= 0.75;
    if (vCorpse > 0.5) color = mix(vec3(dot(color, vec3(0.33))), color, 0.35) * 0.35;

    vec3 normal = normalize(vNormal);
    vec3 view = normalize(cameraPosition - vWorld);
    float day = smoothstep(-0.15, 0.25, dot(normalize(vWorld), uSunDirection));
    float sun = max(0.0, dot(normal, uSunDirection)) * day;
    vec3 light = vec3(0.95, 0.92, 0.85) * sun + vec3(0.12, 0.15, 0.2) + 0.18 * max(0.0, dot(normal, view));
    color *= light;

    // what just happened to it: attacked someone, got hurt, gave birth
    if (vEffect > 2.5) color += vec3(0.05, 0.5, 0.1);
    else if (vEffect > 1.5) color += vec3(0.6, 0.55, 0.5);
    else if (vEffect > 0.5) color += vec3(0.55, 0.02, 0.02);

    if (vSelected > 0.5) color += vec3(0.0, 1.0, 0.4) * (0.15 + pow(1.0 - max(0.0, dot(normal, view)), 1.5));

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
