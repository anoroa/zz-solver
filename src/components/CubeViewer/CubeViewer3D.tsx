import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { faceletIndexAt, type FaceletCube, type Vec3 } from '../../cube';
import { COLOR_META } from '../../ui/colorScheme';
import { Icon } from '../ui/Icon';
import './CubeViewer3D.css';

export interface CubeViewer3DProps {
  colors: FaceletCube;
}

/**
 * Order of the six material slots of a Three.js BoxGeometry:
 * +x, -x, +y, -y, +z, -z.
 */
const BOX_FACE_NORMALS: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const CUBIE_COORDS: readonly number[] = [-1, 0, 1];

/**
 * Interactive 3D preview of the current sticker colours built with
 * Three.js. One mesh per cubie (26 visible cubies); the outer faces of each
 * cubie show the corresponding facelet's colour, so the preview always
 * matches the 2D editor exactly. Drag horizontally or vertically to orbit.
 */
export function CubeViewer3D({ colors }: CubeViewer3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const materialsRef = useRef<(THREE.MeshStandardMaterial | undefined)[]>([]);
  const colorsRef = useRef(colors);
  colorsRef.current = colors;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFailed(true);
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.domElement.className = 'cube-viewer__canvas';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(4.35, 4.15, 5.5);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x20263a, 1.5));
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
    keyLight.position.set(5, 8, 6);
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xbdd2ff, 1.0);
    fillLight.position.set(-6, 2, 4);
    scene.add(fillLight);
    const lowLight = new THREE.DirectionalLight(0xffffff, 0.55);
    lowLight.position.set(0, -6, 3);
    scene.add(lowLight);

    const cubieGeometry = new RoundedBoxGeometry(0.95, 0.95, 0.95, 4, 0.075);
    const plasticMaterial = new THREE.MeshStandardMaterial({
      color: 0x090b10,
      roughness: 0.62,
      metalness: 0.15,
    });

    const materials: (THREE.MeshStandardMaterial | undefined)[] = new Array(54).fill(undefined);
    const cubieGroup = new THREE.Group();

    for (const cx of CUBIE_COORDS) {
      for (const cy of CUBIE_COORDS) {
        for (const cz of CUBIE_COORDS) {
          if (cx === 0 && cy === 0 && cz === 0) continue;

          const cubieMaterials = BOX_FACE_NORMALS.map((normal) => {
            const faceletIndex = faceletIndexAt([cx, cy, cz], normal);
            if (faceletIndex === undefined) return plasticMaterial;

            const color = colorsRef.current[faceletIndex];
            const material = new THREE.MeshStandardMaterial({
              color: new THREE.Color(COLOR_META[color].hex),
              roughness: 0.32,
              metalness: 0.02,
              envMapIntensity: 0.6,
            });
            materials[faceletIndex] = material;
            return material;
          });

          const mesh = new THREE.Mesh(cubieGeometry, cubieMaterials);
          mesh.position.set(cx, cy, cz);
          cubieGroup.add(mesh);
        }
      }
    }
    materialsRef.current = materials;
    scene.add(cubieGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.rotateSpeed = 0.85;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.84;
    controls.target.set(0, 0, 0);
    controls.update();

    const resize = () => {
      const width = Math.max(container.clientWidth, 1);
      const height = Math.max(container.clientHeight, 1);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', resize);
    }

    let frameId = 0;
    const renderFrame = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = window.requestAnimationFrame(renderFrame);
    };
    frameId = window.requestAnimationFrame(renderFrame);

    return () => {
      window.cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      controls.dispose();
      cubieGroup.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          const assigned = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of assigned) {
            if (material !== plasticMaterial) (material as THREE.Material).dispose();
          }
        }
      });
      cubieGeometry.dispose();
      plasticMaterial.dispose();
      materialsRef.current = [];
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    materialsRef.current.forEach((material, index) => {
      const color = colors[index];
      if (material && color) material.color.set(COLOR_META[color].hex);
    });
  }, [colors]);

  return (
    <div className="cube-viewer">
      <div
        ref={containerRef}
        className="cube-viewer__stage"
        role="img"
        aria-label="Interactive 3D preview of the current cube state. Drag to rotate the view."
        data-testid="cube-viewer-stage"
      />
      {failed && (
        <div className="cube-viewer__fallback" role="status" data-testid="cube-viewer-fallback">
          <Icon name="cube" size={26} />
          <p>
            <strong>3D preview unavailable</strong>
            <span>WebGL could not start here. The 2D editor and validation still work.</span>
          </p>
        </div>
      )}
      <span className="cube-viewer__hint" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12a9 9 0 1 1-3-6.7" />
          <path d="M21 3v6h-6" />
        </svg>
        Drag to orbit
      </span>
    </div>
  );
}
