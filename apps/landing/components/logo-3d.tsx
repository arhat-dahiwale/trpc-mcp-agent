"use client";

import { useEffect, useRef } from "react";
import {
  AmbientLight,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/**
 * The brand mark in 3D: the isometric cube of the SVG logo (three red faces
 * meeting at a cream "Y", cream nodes on the alternate corners), as a
 * lacquered, bevelled cube seen corner-on. Light pulses run along the Y edges,
 * the cube floats and leans towards the pointer.
 *
 * Plain three.js (no React renderer): one renderer, a hand-written loop that
 * only runs while the canvas is on screen and the tab is visible, the pixel
 * ratio capped at 2. `onFail` hands back to the static SVG mark when the
 * WebGL context cannot be created or is lost.
 */

const HALF = 1; // half the cube's edge
const BEVEL = 0.17;

/** Theme tokens from apps/theme/theme.css, read once from the document. */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    cream: new Color(read("--color-cream", "#fff8ee")),
    brand: new Color(read("--color-brand", "#c8102e")),
    deep: new Color(read("--color-brand-deep", "#8e0b20")),
    bright: new Color(read("--color-brand-bright", "#e4314b")),
  };
}

/** Where a bevelled corner (signs ±1 per axis) reaches furthest out. */
function cornerPoint(signs: Vector3, outset = 0): Vector3 {
  const reach = HALF - BEVEL + BEVEL / Math.sqrt(3) + outset;
  return signs.clone().multiplyScalar(reach);
}

