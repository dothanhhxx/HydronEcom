"use client";

// Cảnh 3D của bình Hydron (three.js). Thân bình dựng bằng LatheGeometry, phần in tên/số/sticker/ảnh là một
// lớp trụ trong suốt quấn quanh thân với CanvasTexture. Nạp động (next/dynamic, ssr: false).
//
// Chế độ chỉnh sửa (editable): bấm chọn một chi tiết ngay trên bình rồi kéo để di chuyển quanh thân,
// kéo nút tròn ở góc để xoay + phóng to/thu nhỏ, nút × để xoá; điện thoại dùng hai ngón để xoay/phóng.
// Khung chọn vẽ trên một lớp trụ riêng nên không lọt vào ảnh chụp / bản in.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Customization, CustomLayer, Shape } from "@/shared/types/product.types";
import {
  BAND,
  SIZE_DIMS,
  baseImage,
  basePx,
  baseSticker,
  canvasFont,
  hitLayer,
  inBox,
  layerBox,
  printSize,
  setImageAspect,
  wrapDx,
  type Box,
} from "@/lib/design-layout";
import { luminance, mix } from "./color";
import { STICKER_ART } from "./stickers";

export type BottleSceneHandle = {
  snapshot: () => string | null;
  front: () => void;
  back: () => void;
  left: () => void;
  right: () => void;
  /** Xoay bình cho chi tiết ở vị trí x (0..1) quay về phía người xem. */
  face: (x: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  toggleSpin: () => boolean;
  isSpinning: () => boolean;
};

type Props = {
  shape: Shape;
  hex: string;
  lid?: string;
  size: string;
  custom?: Customization;
  /** Trang chủ: căn giữa khung, tự xoay chậm, lơ lửng nhẹ */
  showcase?: boolean;
  onFail?: () => void;
  /** Trình thiết kế: cho phép bấm chọn / kéo thả / xoay / phóng to từng chi tiết trên bình. */
  editable?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onLayerChange?: (id: string, patch: Partial<CustomLayer>) => void;
  onLayerDelete?: (id: string) => void;
};

const FOV = 28;
const SELECT_COLOR = "#0688AE";

function bodyProfile(h: number, r: number) {
  const pts: THREE.Vector2[] = [];
  const rb = 0.07; // bo đáy
  pts.push(new THREE.Vector2(0, 0));
  pts.push(new THREE.Vector2(r - rb, 0));
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r - rb + Math.sin(a) * rb, rb - Math.cos(a) * rb));
  }
  const shoulder = h * 0.8;
  pts.push(new THREE.Vector2(r, shoulder));
  const neckR = r * 0.74;
  const neckY = h * 0.865;
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    const e = 1 - Math.pow(1 - t, 2);
    pts.push(new THREE.Vector2(r + (neckR - r) * e, shoulder + (neckY - shoulder) * t));
  }
  pts.push(new THREE.Vector2(neckR * 0.98, neckY + 0.002));
  pts.push(new THREE.Vector2(0, neckY + 0.002));
  return { pts, neckR, neckY };
}

function roundedCap(radius: number, height: number, dome = 0.25) {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0), new THREE.Vector2(radius, 0)];
  const flat = height * (1 - dome);
  pts.push(new THREE.Vector2(radius, flat));
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * (Math.PI / 2);
    pts.push(new THREE.Vector2(radius * Math.cos(a) * 0.92 + radius * 0.08 * (1 - i / 8), flat + Math.sin(a) * height * dome));
  }
  pts.push(new THREE.Vector2(0, height));
  return new THREE.LatheGeometry(pts, 72);
}

const shadowTexture = (() => {
  let tex: THREE.CanvasTexture | null = null;
  return () => {
    if (tex) return tex;
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, "rgba(11,42,54,0.42)");
    grd.addColorStop(0.5, "rgba(11,42,54,0.14)");
    grd.addColorStop(1, "rgba(11,42,54,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
    tex = new THREE.CanvasTexture(c);
    return tex;
  };
})();

/* ---------- Ảnh dùng trong lớp in ---------- */

const imageCache = new Map<string, HTMLImageElement | "loading" | "error">();
const imageWaiters = new Map<string, Set<() => void>>();

/** Ảnh đã tải xong thì trả về ngay; chưa thì bắt đầu tải và gọi onLoad khi xong (vẽ lại). Lỗi thì bỏ qua lớp đó. */
function loadImageCached(src: string, onLoad: () => void): HTMLImageElement | null {
  const hit = imageCache.get(src);
  if (hit instanceof HTMLImageElement) return hit;
  if (hit === "error") return null;
  const waiters = imageWaiters.get(src) ?? new Set();
  waiters.add(onLoad);
  imageWaiters.set(src, waiters);
  if (hit === "loading") return null;
  imageCache.set(src, "loading");
  const img = new Image();
  const cors = !src.startsWith("data:") && !src.startsWith("/");
  if (cors) img.crossOrigin = "anonymous";
  img.onload = () => {
    imageCache.set(src, img);
    setImageAspect(src, (img.naturalWidth || 1) / (img.naturalHeight || 1));
    imageWaiters.get(src)?.forEach((fn) => fn());
    imageWaiters.delete(src);
  };
  img.onerror = () => {
    if (img.crossOrigin) {
      // Kho ảnh không trả header CORS: vẫn hiện ảnh (chỉ là không lưu ảnh chụp 3D được).
      img.removeAttribute("crossorigin");
      img.src = src + (src.includes("?") ? "&" : "?") + "nocors=1";
      return;
    }
    imageCache.set(src, "error");
    imageWaiters.delete(src);
  };
  img.src = src;
  return null;
}

