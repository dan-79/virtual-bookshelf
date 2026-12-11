"use client";

import { useEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import gsap from "gsap";
import { D, SIDE, TAN, type Layout, type ShelfBook, type Target } from "./model";
import { coverTex, pagesTex, palette, spineTex } from "./textures";

type Anim = Target & { lift: number; hov: number; placed: boolean };
type Entry = { b: ShelfBook; mesh: THREE.Mesh; st: Anim; tex: THREE.Texture | null; loading: boolean; spine: boolean };

type Props = {
  books: ShelfBook[];
  layout: Layout;
  currentId: string | null;
  /** The book picked out with the arrow keys; it slides out the way a hovered book does. */
  focusId: string | null;
  dark: boolean;
  reduce: boolean;
  pointer: RefObject<{ mx: number; my: number; on?: boolean }>;
  labelEls: RefObject<(HTMLDivElement | null)[]>;
  /** The full-height element the bookcase occupies in the page; the canvas is a screen-sized window onto it. */
  stage: RefObject<HTMLDivElement | null>;
  onOpen: (id: string, ev?: Event) => void;
  onHover: (id: string | null) => void;
};

export default function Scene({ books, layout, currentId, focusId, dark, reduce, pointer, labelEls, stage, onOpen, onHover }: Props) {
  const { gl, camera, size } = useThree();
  const cam = camera as THREE.PerspectiveCamera;
  // The canvas is only as tall as the screen. It shows a slice of the bookcase at the same
  // scale the whole case is laid out at, and the camera rides up and down with page scroll.
  const fullH = layout.H + 1, ppu = size.width / (layout.W + SIDE * 2 + 0.9), visH = size.height / ppu;
  // The camera stands well back and uses a narrow lens, so books at the edges do not splay outward.
  const DIST = Math.max(visH / 2 / TAN, layout.W * 1.7), tanV = visH / 2 / DIST;
  const sliceY = () => {
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    const scrolled = Math.min(Math.max(-top, 0), Math.max(0, fullH * ppu - size.height));
    return fullH / 2 - (scrolled + size.height / 2) / ppu;
  };

  const mats = useMemo(() => ({
    pages: new THREE.MeshStandardMaterial({ map: pagesTex(), roughness: 0.95 }),
    // A soft cloud of colour behind the books; it takes the colour of whichever book the light is on.
    halo: new THREE.MeshBasicMaterial({ map: haloTex(), color: 0x334466, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  }), []);
  const auraColor = useMemo(() => new THREE.Color(), []);

  /* ---------- book meshes, kept across renders and rebuilt only when a book's look changes ---------- */
  const cache = useRef(new Map<string, Entry>());
  const entries = useMemo(() => {
    const live = new Set(books.map((b) => b.id));
    for (const [id, e] of cache.current) if (!live.has(id)) { disposeEntry(e); cache.current.delete(id); }
    return books.map((b) => {
      let e = cache.current.get(b.id);
      if (!e || e.b.key !== b.key) {
        const P = palette(b), rough = hashRough(b), side = () => new THREE.MeshStandardMaterial({ color: P.base, roughness: rough });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.th, b.hh, b.dd), [side(), side(), mats.pages, mats.pages, new THREE.MeshStandardMaterial({ color: P.base, roughness: rough }), mats.pages]);
        const st = e?.st ?? { x: 0, y: 0, z: 0, ry: 0, rz: 0, lift: 0, hov: 0, placed: false };
        if (e) disposeEntry(e);
        e = { b, mesh, st, tex: null, loading: false, spine: false };
        cache.current.set(b.id, e);
      }
      e.b = b;
      return e;
    });
  }, [books, mats]);
  useEffect(() => () => { cache.current.forEach(disposeEntry); cache.current.clear(); }, []);

  /* ---------- covers: real image, loaded on demand, at most eight held at once ---------- */
  const lru = useRef<Entry[]>([]);
  const currentRef = useRef<string | null>(currentId);
  currentRef.current = currentId;
  const setCover = (e: Entry, t: THREE.Texture | null) => {
    const m = (e.mesh.material as THREE.MeshStandardMaterial[])[0];
    m.map = t; m.color.set(t ? 0xffffff : palette(e.b).base); m.needsUpdate = true;
  };
  const loadCover = (e: Entry) => {
    if (e.tex || e.loading) return;
    e.loading = true;
    const drawn = () => { e.tex = coverTex(e.b); setCover(e, e.tex); };
    if (!e.b.book.cover_path) return drawn();
    new THREE.TextureLoader().load(e.b.book.cover_path, (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = gl.capabilities.getMaxAnisotropy();
      e.tex = t; setCover(e, t); lru.current.push(e);
      while (lru.current.length > 8) {
        const o = lru.current.find((x) => x.b.id !== currentRef.current && x !== e);
        if (!o) break;
        lru.current.splice(lru.current.indexOf(o), 1); setCover(o, null); o.tex?.dispose(); o.tex = null; o.loading = false;
      }
    }, undefined, drawn);
  };

  /* ---------- moves ---------- */
  const openTarget = (b: ShelfBook): Target => {
    const r = gl.domElement.getBoundingClientRect(), vh = window.innerHeight, vw = window.innerWidth, phone = vw < 720;
    // On a phone the card takes the lower half, so the book is sized and centred in the space above it.
    const px = Math.min(phone ? vh * 0.36 : vh * 0.62, phone ? 300 : 520, r.height * 0.8), dist = Math.max(3, (b.hh * r.height) / (2 * tanV * px));
    const sy = Math.min(Math.max(phone ? 20 + (vh * 0.5 - 20) / 2 : vh * 0.5, r.top + px * 0.56), r.bottom - px * 0.56), sx = phone ? vw / 2 : Math.max(r.left + px * 0.4, (vw - 400) / 2);
    const hy = dist * tanV, nx = (2 * (sx - r.left)) / r.width - 1, ny = 1 - (2 * (sy - r.top)) / r.height;
    view.current.openY = sliceY();
    return { x: nx * hy * (r.width / r.height), y: view.current.openY + ny * hy, z: DIST - dist, ry: -Math.PI / 2 + 0.5, rz: 0 };
  };

  const prevW = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    const snap = prevW.current !== layout.W || reduce;
    // Only books that leave or arrive near the screen are animated; the rest jump straight to their
    // new place. Otherwise a re-sort of a large library queues books for many seconds before they move.
    const by = sliceY(), reach = visH * 1.25;
    let moving = 0;
    entries.forEach((e, i) => {
      const T = layout.targets.get(e.b.id);
      if (!T) return;
      const st = e.st;
      if (e.b.id === currentRef.current) { loadCover(e); st.placed = true; return; }
      if (!st.placed) {
        gsap.killTweensOf(st);
        Object.assign(st, T, { lift: 0, hov: 0, placed: true });
        if (!reduce) {
          // New arrivals drop in from in front of the case.
          st.z += 7 + e.b.j * 3; st.y += 0.6;
          gsap.to(st, { x: T.x, y: T.y, z: T.z, duration: 1.1, ease: "power3.out", delay: first.current ? 0.15 + Math.min(i * 0.03, 1.2) : 0.1 });
        }
        return;
      }
      if (snap) { gsap.killTweensOf(st); Object.assign(st, T, { lift: 0 }); return; }
      const dxy = Math.hypot(T.x - st.x, T.y - st.y);
      if (dxy < 0.001 && Math.abs(T.z - st.z) < 0.001 && Math.abs(T.rz - st.rz) < 0.001) return;
      if (Math.abs(st.y - by) > reach && Math.abs(T.y - by) > reach) { gsap.killTweensOf(st); Object.assign(st, T, { lift: 0 }); return; }
      const delay = Math.min(moving++ * 0.004, 0.3);
      gsap.to(st, { ...T, duration: 0.95, ease: "power3.inOut", delay, overwrite: true });
      // Books pull forward off the shelf while they travel, then settle back.
      gsap.to(st, { keyframes: [{ lift: Math.min(1.8, dxy * 0.45), duration: 0.4, ease: "power2.out" }, { lift: 0, duration: 0.55, ease: "power2.inOut" }], delay });
    });
    prevW.current = layout.W;
    first.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, layout, reduce]);

  // Open and close: the chosen book flies forward and turns to show its cover.
  const lastOpen = useRef<string | null>(null);
  useEffect(() => {
    const prev = lastOpen.current && lastOpen.current !== currentId ? cache.current.get(lastOpen.current) : null;
    if (prev) {
      const T = layout.targets.get(prev.b.id);
      if (T) gsap.to(prev.st, { ...T, lift: 0, hov: 0, duration: reduce ? 0 : 0.75, ease: "power3.inOut", overwrite: true });
    }
    const e = currentId ? cache.current.get(currentId) : null;
    if (e) {
      loadCover(e);
      gsap.to(e.st, { ...openTarget(e.b), lift: 0, hov: 0, duration: reduce ? 0 : 0.85, ease: "power3.out", overwrite: true });
    }
    lastOpen.current = currentId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, size.width, size.height, layout]);

  /* ---------- camera, lights ---------- */
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const halo = useRef<THREE.Mesh>(null);
  const dim = useRef<THREE.Mesh>(null);
  useEffect(() => {
    cam.fov = (2 * Math.atan(tanV) * 180) / Math.PI; cam.near = 0.5; cam.far = 400; cam.updateProjectionMatrix();
    const s = Math.max(layout.W, visH) / 2 + 3, sc = sun.current?.shadow;
    if (sc) {
      Object.assign(sc.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 120 });
      sc.camera.updateProjectionMatrix(); sc.mapSize.set(2048, 2048); sc.bias = -0.0006; sc.normalBias = 0.03; sc.radius = 4;
    }
  }, [cam, layout.W, visH, tanV]);
  useEffect(() => {
    gl.toneMappingExposure = 1.05;
  }, [gl, dark, mats]);

  const drawSpine = (e: Entry, strip: HTMLImageElement | null) => {
    const m = (e.mesh.material as THREE.MeshStandardMaterial[])[4];
    m.map?.dispose();
    m.map = spineTex(e.b, strip); m.color.set(0xffffff); m.needsUpdate = true;
  };
  const view = useRef({ cx: 0, cy: 0, dim: 0, openY: 0 });
  const lamp = useRef<THREE.PointLight>(null);
  const vec = useMemo(() => new THREE.Vector3(), []);
  useFrame((state, delta) => {
    const dt = Math.min(0.05, delta), aP = 1 - Math.exp(-5.5 * dt), t = state.clock.elapsedTime, { mx, my } = pointer.current, cur = currentRef.current, by = sliceY();
    // Where the light is: under the pointer, or wandering on its own when there is none (touch screens).
    const roam = !pointer.current.on && !reduce;
    const lx = (roam ? Math.sin(t * 0.23) * 0.7 : mx) * (layout.W / 2 + 0.6), ly = by - (roam ? Math.sin(t * 0.31 + 1) * 0.55 : my) * (visH / 2);
    // Spines are drawn only for books near the screen, a few per frame, so a large library opens quickly.
    let budget = 8, nearest: Entry | null = null, nearD = 1e9;
    for (const e of cache.current.values()) {
      const st = e.st, me = e.b.id === cur;
      if (!e.spine && budget > 0 && (me || Math.abs(st.y - by) < visH)) {
        drawSpine(e, null); e.spine = true; budget--;
        // Then fetch the cover's edge colours and redraw the spine on them.
        if (e.b.book.cover_path) {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => { if (cache.current.get(e.b.id) === e) drawSpine(e, img); };
          img.src = e.b.book.cover_path.replace(/\.jpg$/, "-spine.jpg");
        }
      }
      // An open book stays put on screen while the page scrolls behind it.
      // Books hover a little above their line and breathe, each on its own beat.
      // No shelf to stand on: upright books hang at slightly different heights and breathe, each on its own beat.
      const upright = Math.abs(st.rz) < 0.01;
      const hoverY = me ? 0 : (upright ? (e.b.j - 0.5) * 0.42 : 0) + (reduce ? 0 : Math.sin(t * 0.7 + e.b.j * 6.283) * 0.035);
      // Books lean out toward the light as it passes, like a ripple running along the rows.
      const dx = st.x - lx, dy = st.y - ly, d2 = dx * dx + dy * dy, swell = me || reduce || cur ? 0 : Math.exp(-d2 / 3.2);
      if (d2 < nearD && st.placed) { nearD = d2; nearest = e; }
      e.mesh.position.set(st.x, st.y + hoverY + swell * 0.05 + (me ? by - view.current.openY : 0), st.z + st.lift + st.hov + swell * 0.22);
      e.mesh.rotation.set(0, st.ry + (me && !reduce ? Math.sin(t * 0.9) * 0.1 + mx * 0.3 : 0), st.rz);
    }
    const v = view.current;
    v.cx += ((cur || reduce ? 0 : mx * DIST * 0.012) - v.cx) * aP; v.cy += ((cur || reduce ? 0 : -my * DIST * 0.006) - v.cy) * aP;
    cam.position.set(v.cx, by + v.cy, DIST); cam.lookAt(0, by, 0);
    if (sun.current) { sun.current.position.set(-7, by + 12, 16); sun.current.target.position.set(0, by, 0); sun.current.target.updateMatrixWorld(); }
    // Lighting: a tight pool on the books by default; when a book is open the room drops away and the light sits on it.
    const open = cur ? cache.current.get(cur) : null;
    if (lamp.current) {
      const L = lamp.current.position, tx = open ? open.st.x - 1.2 : lx, ty = open ? open.mesh.position.y + 0.6 : ly, tz = open ? open.st.z + 3.2 : 4.2;
      L.x += (tx - L.x) * aP; L.y += (ty - L.y) * aP; L.z += (tz - L.z) * aP;
      lamp.current.intensity += ((open ? 70 : 14) - lamp.current.intensity) * aP;
    }
    if (hemi.current) hemi.current.intensity += ((open ? 0.1 : 0.42) - hemi.current.intensity) * aP;
    if (sun.current) sun.current.intensity += ((open ? 0.15 : 0.85) - sun.current.intensity) * aP;
    if (halo.current) {
      const hm = halo.current.material as THREE.MeshBasicMaterial, src: Entry | null = open ?? nearest;
      if (src) { auraColor.setHSL(src.b.h / 360, Math.min(0.85, src.b.s / 100 + 0.25), 0.5); hm.color.lerp(auraColor, aP * 0.5); }
      hm.opacity += ((open ? 0.6 : 0.13) - hm.opacity) * aP;
      const P = halo.current.position, tx = open ? open.st.x : lx, ty = open ? open.mesh.position.y : ly, tz = open ? open.st.z - 0.8 : -1.4, sc = open ? 0.8 : 1.5;
      P.x += (tx - P.x) * aP * 0.6; P.y += (ty - P.y) * aP * 0.6; P.z += (tz - P.z) * aP;
      halo.current.scale.x += (sc - halo.current.scale.x) * aP; halo.current.scale.y = halo.current.scale.x;
    }
    v.dim += ((cur ? 0.86 : 0) - v.dim) * aP;
    if (dim.current) { (dim.current.material as THREE.MeshBasicMaterial).opacity = v.dim; dim.current.visible = v.dim > 0.01; }
    const cw = state.size.width, ch = state.size.height;
    layout.labels.forEach((l, i) => {
      const el = labelEls.current[i];
      if (!el) return;
      vec.set(l.x, l.y, l.z).project(cam);
      el.style.transform = `translate(${(vec.x * 0.5 + 0.5) * cw}px,${(-vec.y * 0.5 + 0.5) * ch}px) translate(-50%,-50%) rotate(-90deg)`;
      el.style.opacity = cur ? "0.15" : "1";
    });
  });

  /* ---------- pointer ---------- */
  const hovered = useRef<Entry | null>(null);
  const setHover = (e: Entry | null) => {
    if (hovered.current === e) return;
    if (hovered.current) gsap.to(hovered.current.st, { hov: 0, duration: 0.3, ease: "power2.out" });
    hovered.current = e;
    if (e) { loadCover(e); gsap.to(e.st, { hov: 0.42, duration: 0.25, ease: "power2.out" }); }
    onHover(e ? e.b.id : null);
  };
  useEffect(() => { if (currentId) setHover(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [currentId]);
  // Arrow keys: the chosen book takes the hover. When the keyboard lets go, only its own book is put back.
  const focused = useRef<Entry | null>(null);
  useEffect(() => {
    const e = focusId && !currentId ? cache.current.get(focusId) ?? null : null;
    if (e) setHover(e);
    else if (focused.current && hovered.current === focused.current) setHover(null);
    focused.current = e;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, currentId, entries]);
  const over = (e: Entry) => (ev: ThreeEvent<PointerEvent>) => {
    ev.stopPropagation();
    if (currentRef.current || ev.pointerType !== "mouse") return;
    setHover(e);
  };
  const out = (e: Entry) => () => { if (hovered.current === e) setHover(null); };
  const click = (e: Entry) => (ev: ThreeEvent<MouseEvent>) => {
    ev.stopPropagation();
    if (!currentRef.current) onOpen(e.b.id, ev.nativeEvent);
  };

  return (
    <>
      <hemisphereLight ref={hemi} args={[0xffffff, 0x0a0b10, 0.34]} />
      <directionalLight ref={sun} position={[-7, 12, 16]} color={0xffffff} intensity={0.7} />
      {/* A pool of light that follows the pointer across the books. */}
      <pointLight ref={lamp} position={[0, 0, 5]} color={0xfff1dd} intensity={14} distance={18} decay={1.4} />
      <mesh ref={halo} material={mats.halo}><planeGeometry args={[11, 11]} /></mesh>
      {entries.map((e) => (
        <primitive key={e.b.id + e.b.key} object={e.mesh} onPointerOver={over(e)} onPointerOut={out(e)} onClick={click(e)} />
      ))}
      <mesh ref={dim} position={[0, 0, D / 2 + 2.4]} visible={false}>
        <planeGeometry args={[400, 400]} />
        <meshBasicMaterial color={0x0b0c0e} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  );
}

function hashRough(b: ShelfBook) {
  let n = 7;
  for (const c of b.t) n = (n * 31 + c.charCodeAt(0)) % 9973;
  return n % 3 === 0 ? 0.38 : 0.82;
}

function disposeEntry(e: Entry) {
  gsap.killTweensOf(e.st);
  e.mesh.geometry.dispose();
  (e.mesh.material as THREE.MeshStandardMaterial[]).forEach((m, i) => {
    // Indexes 0, 1 and 4 belong to this book; the page-edge material is shared.
    if (i === 0 || i === 1 || i === 4) { m.map?.dispose(); m.dispose(); }
  });
  e.tex = null;
}

function haloTex() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!, r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, "rgba(255,255,255,.75)"); r.addColorStop(0.3, "rgba(255,255,255,.28)"); r.addColorStop(0.65, "rgba(255,255,255,.07)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}