export function Logo3D({ className, onFail }: { className?: string; onFail?: () => void }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "default" });
    } catch {
      failRef.current?.();
      return;
    }
    const canvas = renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    host.appendChild(canvas);

    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;

    const colors = palette();
    const disposables: Array<BufferGeometry | Material | { dispose(): void }> = [];
    const keep = <T extends BufferGeometry | Material | { dispose(): void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const scene = new Scene();

    // Reflections from a tiny studio of glowing panels (no HDR download).
    const pmrem = keep(new PMREMGenerator(renderer));
    const studio = new Scene();
    const panel = (color: Color, intensity: number, size: [number, number], at: Vector3) => {
      const mesh = new Mesh(
        keep(new PlaneGeometry(size[0], size[1])),
        keep(new MeshBasicMaterial({ color: color.clone().multiplyScalar(intensity) })),
      );
      mesh.position.copy(at);
      mesh.lookAt(0, 0, 0);
      studio.add(mesh);
    };
    panel(colors.cream, 3.2, [9, 4], new Vector3(-1, 7, 3)); // softbox above
    panel(colors.cream, 1.4, [3, 8], new Vector3(-7, 1, 5)); // strip, front left
    panel(colors.bright, 2.2, [3, 8], new Vector3(7, 0, -4)); // red strip, behind right
    panel(colors.deep, 1.2, [10, 3], new Vector3(0, -6, 0)); // dark red floor bounce
    const environment = keep(pmrem.fromScene(studio, 0.03));
    scene.environment = environment.texture;

    // Corner-on view of the cube, like the SVG mark: the (+1,+1,+1) corner faces the camera.
    const camera = new PerspectiveCamera(24, 1, 0.1, 60);
    camera.position.set(1, 1, 1).normalize().multiplyScalar(11);
    camera.lookAt(0, 0, 0);

    scene.add(new AmbientLight(colors.cream, 0.32));
    const key = new DirectionalLight(colors.cream, 2.6); // the top face, brightest
    key.position.set(-0.6, 6, 1.4);
    const fill = new DirectionalLight(colors.cream, 0.9); // the left face, mid
    fill.position.set(-2.2, 0.8, 6);
    const rim = new DirectionalLight(colors.bright, 2.4); // red rim from behind
    rim.position.set(5, -1.5, -4.5);
    scene.add(key, fill, rim);

    const logo = new Group();
    scene.add(logo);

    const body = new Mesh(
      keep(new RoundedBoxGeometry(HALF * 2, HALF * 2, HALF * 2, 8, BEVEL)),
      keep(
        new MeshPhysicalMaterial({
          color: colors.brand,
          roughness: 0.34,
          metalness: 0.04,
          clearcoat: 1,
          clearcoatRoughness: 0.1,
          sheen: 0.5,
          sheenColor: colors.bright,
          sheenRoughness: 0.55,
          envMapIntensity: 0.85,
        }),
      ),
    );
    logo.add(body);

    // The cream "Y": the three edges that meet at the front corner.
    const front = new Vector3(1, 1, 1);
    const tubeRadius = 0.034;
    const nodeMaterial = keep(
      new MeshStandardMaterial({
        color: colors.cream,
        emissive: colors.cream,
        emissiveIntensity: 0.55,
        roughness: 0.35,
      }),
    );
    const edgeGeometry = keep(
      new CylinderGeometry(tubeRadius, tubeRadius, 2 * (HALF - BEVEL) + 0.08, 16, 1),
    );
    const edges: Array<{ from: Vector3; to: Vector3 }> = [];
    for (const axis of [0, 1, 2] as const) {
      const direction = new Vector3().setComponent(axis, -1);
      // Midpoint of the edge, pushed out to the bevel's surface along its diagonal.
      const diagonal = front.clone().setComponent(axis, 0).normalize();
      const reach = (HALF - BEVEL) * Math.SQRT2 + BEVEL + tubeRadius * 0.6;
      const middle = diagonal.clone().multiplyScalar(reach);
      const tube = new Mesh(edgeGeometry, nodeMaterial);
      tube.position.copy(middle);
      tube.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction));
      logo.add(tube);
      const halfLength = HALF - BEVEL;
      edges.push({
        from: middle.clone().addScaledVector(direction, -halfLength),
        to: middle.clone().addScaledVector(direction, halfLength),
      });
    }

    // Nodes: the front corner (small) and the three corners of the inscribed tetrahedron.
    const nodeGeometry = keep(new SphereGeometry(1, 32, 32));
    const node = (signs: Vector3, radius: number) => {
      const mesh = new Mesh(nodeGeometry, nodeMaterial);
      mesh.scale.setScalar(radius);
      mesh.position.copy(cornerPoint(signs, radius * 0.25));
      logo.add(mesh);
    };
    node(front, 0.1);
    node(new Vector3(-1, 1, -1), 0.15);
    node(new Vector3(1, -1, -1), 0.15);
    node(new Vector3(-1, -1, 1), 0.15);

    // Pulses travelling outwards along the Y, like calls leaving the registry.
    const pulseMaterial = keep(new MeshBasicMaterial({ color: colors.cream }));
    const pulseGeometry = keep(new SphereGeometry(1, 16, 16));
    const pulses = edges.map((edge, i) => {
      const mesh = new Mesh(pulseGeometry, pulseMaterial);
      logo.add(mesh);
      return { mesh, edge, phase: i / 3 };
    });

    // Sizing: follow the host box, crisp on high-DPI screens but never above 2x.
    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);

    // Pointer parallax (desktop): lean towards the pointer, eased.
    const target = { x: 0, y: 0 };
    const lean = { x: 0, y: 0 };
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const rect = host.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      target.x = Math.max(-1, Math.min(1, (event.clientX - cx) / (window.innerWidth / 2)));
      target.y = Math.max(-1, Math.min(1, (event.clientY - cy) / (window.innerHeight / 2)));
    };
    window.addEventListener("pointermove", onPointer, { passive: true });

    let raf = 0;
    let last = performance.now();
    let elapsed = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;

      const ease = 1 - Math.exp(-dt * 3.2);
      lean.x += (target.x - lean.x) * ease;
      lean.y += (target.y - lean.y) * ease;

      logo.rotation.y = Math.sin(elapsed * 0.45) * 0.14 + lean.x * 0.32;
      logo.rotation.x = Math.sin(elapsed * 0.33) * 0.05 + lean.y * 0.2;
      logo.position.y = Math.sin(elapsed * 0.9) * 0.07;

      for (const pulse of pulses) {
        const t = (elapsed * 0.32 + pulse.phase) % 1;
        pulse.mesh.position.lerpVectors(pulse.edge.from, pulse.edge.to, t);
        pulse.mesh.scale.setScalar(0.055 * Math.sin(Math.PI * t));
      }

      renderer.render(scene, camera);
    };

    // Only draw while the logo is on screen and the tab is visible.
    let onScreen = false;
    const update = () => {
      cancelAnimationFrame(raf);
      if (onScreen && !document.hidden) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    const intersection = new IntersectionObserver((entries) => {
      onScreen = entries.some((entry) => entry.isIntersecting);
      update();
    });
    intersection.observe(host);
    document.addEventListener("visibilitychange", update);

    const onLost = (event: Event) => {
      event.preventDefault();
      cancelAnimationFrame(raf);
      failRef.current?.();
    };
    canvas.addEventListener("webglcontextlost", onLost);

    // One frame straight away, so the logo is there before the first observer callback.
    renderer.render(scene, camera);

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("webglcontextlost", onLost);
      for (const item of disposables) item.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, []);

  return <div ref={hostRef} className={className} />;
}
