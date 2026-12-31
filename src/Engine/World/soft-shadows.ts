import * as THREE from 'three'

const FROM = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', TO = '#elif defined( SHADOWMAP_TYPE_VSM )'

/**
 * Replaces the filter of THREE.PCFSoftShadowMap, whose edges show the pixels of the shadow map. This one weighs the
 * same number of samples, 4 x 4, with a cubic B-spline, so light fades to shadow without any steps.
 */
export function smoothShadows(): void {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment, from = chunk.indexOf(FROM), to = chunk.indexOf(TO)
    if (from < 0 || to < from) return console.warn('This version of three.js filters shadows in another way')
    THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, from) + `${FROM}

            vec2 at = shadowCoord.xy * shadowMapSize - 0.5;
            vec2 f = fract( at ), g = 1.0 - f;
            vec2 first = ( floor( at ) - 0.5 ) / shadowMapSize;
            vec2 weights[ 4 ];
            weights[ 0 ] = g * g * g / 6.0;
            weights[ 1 ] = ( 4.0 - 6.0 * f * f + 3.0 * f * f * f ) / 6.0;
            weights[ 2 ] = ( 4.0 - 6.0 * g * g + 3.0 * g * g * g ) / 6.0;
            weights[ 3 ] = f * f * f / 6.0;
            shadow = 0.0;
            for ( int y = 0; y < 4; y ++ ) {
                for ( int x = 0; x < 4; x ++ ) {
                    vec2 uv = first + vec2( x, y ) / shadowMapSize;
                    shadow += weights[ x ].x * weights[ y ].y * texture2DCompare( shadowMap, uv, shadowCoord.z );
                }
            }

        ` + chunk.slice(to)
}
