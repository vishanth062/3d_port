import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import type { Object3D } from 'three';

interface ShaderWarmupProps {
  /** Called once the opening view can be drawn without waiting for a shader. */
  onReady: () => void;
}

/**
 * Compiles shaders without blocking the page. The canvas should not render until
 * `onReady`, because drawing with an unfinished shader stalls the main thread.
 */
export function ShaderWarmup({ onReady }: ShaderWarmupProps) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    // Objects that are hidden at first can carry lights, and the number of lights is part
    // of every lit shader. Compile that variant too, or scrolling to them would stutter.
    const compileWithHiddenObjects = () => {
      const hidden: Object3D[] = [];
      scene.traverse((object) => {
        if (!object.visible) hidden.push(object);
      });
      if (hidden.length === 0) return;
      for (const object of hidden) object.visible = true;
      void gl.compileAsync(scene, camera);
      for (const object of hidden) object.visible = false;
    };

    void gl.compileAsync(scene, camera).then(() => {
      if (cancelled) return;
      onReady();
      timer = window.setTimeout(compileWithHiddenObjects, 1500);
    });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [gl, scene, camera, onReady]);

  return null;
}
