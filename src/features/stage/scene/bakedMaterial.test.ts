import { ShaderLib } from 'three';
import { describe, expect, it } from 'vitest';
import { SHADER_ANCHORS } from './bakedMaterial';

// The clay material patches three's MeshBasicMaterial shaders with String.replace, which
// fails silently when the text is gone. A three upgrade that rewrites these chunks must fail here.
describe('baked material shader anchors', () => {
  it('the vertex anchor exists, once, in ShaderLib.basic', () => {
    expect(ShaderLib.basic.vertexShader.split(SHADER_ANCHORS.vertex)).toHaveLength(2);
  });

  it('the fragment anchor exists, once, in ShaderLib.basic', () => {
    expect(ShaderLib.basic.fragmentShader.split(SHADER_ANCHORS.fragment)).toHaveLength(2);
  });
});