/* ---------- Vẽ lớp in ---------- */

function drawVectorSticker(g: CanvasRenderingContext2D, id: string, size: number, color: string) {
  const art = STICKER_ART[id];
  if (!art) return;
  g.save();
  g.translate(-size / 2, -size / 2);
  g.scale(size / 24, size / 24);
  const p = new Path2D(art.d);
  if (art.mode === "fill") {
    g.fillStyle = color;
    g.fill(p, "evenodd");
  } else {
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.stroke(p);
  }
  g.restore();
}

function drawImageFit(g: CanvasRenderingContext2D, img: HTMLImageElement, maxSize: number) {
  let iw = img.naturalWidth || img.width;
  let ih = img.naturalHeight || img.height;
  if (iw > ih) {
    ih = (ih * maxSize) / iw;
    iw = maxSize;
  } else {
    iw = (iw * maxSize) / ih;
    ih = maxSize;
  }
  g.drawImage(img, -iw / 2, -ih / 2, iw, ih);
}

/** Vẽ một lớp, tâm tại (cx, cy). */
function drawLayer(g: CanvasRenderingContext2D, l: CustomLayer, cx: number, cy: number, W: number, H: number, ink: string, redraw: () => void) {
  const scale = l.scale ?? 1;
  const color = l.color || ink;
  g.save();
  g.translate(cx, cy);
  if (l.rotation) g.rotate((l.rotation * Math.PI) / 180);
  if (l.type === "sticker") {
    drawVectorSticker(g, l.content, baseSticker(W, H) * scale, color);
  } else if (l.type === "text" || l.type === "number") {
    g.font = canvasFont(l.font).css(basePx(l.type, H) * scale);
    g.fillStyle = color;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(l.content, 0, 0);
  } else if (l.type === "image") {
    const img = loadImageCached(l.content, redraw);
    if (img) drawImageFit(g, img, baseImage(W, H) * scale);
  }
  g.restore();
}

/** Bố cục cũ (đơn trước khi có lớp, ảnh minh hoạ trang chủ): tên, số, sticker, ảnh xếp cố định ở mặt trước. */
function drawLegacy(g: CanvasRenderingContext2D, c: Customization, W: number, H: number, redraw: () => void) {
  const ink = c.ink || "#FFFFFF";
  const cx = W / 2;
  const hasText = !!c.text, hasNumber = !!c.number, hasSticker = !!c.sticker, hasImg = !!c.uploadedImage;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = ink;
  if (hasNumber) {
    g.font = canvasFont(c.numberFont ?? "block").css(Math.min(H * 0.32, 260));
    g.fillText(c.number!, cx, hasText ? H * 0.36 : hasSticker ? H * 0.38 : H * 0.5);
  }
  if (hasText) {
    const f = canvasFont(c.font);
    let px = Math.min(H * (hasNumber || hasSticker ? 0.18 : 0.26), 220);
    g.font = f.css(px);
    const maxW = W * 0.26;
    const tw = g.measureText(c.text).width;
    if (tw > maxW) px = Math.floor((px * maxW) / tw);
    g.font = f.css(px);
    g.fillText(c.text, cx, hasNumber ? H * 0.62 : hasSticker || hasImg ? H * 0.68 : H * 0.5);
  }
  if (hasSticker) {
    g.save();
    if (!hasNumber) {
      g.translate(cx, hasText ? H * 0.3 : H * 0.5);
      drawVectorSticker(g, c.sticker!, Math.min(H * (hasText ? 0.3 : 0.42), W * 0.18), ink);
    } else {
      g.translate(cx, H * 0.82);
      drawVectorSticker(g, c.sticker!, Math.min(H * 0.22, W * 0.12), ink);
    }
    g.restore();
  }
  if (hasImg) {
    const img = loadImageCached(c.uploadedImage!, redraw);
    if (img) {
      g.save();
      g.translate(cx, hasText ? H * 0.28 : H * 0.5);
      drawImageFit(g, img, Math.min(H * (hasText ? 0.36 : 0.5), W * 0.22));
      g.restore();
    }
  }
}

/** Vị trí 2 nút điều khiển của khung chọn: xoay/phóng (góc trên phải) và xoá (góc trên trái). */
function handlesOf(b: Box, H: number) {
  const R = Math.max(26, H * 0.034);
  const m = R * 0.55;
  const t = (b.rot * Math.PI) / 180;
  const at = (lx: number, ly: number) => {
    const x = b.cx + lx * Math.cos(t) - ly * Math.sin(t);
    const y = b.cy + lx * Math.sin(t) + ly * Math.cos(t);
    return { x, y: Math.min(H - R - 2, Math.max(R + 2, y)) };
  };
  return { R, transform: at(b.w / 2 + m, -b.h / 2 - m), remove: at(-b.w / 2 - m, -b.h / 2 - m) };
}

