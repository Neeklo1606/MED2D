"use client";
import { forwardRef, Suspense, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, useProgress, useTexture } from "@react-three/drei";
import * as THREE from "three";
import type React from "react";
import relief from "../../../public/looks/f_front/relief/relief.json";
import { ALL_LAYER_URLS, BASE_SRC, layerStack } from "../looks";
import type { LookRendererHandle, LookRendererProps } from "./types";
import { getField as t } from "@/content/registry";

type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>;

/**
 * 3D из фото примерочной: каждый слой (база, брюки, верх, халат) — поверхность с картой высот,
 * построенной нейросетью по этому же фото (tools/relief/build.py). Цвет — само фото (без пересвета),
 * поэтому модель выглядит как на снимке, а при повороте видны объём и параллакс.
 * Сзади фото нет: поворот ограничен ±22°.
 */
const PX = 1.68 / 1125; // м на пиксель: рост модели ~1125 px
const W = relief.width * PX, H = relief.height * PX;
const FEET_ROW = 1172; // строка подошв на фото
const Y0 = (FEET_ROW - relief.height / 2) * PX; // центр плоскости над полом
const ZMAX = relief.zmax_px * PX;
const TARGET = new THREE.Vector3(0, 0.86, 0);
const HOME = new THREE.Vector3(0, 0.92, 4.6);
const AZ = THREE.MathUtils.degToRad(22);
const SEG_X = 224, SEG_Y = 300;
const MAP_W = relief.width / relief.map_scale, MAP_H = relief.height / relief.map_scale;

const heightUrl = (src: string) => src.replace("/looks/f_front/", "/looks/f_front/relief/");
/** Цвет слоя для 3D: свой файл, если в маске были дыры (tools/relief/build.py их закрывает). */
const FIXED = new Set<string>(relief.fixed_color);
const colorUrl = (src: string) => (FIXED.has(src.split("/").pop()!) ? src.replace("/looks/f_front/", "/looks/f_front/relief/color/") : src);
const BASE_ALPHA = "/looks/f_front/relief/base-alpha.webp";
/** Все текстуры сразу: смена вещи без ожидания и без пустого кадра. */
const ALL = [BASE_SRC, BASE_ALPHA, heightUrl(BASE_SRC), ...ALL_LAYER_URLS.filter((u) => u !== BASE_SRC).flatMap((u) => [colorUrl(u), heightUrl(u)])];

/**
 * Материал слоя: цвет — фото (emissive, без пересвета сценой). Нормали смещённой поверхности
 * считаются по карте высот в вершине; на боках (поверхность смотрит вбок) фото затемняется:
 * растянутые края читаются как тень на боку, а не как размазанный пиксель.
 */
const EMPTY = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
EMPTY.needsUpdate = true;

type Covers = [THREE.Texture | null, THREE.Texture | null, THREE.Texture | null];

