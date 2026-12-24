import * as THREE from 'three/webgpu';
import {
  pass, mrt, output, normalView, packNormalToRGB, unpackRGBToNormal, sample,
  renderOutput, uniform, vec3, vec4, float, mix, dot, smoothstep, screenUV, length, clamp, Fn,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { film } from 'three/addons/tsl/display/FilmNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { smoothAO } from './smoothAO.js';

/**
 * Cinematic post chain, all in TSL on the WebGPU renderer:
 * scene (+normals MRT) -> GTAO contact shadows -> bloom -> tone mapping (renderer) -> grading -> vignette -> grain -> SMAA.
 */
export function createPipeline(renderer, scene, camera, opts = {}) {
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;

  const scenePass = pass(scene, camera, { samples: opts.samples ?? 0 });
  // Normals are blended, so that see-through things (wheel dust) can leave them untouched with a zero alpha.
  scenePass.setMRT(mrt({ output, normal: packNormalToRGB(normalView) })
    .setBlendMode('normal', new THREE.BlendMode(THREE.NormalBlending)));

  const sceneColor = scenePass.getTextureNode('output');
  const sceneDepth = scenePass.getTextureNode('depth');
  const sceneNormalTex = scenePass.getTextureNode('normal');
  const sceneNormal = sample((uv) => unpackRGBToNormal(sceneNormalTex.sample(uv)));

  const params = {
    aoStrength: uniform(opts.aoStrength ?? 0.75),
    bloomStrength: opts.bloomStrength ?? 0.14,
    saturation: uniform(opts.saturation ?? 0.98),
    contrast: uniform(opts.contrast ?? 1.08),
    lift: uniform(new THREE.Color(opts.lift ?? 0x0b0606)),
    gain: uniform(new THREE.Color(opts.gain ?? 0xfff3e6)),
    vignette: uniform(opts.vignette ?? 0.32),
    grain: uniform(opts.grain ?? 0.035),
  };

  // Ground-truth AO, applied as a soft multiply so it reads as contact shadow, not dirt.
  const aoPass = ao(sceneDepth, sceneNormal, camera);
  aoPass.radius.value = opts.aoRadius ?? 0.6;
  aoPass.resolutionScale = 0.5;
  const aoValue = smoothAO(aoPass.getTextureNode(), sceneDepth, sceneNormal, camera, aoPass.resolutionScale).r;
  // Fade AO out with distance: it is a contact effect, and on far terrain (km away) depth precision
  // turns it into a dotted grid pattern.
  // getViewZNode uses the scene camera's near/far (cameraNear/cameraFar here would be the post quad's).
  const viewDist = scenePass.getViewZNode().negate();
  const aoFade = smoothstep(400.0, 150.0, viewDist);
  const lit = sceneColor.rgb.mul(mix(float(1), aoValue, params.aoStrength.mul(aoFade)));

  const bloomPass = bloom(vec4(lit, 1), params.bloomStrength, 0.5, 0.95);
  const hdr = vec4(lit.add(bloomPass.rgb), 1);

  // Tone map + sRGB with the renderer settings, then grade in display space.
  const display = renderOutput(hdr);

  const graded = Fn(() => {
    let c = display.rgb;
    c = c.mul(params.gain).add(params.lift.mul(float(1).sub(c)));
    // Contrast on the brightness only: channel by channel it took the blue out of everything dark, and shade turned red.
    const weights = vec3(0.2126, 0.7152, 0.0722), before = dot(c, weights).max(0.001);
    const luma = before.sub(0.5).mul(params.contrast).add(0.5).max(before.mul(0.8));
    c = c.mul(luma.div(before));
    c = mix(vec3(luma), c, params.saturation);
    // Split tone: cool shadows, warm highlights.
    c = c.add(mix(vec3(-0.012, -0.004, 0.018), vec3(0.018, 0.006, -0.014), smoothstep(0.15, 0.85, luma)));
    const d = length(screenUV.sub(0.5).mul(vec3(1.0, 0.75, 0).xy));
    c = c.mul(mix(float(1), smoothstep(0.85, 0.25, d), params.vignette));
    return vec4(clamp(c, 0, 1), 1);
  })();

  const grained = film(graded, params.grain);
  pipeline.outputNode = smaa(grained);

  return { pipeline, params, aoPass };
}