type Drag =
  | { kind: "move"; id: string; pointerId: number; offU: number; offV: number }
  | { kind: "transform"; id: string; pointerId: number; cx: number; cy: number; d0: number; a0: number; scale0: number; rot0: number }
  | { kind: "pinch"; id: string; d0: number; a0: number; scale0: number; rot0: number }
  | { kind: "tap"; pointerId: number; x: number; y: number };

const clampScale = (s: number) => Math.min(3, Math.max(0.3, s));
const normDeg = (d: number) => {
  let r = ((d + 180) % 360 + 360) % 360 - 180;
  // Hút về 0 / ±90 / 180 khi gần, cho dễ đặt thẳng.
  for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(r - snap) < 4) r = snap;
  return Math.round(r === -180 ? 180 : r);
};

const BottleScene = forwardRef<BottleSceneHandle, Props>(function BottleScene(
  { shape, hex, lid, size, custom, showcase, onFail, editable, selectedId, onSelect, onLayerChange, onLayerDelete },
  ref
) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    group: THREE.Group;
    bodyMat: THREE.MeshPhysicalMaterial;
    capMat: THREE.MeshPhysicalMaterial;
    print?: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture };
    overlay?: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture };
    dims: { h: number; r: number };
    /** Độ cao đặt group để tâm khối bình (gồm nắp) nằm đúng gốc toạ độ. */
    baseY: number;
    /** Nửa chiều cao / nửa bề ngang thật của bình (gồm nắp, quai) để canh khung camera. */
    extent: { halfH: number; halfW: number };
    userZoomed: boolean;
    /** Khoảng cách camera lúc vừa canh khung. */
    fitDist: number;
    targetColor: THREE.Color;
    targetCap: THREE.Color;
    frontTween?: { from: number; target: number; start: number };
    render: () => void;
  } | null>(null);

  // Props mới nhất cho các hàm gọi từ sự kiện con trỏ / ảnh tải xong (tránh dùng giá trị cũ trong closure).
  const props = useRef({ custom, editable, selectedId, onSelect, onLayerChange, onLayerDelete, size });
  props.current = { custom, editable, selectedId, onSelect, onLayerChange, onLayerDelete, size };
  /** Thay đổi đang kéo dở (vẽ ngay, báo lên trình thiết kế theo nhịp khung hình). */
  const live = useRef<{ id: string; patch: Partial<CustomLayer> } | null>(null);
  const dragging = useRef(false);
  const drawRef = useRef<() => void>(() => {});
  /** Hàm vẽ lại có định danh cố định (để danh sách chờ ảnh tải không phình theo mỗi lần render). */
  const redraw = useRef(() => drawRef.current()).current;

  const turnTo = (target: number) => {
    const a = api.current;
    if (!a) return;
    const from = a.controls.getAzimuthalAngle();
    let delta = target - from;
    delta = ((delta + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; // đường ngắn nhất
    a.controls.autoRotate = false;
    a.frontTween = { from, target: from + delta, start: performance.now() };
  };

  useImperativeHandle(ref, () => ({
    snapshot: () => {
      const a = api.current;
      if (!a) return null;
      const ov = a.overlay?.mesh;
      if (ov) ov.visible = false;
      a.render();
      let url: string | null = null;
      try {
        url = a.renderer.domElement.toDataURL("image/png");
      } catch {
        url = null; // ảnh từ nguồn khác không cho phép CORS làm "bẩn" canvas: không xuất được ảnh
      }
      if (ov) ov.visible = true;
      a.render();
      return url;
    },
    front: () => {
      fitCamera(true);
      if (api.current) api.current.userZoomed = false;
      turnTo(0);
    },
    back: () => turnTo(Math.PI),
    left: () => turnTo(-Math.PI / 2),
    right: () => turnTo(Math.PI / 2),
    face: (x: number) => turnTo((x - 0.5) * 2 * Math.PI),
    zoomIn: () => {
      const a = api.current;
      if (!a) return;
      const dist = a.camera.position.distanceTo(a.controls.target);
      if (dist * 0.88 >= a.controls.minDistance) {
        a.camera.position.sub(a.controls.target).multiplyScalar(0.88).add(a.controls.target);
        a.userZoomed = true;
        a.controls.update();
      }
    },
    zoomOut: () => {
      const a = api.current;
      if (!a) return;
      const dist = a.camera.position.distanceTo(a.controls.target);
      if (dist * 1.12 <= a.controls.maxDistance) {
        a.camera.position.sub(a.controls.target).multiplyScalar(1.12).add(a.controls.target);
        a.userZoomed = true;
        a.controls.update();
      }
    },
    toggleSpin: () => {
      const a = api.current;
      if (!a) return false;
      a.controls.autoRotate = !a.controls.autoRotate;
      return a.controls.autoRotate;
    },
    isSpinning: () => !!api.current?.controls.autoRotate,
  }));

  /**
   * Canh camera ôm trọn bình theo khung hiển thị: tâm khối bình (gồm nắp, quai) trùng tâm khung,
   * khoảng cách tính theo cả chiều cao lẫn bề ngang nên màn hình dọc (điện thoại) hay ngang đều cân đối.
   */
  const fitCamera = (force = false) => {
    const a = api.current;
    if (!a) return;
    const { camera, controls, extent } = a;
    if (!force && a.userZoomed && !showcase) return;
    const tanHalf = Math.tan(((FOV / 2) * Math.PI) / 180);
    // Bình chiếm ~70% (trang chủ) / ~80% (trình thiết kế) chiều cao khung; khung nhỏ (điện thoại) chừa chỗ cho
    // dải chọn màu và nhãn "Kéo để xoay" nằm đè lên khung.
    const compact = a.renderer.domElement.clientHeight > 0 && a.renderer.domElement.clientHeight < 420;
    const fill = showcase ? (compact ? 0.64 : 0.7) : compact ? 0.68 : 0.72;
    const distH = extent.halfH / fill / tanHalf;
    const distW = extent.halfW / (fill * 0.9) / (tanHalf * Math.max(camera.aspect, 0.01));
    const dist = Math.max(distH, distW) + extent.halfW;
    // Trang chủ: đĩa nền sau bình lệch xuống ~2% khung → dời bình theo cho đồng tâm.
    const shift = showcase ? 0.02 * 2 * dist * tanHalf : 0;
    controls.target.set(0, shift, 0);
    const polar = controls.getPolarAngle() || Math.PI / 2;
    const az = controls.getAzimuthalAngle();
    const elev = showcase ? Math.PI / 2 - 0.035 : polar;
    camera.position.set(
      dist * Math.sin(elev) * Math.sin(az),
      shift + dist * Math.cos(elev),
      dist * Math.sin(elev) * Math.cos(az)
    );
    controls.minDistance = showcase ? dist : dist * 0.62;
    controls.maxDistance = showcase ? dist : dist * 1.45;
    a.fitDist = dist;
    controls.update();
  };

  // Khởi tạo Three.js
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    } catch {
      onFail?.();
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
    camera.position.set(0, 0.28, showcase ? 8.4 : 6.8);

    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(3, 5, 4);
    scene.add(key);
    scene.add(new THREE.HemisphereLight(0xfff6e8, 0x9fb7bf, 0.6));

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = !showcase;
    controls.minPolarAngle = Math.PI * 0.3;
    controls.maxPolarAngle = Math.PI * 0.62;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    controls.autoRotate = !!showcase && !reduce;
    controls.autoRotateSpeed = 1.2;
    if (!showcase) controls.addEventListener("start", () => (controls.autoRotate = false));

    const group = new THREE.Group();
    scene.add(group);

    const bodyMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(hex), roughness: 0.52, metalness: 0.12, clearcoat: 0.35, clearcoatRoughness: 0.45 });
    const capMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(hex), roughness: 0.42, metalness: 0.05, clearcoat: 0.2 });

    const render = () => renderer.render(scene, camera);
    api.current = {
      renderer,
      scene,
      camera,
      controls,
      group,
      bodyMat,
      capMat,
      dims: SIZE_DIMS["700"],
      baseY: -SIZE_DIMS["700"].h * 0.5,
      extent: { halfH: SIZE_DIMS["700"].h * 0.55, halfW: SIZE_DIMS["700"].r * 1.4 },
      userZoomed: false,
      fitDist: 0,
      targetColor: new THREE.Color(hex),
      targetCap: new THREE.Color(hex),
      render,
    };
    // Khách tự lăn chuột / chụm hai ngón để zoom: từ đó giữ nguyên mức zoom khi khung đổi kích thước.
    controls.addEventListener("end", () => {
      const a = api.current;
      if (a && Math.abs(camera.position.distanceTo(controls.target) - a.fitDist) > 0.02) a.userZoomed = true;
    });

    const resize = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      fitCamera();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let raf = 0;
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);

    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (!visible) return;
      const a = api.current!;
      a.bodyMat.color.lerp(a.targetColor, 0.14);
      a.capMat.color.lerp(a.targetCap, 0.14);

      // Lơ lửng nhẹ ở trang chủ, quanh vị trí đã canh giữa.
      if (showcase && !reduce) a.group.position.y = a.baseY + Math.sin(performance.now() * 0.0016) * 0.035;

      if (a.frontTween) {
        const t = Math.min(1, (performance.now() - a.frontTween.start) / 600);
        const e = 1 - Math.pow(1 - t, 3);
        const az = a.frontTween.from + (a.frontTween.target - a.frontTween.from) * e;
        const dist = camera.position.distanceTo(controls.target);
        const polar = controls.getPolarAngle();
        camera.position.set(
          controls.target.x + dist * Math.sin(polar) * Math.sin(az),
          controls.target.y + dist * Math.cos(polar),
          controls.target.z + dist * Math.sin(polar) * Math.cos(az)
        );
        camera.lookAt(controls.target);
        if (t >= 1) a.frontTween = undefined;
      }

      controls.update();
      render();
    };
    tick();

    /* ---------- Bấm chọn / kéo thả trên bình ---------- */

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();

    /** Điểm trên mặt trụ in (u: vòng quanh thân 0..1, v: chiều cao dải in 0..1) dưới con trỏ. */
    const pointerUV = (clientX: number, clientY: number, allowMiss: boolean): { u: number; v: number } | null => {
      const a = api.current;
      if (!a) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const o = raycaster.ray.origin.clone();
      o.y -= a.group.position.y;
      const d = raycaster.ray.direction;
      const r = a.dims.r * 1.003;
      const A = d.x * d.x + d.z * d.z;
      const B = 2 * (o.x * d.x + o.z * d.z);
      const C = o.x * o.x + o.z * o.z - r * r;
      const disc = B * B - 4 * A * C;
      if (A < 1e-9) return null;
      let t: number;
      if (disc >= 0) t = (-B - Math.sqrt(disc)) / (2 * A);
      else if (allowMiss) t = -B / (2 * A); // trượt ra ngoài viền bình khi đang kéo: lấy điểm gần trục nhất
      else return null;
      if (t < 0) return null;
      const x = o.x + t * d.x, y = o.y + t * d.y, z = o.z + t * d.z;
      const u = (Math.atan2(x, z) + Math.PI) / (2 * Math.PI);
      const { h } = a.dims;
      const v = (y - h * BAND.bottom) / (h * (BAND.top - BAND.bottom));
      return { u, v };
    };

    const layersNow = (): CustomLayer[] => {
      const ls = props.current.custom?.layers ?? [];
      const lv = live.current;
      return lv ? ls.map((l) => (l.id === lv.id ? { ...l, ...lv.patch } : l)) : ls;
    };

    let flushRaf = 0;
    const emit = (id: string, patch: Partial<CustomLayer>, now = false) => {
      live.current = { id, patch: { ...(live.current?.id === id ? live.current.patch : {}), ...patch } };
      drawRef.current();
      const send = () => {
        flushRaf = 0;
        const lv = live.current;
        if (lv) props.current.onLayerChange?.(lv.id, lv.patch);
      };
      if (now) {
        cancelAnimationFrame(flushRaf);
        send();
      } else if (!flushRaf) flushRaf = requestAnimationFrame(send);
    };

    let drag: Drag | null = null;
    const touches = new Map<number, { x: number; y: number }>();

    const hitHandle = (px: number, py: number, W: number, H: number) => {
      const sel = props.current.selectedId;
      const layer = sel ? layersNow().find((l) => l.id === sel) : undefined;
      if (!layer) return null;
      const b = layerBox(layer, W, H);
      const hd = handlesOf(b, H);
      const near = (p: { x: number; y: number }) => Math.hypot(wrapDx(px, p.x, W), py - p.y) <= hd.R * 1.7;
      if (near(hd.transform)) return { layer, b, which: "transform" as const };
      if (near(hd.remove)) return { layer, b, which: "remove" as const };
      return null;
    };

    const pinchState = () => {
      const pts = [...touches.values()];
      if (pts.length < 2) return null;
      const [p, q] = pts;
      return { d: Math.hypot(q.x - p.x, q.y - p.y), a: Math.atan2(q.y - p.y, q.x - p.x) };
    };

    const onDown = (e: PointerEvent) => {
      if (!props.current.editable || !api.current) return;
      if (e.pointerType === "touch") touches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Ngón thứ hai chạm khi đang kéo một chi tiết: chuyển sang xoay / phóng bằng hai ngón.
      if (touches.size === 2 && drag && drag.kind !== "tap") {
        const ps = pinchState();
        const layer = layersNow().find((l) => l.id === (drag as { id: string }).id);
        if (ps && layer) {
          drag = { kind: "pinch", id: layer.id, d0: ps.d || 1, a0: ps.a, scale0: layer.scale ?? 1, rot0: layer.rotation ?? 0 };
          e.stopPropagation();
          e.preventDefault();
          return;
        }
      }
      if (touches.size > 1) return; // hai ngón trên vùng trống: để OrbitControls xử lý (xoay/zoom bình)

      const { W, H } = printSize(props.current.size);
      const uv = pointerUV(e.clientX, e.clientY, false);
      const px = uv ? uv.u * W : NaN;
      const py = uv ? (1 - uv.v) * H : NaN;

      const handle = uv ? hitHandle(px, py, W, H) : null;
      if (handle?.which === "remove") {
        e.stopPropagation();
        e.preventDefault();
        props.current.onLayerDelete?.(handle.layer.id);
        return;
      }
      if (handle?.which === "transform") {
        const { b, layer } = handle;
        const dx = wrapDx(px, b.cx, W), dy = py - b.cy;
        drag = { kind: "transform", id: layer.id, pointerId: e.pointerId, cx: b.cx, cy: b.cy, d0: Math.max(8, Math.hypot(dx, dy)), a0: Math.atan2(dy, dx), scale0: layer.scale ?? 1, rot0: layer.rotation ?? 0 };
      } else {
        const layer = uv ? hitLayer(layersNow(), px, py, W, H, e.pointerType === "touch" ? 18 : 6) : undefined;
        if (!layer) {
          drag = { kind: "tap", pointerId: e.pointerId, x: e.clientX, y: e.clientY };
          return; // để OrbitControls xoay bình
        }
        if (layer.id !== props.current.selectedId) props.current.onSelect?.(layer.id);
        drag = { kind: "move", id: layer.id, pointerId: e.pointerId, offU: wrapDx((layer.x ?? 0.5) * W, uv!.u * W, W) / W, offV: (layer.y ?? 0.5) - uv!.v };
      }
      api.current.controls.autoRotate = false;
      dragging.current = true;
      el.setPointerCapture?.(e.pointerId);
      e.stopPropagation(); // không cho OrbitControls xoay bình khi đang kéo chi tiết
      e.preventDefault();
      renderer.domElement.style.cursor = "grabbing";
    };

    const onMove = (e: PointerEvent) => {
      if (!props.current.editable) return;
      if (e.pointerType === "touch" && touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const { W, H } = printSize(props.current.size);

      if (!drag || drag.kind === "tap") {
        if (e.pointerType !== "mouse" || e.buttons) return;
        // Đổi con trỏ khi rê chuột lên chi tiết / nút điều khiển.
        const uv = pointerUV(e.clientX, e.clientY, false);
        let cursor = "";
        if (uv) {
          const px = uv.u * W, py = (1 - uv.v) * H;
          const hd = hitHandle(px, py, W, H);
          cursor = hd?.which === "remove" ? "pointer" : hd ? "nesw-resize" : hitLayer(layersNow(), px, py, W, H, 6) ? "grab" : "";
        }
        renderer.domElement.style.cursor = cursor;
        return;
      }

      if (drag.kind === "pinch") {
        const ps = pinchState();
        if (!ps) return;
        emit(drag.id, { scale: clampScale(drag.scale0 * (ps.d / drag.d0)), rotation: normDeg(drag.rot0 + ((ps.a - drag.a0) * 180) / Math.PI) });
        e.preventDefault();
        return;
      }
      if (e.pointerId !== drag.pointerId) return;
      const uv = pointerUV(e.clientX, e.clientY, true);
      if (!uv) return;
      if (drag.kind === "move") {
        const x = (((uv.u + drag.offU) % 1) + 1) % 1;
        const y = Math.min(0.98, Math.max(0.02, uv.v + drag.offV));
        emit(drag.id, { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
      } else {
        const dx = wrapDx(uv.u * W, drag.cx, W), dy = (1 - uv.v) * H - drag.cy;
        emit(drag.id, {
          scale: Math.round(clampScale(drag.scale0 * (Math.hypot(dx, dy) / drag.d0)) * 100) / 100,
          rotation: normDeg(drag.rot0 + ((Math.atan2(dy, dx) - drag.a0) * 180) / Math.PI),
        });
      }
      e.preventDefault();
    };

    const onUp = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (!drag) return;
      if (drag.kind === "tap") {
        // Bấm nhẹ vào chỗ trống (không kéo xoay bình): bỏ chọn.
        if (e.pointerId === drag.pointerId && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) props.current.onSelect?.(null);
        drag = null;
        return;
      }
      if (drag.kind === "pinch") {
        if (touches.size < 2) {
          dragging.current = false;
          if (live.current) emit(drag.id, {}, true);
          drag = null;
        }
        return;
      }
      if (e.pointerId !== drag.pointerId) return;
      dragging.current = false;
      if (live.current) emit(drag.id, {}, true);
      drag = null;
      el.releasePointerCapture?.(e.pointerId);
      renderer.domElement.style.cursor = "";
    };

    // Lăn chuột trên chi tiết đang chọn: phóng to/thu nhỏ (giữ Shift: xoay) thay vì zoom cả bình.
    const onWheel = (e: WheelEvent) => {
      if (!props.current.editable) return;
      const sel = props.current.selectedId;
      const layer = sel ? layersNow().find((l) => l.id === sel) : undefined;
      if (!layer) return;
      const { W, H } = printSize(props.current.size);
      const uv = pointerUV(e.clientX, e.clientY, false);
      if (!uv || !inBox(layerBox(layer, W, H), uv.u * W, (1 - uv.v) * H, W, 8)) return;
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY || e.deltaX;
      if (e.shiftKey) emit(layer.id, { rotation: normDeg((layer.rotation ?? 0) + Math.sign(delta) * 5) }, true);
      else emit(layer.id, { scale: Math.round(clampScale((layer.scale ?? 1) * Math.exp(-delta * 0.0015)) * 100) / 100 }, true);
      live.current = null;
    };

    // Lắng nghe ở pha capture trên phần tử cha: chạy trước OrbitControls (gắn trên canvas) để chặn khi cần.
    el.addEventListener("pointerdown", onDown, { capture: true });
    el.addEventListener("pointermove", onMove, { capture: true });
    el.addEventListener("pointerup", onUp, { capture: true });
    el.addEventListener("pointercancel", onUp, { capture: true });
    el.addEventListener("wheel", onWheel, { capture: true, passive: false });

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(flushRaf);
      el.removeEventListener("pointerdown", onDown, { capture: true });
      el.removeEventListener("pointermove", onMove, { capture: true });
      el.removeEventListener("pointerup", onUp, { capture: true });
      el.removeEventListener("pointercancel", onUp, { capture: true });
      el.removeEventListener("wheel", onWheel, { capture: true });
      ro.disconnect();
      io.disconnect();
      controls.dispose();
      scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      bodyMat.dispose();
      capMat.dispose();
      api.current?.print?.tex.dispose();
      api.current?.overlay?.tex.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (el.contains(renderer.domElement)) el.removeChild(renderer.domElement);
      api.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showcase]);

  // Dựng lại mesh bình khi đổi kiểu dáng / dung tích
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const { group, bodyMat, capMat } = a;
    group.children.slice().forEach((c) => {
      group.remove(c);
      c.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    });
    const dims = SIZE_DIMS[size] ?? SIZE_DIMS["700"];
    a.dims = dims;
    const { h, r } = dims;
    const { pts, neckR, neckY } = bodyProfile(h, r);
    group.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 128), bodyMat));

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(r * 5, r * 5), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.002;
    floor.name = "floor";
    group.add(floor);

    const steel = new THREE.MeshStandardMaterial({ color: 0xd3d9db, metalness: 1, roughness: 0.22 });
    const ringH = h * 0.03;
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(neckR * 0.99, neckR * 0.99, ringH, 72), steel);
    ring.position.y = neckY + ringH / 2;
    group.add(ring);

    const capR = neckR * 1.04;
    const capY = neckY + ringH;
    const handleMat = new THREE.MeshPhysicalMaterial({ color: 0x2a3033, roughness: 0.6 });

    if (shape === "sport") {
      const capH = h * 0.12;
      const cap = new THREE.Mesh(roundedCap(capR, capH, 0.3), capMat);
      cap.position.y = capY;
      group.add(cap);
      const spout = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.16, 6, 16), handleMat);
      spout.position.set(0, capY + capH + 0.08, 0.02);
      spout.rotation.x = -0.15;
      group.add(spout);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(capH * 0.48, 0.035, 12, 32, Math.PI), handleMat);
      handle.position.set(capR - 0.02, capY + capH * 0.5, 0);
      handle.rotation.z = -Math.PI / 2;
      group.add(handle);
    } else if (shape === "flip") {
      const capH = h * 0.11;
      const cap = new THREE.Mesh(roundedCap(capR, capH, 0.55), capMat);
      cap.position.y = capY;
      group.add(cap);
      const btn = new THREE.Mesh(new THREE.BoxGeometry(0.16, capH * 0.32, 0.05), steel);
      btn.position.set(0, capY + capH * 0.42, capR - 0.005);
      group.add(btn);
      const seam = new THREE.Mesh(new THREE.TorusGeometry(capR * 1.002, 0.006, 6, 72), handleMat);
      seam.rotation.x = Math.PI / 2;
      seam.position.y = capY + capH * 0.48;
      group.add(seam);
    } else {
      const capH = h * 0.1;
      const cap = new THREE.Mesh(roundedCap(capR, capH, 0.18), capMat);
      cap.position.y = capY;
      group.add(cap);
      const loop = new THREE.Mesh(new THREE.TorusGeometry(capR * 0.62, 0.05, 16, 48, Math.PI), handleMat);
      loop.position.y = capY + capH * 0.86;
      group.add(loop);
    }

    // Lớp in quanh thân: quấn 360 độ
    const bandBottom = h * BAND.bottom;
    const bandH = h * (BAND.top - BAND.bottom);
    const { W, H } = printSize(size);
    const makeLayer = (radius: number, basic: boolean, order: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = a.renderer.capabilities.getMaxAnisotropy();
      const mat = basic
        ? new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
        : new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.55, metalness: 0.05, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, bandH, 160, 1, true, -Math.PI, Math.PI * 2), mat);
      mesh.position.y = bandBottom + bandH / 2;
      mesh.renderOrder = order;
      group.add(mesh);
      return { mesh, canvas, tex };
    };
    a.print?.tex.dispose();
    a.overlay?.tex.dispose();
    a.print = makeLayer(r * 1.003, false, 1);
    a.overlay = makeLayer(r * 1.008, true, 2);

    // Canh giữa theo khối thật (thân + nắp + quai), không chỉ theo thân → hết lệch tâm ở khung hiển thị.
    // Luôn đặt group về gốc trước khi đo Box3 để đổi kích thước/kiểu nắp không bị cộng dồn độ lệch cũ.
    group.position.set(0, 0, 0);
    group.updateMatrixWorld(true);
    const bbox = new THREE.Box3();
    group.children.forEach((c) => {
      if (c.name !== "floor" && c !== a.overlay?.mesh) bbox.expandByObject(c);
    });
    const halfH = (bbox.max.y - bbox.min.y) / 2;
    a.baseY = -(bbox.min.y + halfH);
    a.extent = { halfH, halfW: Math.max(bbox.max.x, -bbox.min.x, bbox.max.z, -bbox.min.z) };
    group.position.y = a.baseY;
    fitCamera(true);
    a.userZoomed = false;
    drawRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, size]);

  // Đổi màu / đổi kiểu dáng nắp: đổi kiểu nắp hoặc đổi màu nắp riêng thì áp màu ngay lập tức (không trễ/lerp từ màu mẫu cũ).
  const prevShape = useRef(shape);
  const prevLid = useRef(lid);
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const body = new THREE.Color(hex);
    const light = luminance(hex) > 0.55;
    const cap = new THREE.Color(lid ?? (shape === "sport" && light ? "#F6F4EF" : mix(hex, "#000000", light ? 0.08 : 0.18)));
    a.targetColor = body;
    a.targetCap = cap;
    if (prevShape.current !== shape || prevLid.current !== lid) {
      prevShape.current = shape;
      prevLid.current = lid;
      a.bodyMat.color.copy(body);
      a.capMat.color.copy(cap);
      a.render();
    }
  }, [hex, lid, shape]);

  /** Vẽ toàn bộ thiết kế lên lớp in và khung chọn lên lớp phủ. */
  function drawAll() {
    const a = api.current;
    if (!a?.print) return;
    const { canvas, tex } = a.print;
    const g = canvas.getContext("2d")!;
    const W = canvas.width;
    const H = canvas.height;
    g.clearRect(0, 0, W, H);
    const c = props.current.custom;
    const lv = live.current;
    const layers = (c?.layers ?? []).map((l) => (lv && l.id === lv.id ? { ...l, ...lv.patch } : l));

    if (c && layers.length > 0) {
      const ink = c.ink || "#FFFFFF";
      for (const l of layers) {
        const b = layerBox(l, W, H);
        const reach = Math.hypot(b.w, b.h) / 2;
        drawLayer(g, l, b.cx, b.cy, W, H, ink, redraw);
        // Chi tiết nằm vắt qua đường nối phía sau bình: vẽ thêm phần tràn sang mép bên kia.
        if (b.cx + reach > W) drawLayer(g, l, b.cx - W, b.cy, W, H, ink, redraw);
        if (b.cx - reach < 0) drawLayer(g, l, b.cx + W, b.cy, W, H, ink, redraw);
      }
    } else if (c) {
      drawLegacy(g, c, W, H, redraw);
    }
    tex.needsUpdate = true;

    // Khung chọn
    const ov = a.overlay;
    if (!ov) return;
    const og = ov.canvas.getContext("2d")!;
    og.clearRect(0, 0, W, H);
    const sel = props.current.editable ? layers.find((l) => l.id === props.current.selectedId) : undefined;
    if (sel) {
      const b = layerBox(sel, W, H);
      const hd = handlesOf(b, H);
      const reach = Math.hypot(b.w, b.h) / 2 + hd.R * 3;
      const offsets = [0, ...(b.cx + reach > W ? [-W] : []), ...(b.cx - reach < 0 ? [W] : [])];
      for (const off of offsets) {
        og.save();
        og.translate(b.cx + off, b.cy);
        og.rotate((b.rot * Math.PI) / 180);
        const pad = 10;
        og.lineWidth = 9;
        og.strokeStyle = "rgba(255,255,255,0.95)";
        og.strokeRect(-b.w / 2 - pad, -b.h / 2 - pad, b.w + pad * 2, b.h + pad * 2);
        og.lineWidth = 5;
        og.setLineDash([22, 14]);
        og.strokeStyle = SELECT_COLOR;
        og.strokeRect(-b.w / 2 - pad, -b.h / 2 - pad, b.w + pad * 2, b.h + pad * 2);
        og.restore();

        // Nút xoay/phóng (mũi tên cong) và nút xoá (×)
        const knob = (p: { x: number; y: number }, fill: string, glyph: "rotate" | "x") => {
          og.save();
          og.translate(p.x + off, p.y);
          og.beginPath();
          og.arc(0, 0, hd.R, 0, Math.PI * 2);
          og.fillStyle = fill;
          og.fill();
          og.lineWidth = 5;
          og.strokeStyle = "#fff";
          og.stroke();
          og.strokeStyle = "#fff";
          og.lineWidth = Math.max(4, hd.R * 0.16);
          og.lineCap = "round";
          const k = hd.R * 0.42;
          og.beginPath();
          if (glyph === "x") {
            og.moveTo(-k, -k); og.lineTo(k, k); og.moveTo(k, -k); og.lineTo(-k, k);
            og.stroke();
          } else {
            og.arc(0, 0, k, Math.PI * 0.15, Math.PI * 1.55);
            og.stroke();
            og.beginPath();
            const ex = Math.cos(Math.PI * 0.15) * k, ey = Math.sin(Math.PI * 0.15) * k;
            og.moveTo(ex + k * 0.5, ey - k * 0.15); og.lineTo(ex, ey); og.lineTo(ex - k * 0.1, ey - k * 0.55);
            og.stroke();
          }
          og.restore();
        };
        knob(hd.transform, SELECT_COLOR, "rotate");
        knob(hd.remove, "#D64545", "x");
      }
    }
    ov.tex.needsUpdate = true;
  }
  drawRef.current = drawAll;

  // Vẽ lại khi thiết kế / lựa chọn đổi; tải trước phông chữ của mọi lớp chữ & số để không vẽ nhầm font dự phòng.
  useEffect(() => {
    if (!dragging.current) live.current = null;
    let alive = true;
    const run = async () => {
      const wants = new Map<string, string>();
      const c = custom;
      if (c?.text) wants.set(c.font, (wants.get(c.font) ?? "") + c.text);
      if (c?.number) wants.set(c.numberFont ?? "block", (wants.get(c.numberFont ?? "block") ?? "") + c.number);
      for (const l of c?.layers ?? []) if (l.type === "text" || l.type === "number") wants.set(l.font ?? "block", (wants.get(l.font ?? "block") ?? "") + l.content);
      await Promise.all(
        [...wants].map(([font, sample]) => {
          const f = canvasFont(font);
          return document.fonts?.load(`${f.w} 64px ${f.fam}`, sample).catch(() => undefined);
        })
      );
      if (alive) drawAll();
    };
    drawAll(); // vẽ ngay bằng font đã có, vẽ lại khi font tải xong
    run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custom, shape, size, selectedId, editable]);

  return <div ref={host} style={{ position: "absolute", inset: 0, touchAction: editable ? "none" : undefined }} />;
});

export default BottleScene;