function layerMaterial(map: THREE.Texture, height: THREE.Texture, alpha: THREE.Texture | undefined, level: number) {
  const m = new THREE.MeshStandardMaterial({
    color: 0x000000, emissive: 0xffffff, emissiveMap: map, map, alphaMap: alpha ?? null,
    displacementMap: height, displacementScale: ZMAX,
    transparent: true, alphaTest: 0.04, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -level, polygonOffsetUnits: -level * 4,
  });
  // слои выше (в анфас закрывают этот): там, где они непрозрачны, этот слой не рисуется,
  // иначе при повороте из-под края верхней вещи выглядывает нижняя
  const covers = { cover0: { value: EMPTY as THREE.Texture }, cover1: { value: EMPTY as THREE.Texture }, cover2: { value: EMPTY as THREE.Texture } };
  m.userData.covers = covers;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, covers);
    // гладкая нормаль по карте высот (центральные разности в вершине): по граням треугольников
    // 8-битные высоты дают «сетку» на скатах
    sh.vertexShader = "varying vec3 vReliefN;\n" + sh.vertexShader.replace(
      "#include <displacementmap_vertex>",
      `#include <displacementmap_vertex>
      vec2 tx = vec2(1.5 / ${MAP_W.toFixed(1)}, 1.5 / ${MAP_H.toFixed(1)});
      float hx = (texture2D(displacementMap, vDisplacementMapUv + vec2(tx.x, 0.0)).x - texture2D(displacementMap, vDisplacementMapUv - vec2(tx.x, 0.0)).x) * displacementScale / (2.0 * tx.x * ${W.toFixed(5)});
      float hy = (texture2D(displacementMap, vDisplacementMapUv + vec2(0.0, tx.y)).x - texture2D(displacementMap, vDisplacementMapUv - vec2(0.0, tx.y)).x) * displacementScale / (2.0 * tx.y * ${H.toFixed(5)});
      vReliefN = normalize(normalMatrix * normalize(vec3(-hx, -hy, 1.0)));`,
    );
    sh.fragmentShader = "varying vec3 vReliefN;\nuniform sampler2D cover0;\nuniform sampler2D cover1;\nuniform sampler2D cover2;\n" + sh.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      if (max(max(texture2D(cover0, vMapUv).a, texture2D(cover1, vMapUv).a), texture2D(cover2, vMapUv).a) > 0.55) discard;
      float facing = abs(dot(normalize(vReliefN), normalize(vViewPosition)));
      totalEmissiveRadiance *= mix(0.42, 1.0, smoothstep(0.18, 0.62, facing));
      diffuseColor.a *= smoothstep(0.03, 0.12, facing);`,
    );
  };
  return m;
}

function setCovers(mat: THREE.Material, covers: Covers) {
  const u = mat.userData.covers as Record<string, { value: THREE.Texture }>;
  covers.forEach((c, i) => { u[`cover${i}`].value = c ?? EMPTY; });
}

function Layer({ map, height, alpha, level, covers }: { map: THREE.Texture; height: THREE.Texture; alpha?: THREE.Texture; level: number; covers: Covers }) {
  const geo = useMemo(() => new THREE.PlaneGeometry(W, H, SEG_X, SEG_Y), []);
  const mat = useMemo(() => layerMaterial(map, height, alpha, level), [map, height, alpha, level]);
  const invalidate = useThree((st) => st.invalidate);
  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => mat.dispose(), [mat]);
  const [c0, c1, c2] = covers;
  useEffect(() => {
    setCovers(mat, [c0, c1, c2]);
    invalidate();
  }, [mat, c0, c1, c2, invalidate]);
  return <mesh geometry={geo} material={mat} position={[0, Y0, 0]} renderOrder={level} />;
}

/** Мягкая тень под ногами (радиальный градиент): у плоских слоёв нет честного объёма для теневой карты. */
function FloorShadow() {
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(0,0,0,0.38)");
    r.addColorStop(0.55, "rgba(0,0,0,0.14)");
    r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0.06]} renderOrder={-1}>
      <planeGeometry args={[0.62, 0.3]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/** Фото в sRGB, карты высот как данные. */
function prepare(loaded: THREE.Texture | THREE.Texture[]) {
  const list = Array.isArray(loaded) ? loaded : [loaded];
  for (const t of list) {
    const src = (t.image as HTMLImageElement | undefined)?.src ?? "";
    t.colorSpace = src.includes("/relief/") && !src.includes("/relief/color/") ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
  }
}

function Model({ look }: { look: LookRendererProps["look"] }) {
  const tex = useTexture(ALL, prepare) as THREE.Texture[];
  const byUrl = useMemo(() => new Map(ALL.map((u, i) => [u, tex[i]])), [tex]);
  const s = layerStack(look);
  const invalidate = useThree((st) => st.invalidate);
  useEffect(() => { invalidate(); }, [s.top, s.bottom, s.coat, invalidate]);
  const t = (src: string | null) => (src ? byUrl.get(colorUrl(src))! : null);
  const bottom = t(s.bottom), top = t(s.top), coat = t(s.coat);
  const layer = (src: string | null, level: number, covers: Covers) =>
    src ? <Layer key={level} map={byUrl.get(colorUrl(src))!} height={byUrl.get(heightUrl(src))!} level={level} covers={covers} /> : null;
  return (
    <group>
      <Layer map={byUrl.get(BASE_SRC)!} height={byUrl.get(heightUrl(BASE_SRC))!} alpha={byUrl.get(BASE_ALPHA)} level={0} covers={[bottom, top, coat]} />
      {layer(s.bottom, 1, [top, coat, null])}
      {layer(s.top, 2, [coat, null, null])}
      {layer(s.coat, 3, [null, null, null])}
      <FloorShadow />
    </group>
  );
}

const reduceMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

const Rig = forwardRef<LookRendererHandle, { intro: boolean }>(function Rig({ intro }, ref) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, invalidate } = useThree();
  const anim = useRef<{ from: THREE.Vector3; to: THREE.Vector3; t: number } | null>(null);
  // знакомство: модель плавно поворачивается влево-вправо, пока к ней не прикоснулись
  const sway = useRef<number | null>(intro && !reduceMotion() ? 0 : null);
  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    if (sway.current !== null) {
      sway.current += dt;
      const t = sway.current;
      const az = Math.sin(t * 1.3) * AZ * 0.7 * Math.min(1, t) * Math.max(0, 1 - Math.max(0, t - 3.5) / 1.2);
      const d = camera.position.distanceTo(c.target);
      camera.position.set(c.target.x + Math.sin(az) * d, camera.position.y, c.target.z + Math.cos(az) * d);
      if (t > 4.7) sway.current = null;
      c.update(); invalidate();
    }
    if (anim.current) {
      const a = anim.current;
      a.t = Math.min(1, a.t + dt / 0.35);
      const k = 1 - Math.pow(1 - a.t, 3);
      camera.position.lerpVectors(a.from, a.to, k);
      if (a.t >= 1) anim.current = null;
      c.update(); invalidate();
    }
  });
  const go = (to: THREE.Vector3) => { sway.current = null; anim.current = { from: camera.position.clone(), to, t: 0 }; invalidate(); };
  const dolly = (k: number) => {
    const c = controls.current;
    if (!c) return;
    const dir = camera.position.clone().sub(c.target);
    go(c.target.clone().add(dir.setLength(THREE.MathUtils.clamp(dir.length() * k, 1.6, 6))));
  };
  const rotate = (deg: number) => {
    const c = controls.current;
    if (!c) return;
    const dir = camera.position.clone().sub(c.target);
    const az = THREE.MathUtils.clamp(Math.atan2(dir.x, dir.z) + THREE.MathUtils.degToRad(deg), -AZ, AZ);
    const flat = Math.hypot(dir.x, dir.z);
    go(c.target.clone().add(new THREE.Vector3(Math.sin(az) * flat, dir.y, Math.cos(az) * flat)));
  };
  useImperativeHandle(ref, () => ({ zoomIn: () => dolly(0.78), zoomOut: () => dolly(1.28), reset: () => go(HOME.clone()), focus: () => go(HOME.clone()), rotate }));
  return (
    <OrbitControls ref={controls} makeDefault target={TARGET} enablePan={false} enableDamping
      minDistance={1.6} maxDistance={6} minAzimuthAngle={-AZ} maxAzimuthAngle={AZ}
      minPolarAngle={Math.PI / 2 - 0.22} maxPolarAngle={Math.PI / 2 + 0.12}
      onStart={() => { sway.current = null; anim.current = null; }} />
  );
});

function Ready({ onReady }: { onReady: () => void }) {
  useEffect(() => { onReady(); }, [onReady]);
  return null;
}

function Loading() {
  const { active, progress } = useProgress();
  if (!active) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-12 flex justify-center" aria-live="polite">
      <span className="rounded-full bg-surface/90 px-3 py-1.5 text-xs text-muted shadow-sm">3D-модель {Math.round(progress)}%</span>
    </div>
  );
}

const ReliefRenderer = forwardRef<LookRendererHandle, LookRendererProps & { onReady?: () => void }>(function ReliefRenderer({ look, label, intro = true }, ref) {
  const rig = useRef<LookRendererHandle>(null);
  const readyRef = useRef<HTMLDivElement>(null);
  const onReady = useMemo(() => () => readyRef.current?.setAttribute("data-three-ready", "1"), []);
  useImperativeHandle(ref, () => ({
    zoomIn: () => rig.current?.zoomIn(),
    zoomOut: () => rig.current?.zoomOut(),
    reset: () => rig.current?.reset(),
    focus: (slot) => rig.current?.focus(slot),
    rotate: (deg) => rig.current?.rotate(deg),
  }));
  return (
    <div ref={readyRef} className="relative h-full w-full" data-three-ready="0" data-relief>
      <Canvas role="img" aria-label={label} frameloop="demand" dpr={[1, 2]}
        camera={{ fov: 23, near: 0.1, far: 20, position: HOME.toArray() }}
        gl={{ antialias: true, alpha: true }}
        onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; gl.toneMapping = THREE.NoToneMapping; }}
        onDoubleClick={() => rig.current?.reset()}
        style={{ touchAction: "none" }}>
        <ambientLight intensity={1} />
        <Suspense fallback={null}>
          <Model look={look} />
          <Ready onReady={onReady} />
        </Suspense>
        <Rig ref={rig} intro={intro} />
      </Canvas>
      <Loading />
      {look.gender === "m" && (
        <p role="status" data-look-soon className="pointer-events-none absolute inset-x-0 bottom-3 mx-auto w-fit max-w-[calc(100%-24px)] rounded-full bg-white/92 px-3 py-1.5 text-center text-[11.5px] leading-tight text-[#5c5c5c] shadow-[0_1px_3px_rgb(0_0_0/0.08)]">
          {t("catalog.looks.maleSoon")}
        </p>
      )}
    </div>
  );
});

export default ReliefRenderer;
