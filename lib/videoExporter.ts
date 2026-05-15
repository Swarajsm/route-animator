import html2canvas from "html2canvas";
import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import type { RouteMapHandle } from "@/components/RouteMap";

/**
 * Fix Leaflet's transform-based positioning inside a cloned DOM.
 * Leaflet positions tiles, markers, overlays using transform: translate3d().
 * html2canvas can't render these correctly, so we convert them to top/left.
 */
function fixTransformsInClone(root: HTMLElement) {
  // Get ALL elements (not just those matching style attribute — covers edge cases)
  const allElements = root.querySelectorAll<HTMLElement>("*");
  allElements.forEach((el) => {
    const computed = getComputedStyle(el);
    const transform = computed.transform;
    // Skip if no transform or identity matrix
    if (!transform || transform === "none") return;

    // Parse matrix(a, b, c, d, tx, ty) or matrix3d(...)
    const matrixMatch = transform.match(/matrix\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*(-?[\d.]+),\s*(-?[\d.]+)\)/);
    const matrix3dMatch = transform.match(/matrix3d\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*(-?[\d.]+),\s*(-?[\d.]+),\s*[^,]+,\s*[^)]+\)/);
    const m = matrixMatch || matrix3dMatch;
    if (!m) return;

    const tx = parseFloat(m[1]);
    const ty = parseFloat(m[2]);
    if (tx === 0 && ty === 0) return;

    // Add the translation to top/left and remove the translate from transform
    const currentTop = parseFloat(el.style.top) || 0;
    const currentLeft = parseFloat(el.style.left) || 0;
    el.style.top = `${currentTop + ty}px`;
    el.style.left = `${currentLeft + tx}px`;
    el.style.transform = "none";
  });
}

/**
 * Capture a DOM element as a canvas snapshot.
 * Uses onclone to fix Leaflet transforms in the cloned DOM.
 */
async function captureFrame(element: HTMLElement): Promise<HTMLCanvasElement> {
  return html2canvas(element, {
    useCORS: true,
    allowTaint: false,
    scale: 1,
    logging: false,
    backgroundColor: null,
    ignoreElements: (el) => {
      return el.classList?.contains("leaflet-control-container") ?? false;
    },
    onclone: (_doc, clonedEl) => {
      fixTransformsInClone(clonedEl);
    },
  });
}

/**
 * Record the route animation frame-by-frame using the stepped approach.
 * Instead of capturing a live animation, we manually step through
 * progress 0→1 and capture each frame after it renders.
 *
 * This produces perfectly aligned, smooth output.
 */
export async function recordSteppedAnimation(
  routeMapHandle: RouteMapHandle,
  fps: number = 15,
  durationSec: number = 6,
  onProgress?: (phase: string, progress: number) => void
): Promise<Blob> {
  const container = routeMapHandle.getContainer();
  if (!container) throw new Error("Map container not found");

  const totalFrames = fps * durationSec;

  // Phase 1 — Create bike marker & step through frames
  onProgress?.("Capturing", 0);
  routeMapHandle.createBikeMarker();

  // Small delay for bike icon to load
  await new Promise((r) => setTimeout(r, 300));

  const frames: HTMLCanvasElement[] = [];

  for (let i = 0; i <= totalFrames; i++) {
    const t = i / totalFrames;
    onProgress?.("Capturing", t);

    // Set the animation to this progress
    routeMapHandle.renderAtProgress(t);

    // Let the DOM settle
    await new Promise((r) => setTimeout(r, 50));

    // Capture the frame
    try {
      const canvas = await captureFrame(container);
      frames.push(canvas);
    } catch {
      // skip failed frame
    }
  }

  routeMapHandle.removeBikeMarker();

  if (frames.length === 0) throw new Error("No frames captured");

  // Phase 2 — Encode to MP4
  onProgress?.("Encoding", 0);

  const rawW = frames[0].width;
  const rawH = frames[0].height;
  // Ensure even dimensions (H.264 requirement)
  const width = rawW % 2 === 0 ? rawW : rawW - 1;
  const height = rawH % 2 === 0 ? rawH : rawH - 1;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width, height },
    fastStart: "in-memory",
  });

  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => console.error("VideoEncoder error:", e),
  });

  // High Profile, Level 5.1 — supports up to 4K
  encoder.configure({
    codec: "avc1.640033",
    width,
    height,
    bitrate: 8_000_000,
    framerate: fps,
  });

  for (let i = 0; i < frames.length; i++) {
    onProgress?.("Encoding", i / frames.length);

    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(frames[i], 0, 0, width, height);

    const bitmap = await createImageBitmap(c);
    const vf = new VideoFrame(bitmap, {
      timestamp: (i * 1_000_000) / fps,
      duration: 1_000_000 / fps,
    });
    encoder.encode(vf);
    vf.close();
    bitmap.close();
  }

  await encoder.flush();
  encoder.close();
  muxer.finalize();

  onProgress?.("Done", 1);
  return new Blob([target.buffer], { type: "video/mp4" });
}

/** Check if the browser supports VideoEncoder (for MP4 output). */
export function supportsVideoEncoder(): boolean {
  return typeof VideoEncoder !== "undefined";
}
