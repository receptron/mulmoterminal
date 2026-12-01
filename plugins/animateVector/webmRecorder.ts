import { toSvg } from "../drawVector/svg.js";
import { svgDataUrl } from "../drawVector/vectorExport.js";
import type { Animation } from "./animation.js";
import { frameAt } from "./interpolate.js";
import { pickWebmType, VIDEO_FPS, videoEndMs, videoFrames, videoSize, type VideoFrame } from "./videoFrames.js";

// The animation recorded as a WebM video: each frame drawn from the document, pushed at its own moment.

/** Where frames go: the browser's is a canvas feeding a MediaRecorder; a spec's is a list. */
export interface VideoSink {
  /** The SVG decoded and ready; calling the result shows it from now on. */
  prepare(svg: string): Promise<() => void>;
  /** The recording, finished. */
  finish(): Promise<Blob>;
  /** Stops without a file. May be called more than once (an abort, then the failure it causes). */
  abandon(): void;
}

export interface Clock {
  now(): number;
  /** Resolves once `now()` has reached `ms`. */
  waitUntil(ms: number): Promise<void>;
}

export interface RecordOptions {
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}

/** The browser cannot record WebM: no MediaRecorder, no canvas capture, or no WebM type it supports. */
export class VideoExportUnsupported extends Error {}

export const realClock: Clock = {
  now: () => performance.now(),
  waitUntil: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms - performance.now()))),
};

const cancelled = (): DOMException => new DOMException("the recording was cancelled", "AbortError");

function stopIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw cancelled();
}

/** Rejects the moment `signal` aborts, abandoning the sink first: a decode or a recorder stop that never settles
 *  must not keep the recorder and the capture tracks alive. `dispose` removes the listener once recording is over. */
function abandonOnAbort(signal: AbortSignal | undefined, sink: VideoSink): { aborted: Promise<never>; dispose: () => void } {
  const listening: { dispose: () => void } = { dispose: () => undefined };
  const aborted = new Promise<never>((_resolve, reject) => {
    const listener = () => {
      sink.abandon();
      reject(cancelled());
    };
    signal?.addEventListener("abort", listener, { once: true });
    listening.dispose = () => signal?.removeEventListener("abort", listener);
  });
  return { aborted, dispose: () => listening.dispose() };
}

// A frame's decode, started early; a rejection is also caught on a branch so one left behind by an abort is not unhandled.
function prepareFrame(animation: Animation, sink: VideoSink, frame: VideoFrame | undefined): Promise<() => void> | null {
  if (!frame) return null;
  const pending = sink.prepare(toSvg(frameAt(animation, frame.t)));
  pending.catch(() => undefined);
  return pending;
}

async function showFrames(animation: Animation, sink: VideoSink, clock: Clock, options: RecordOptions): Promise<void> {
  const frames = videoFrames(animation.duration, VIDEO_FPS);
  const start = clock.now();
  let next = prepareFrame(animation, sink, frames[0]);
  for (const [index, frame] of frames.entries()) {
    const show = await next;
    // The next frame decodes while this one waits for its moment, so a slow decode overlaps the wait.
    next = prepareFrame(animation, sink, frames[index + 1]);
    await clock.waitUntil(start + frame.atMs);
    stopIfAborted(options.signal);
    show?.();
    options.onProgress?.(index + 1, frames.length);
  }
  await clock.waitUntil(start + videoEndMs(frames, VIDEO_FPS));
  stopIfAborted(options.signal);
}

async function recordAll(animation: Animation, sink: VideoSink, clock: Clock, options: RecordOptions): Promise<Blob> {
  await showFrames(animation, sink, clock, options);
  return sink.finish();
}

/** Every frame of `animation` through `sink`, each shown at its moment on `clock`; the finished video. A failure or
 *  an abort, finishing included, abandons the sink, so no recorder or track is left running; an abort does so at
 *  once, without waiting for a pending decode or recorder stop. */
export async function recordFrames(animation: Animation, sink: VideoSink, clock: Clock, options: RecordOptions = {}): Promise<Blob> {
  const abort = abandonOnAbort(options.signal, sink);
  try {
    stopIfAborted(options.signal);
    const recording = recordAll(animation, sink, clock, options);
    // Left behind by an abort, it may still reject later; that is already answered.
    recording.catch(() => undefined);
    return await Promise.race([recording, abort.aborted]);
  } catch (error) {
    sink.abandon();
    throw error;
  } finally {
    abort.dispose();
  }
}

const canPushFrames = (track: MediaStreamTrack | undefined): track is CanvasCaptureMediaStreamTrack =>
  track !== undefined && "requestFrame" in track && typeof track.requestFrame === "function";

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context || typeof canvas.captureStream !== "function") throw new VideoExportUnsupported("this browser cannot capture a canvas");
  return { canvas, context };
}

async function decoded(svg: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = svgDataUrl(svg);
  await image.decode();
  return image;
}

function recorderOf(stream: MediaStream, mimeType: string): { recorder: MediaRecorder; done: Promise<Blob> } {
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.addEventListener("dataavailable", (event) => chunks.push(event.data));
  const done = new Promise<Blob>((resolve, reject) => {
    recorder.addEventListener("stop", () => resolve(new Blob(chunks, { type: "video/webm" })));
    recorder.addEventListener("error", () => reject(new Error(`the ${mimeType} recorder failed`)));
  });
  recorder.start();
  return { recorder, done };
}

/** The recorder, or the tracks stopped: a browser can still refuse to build or start one after saying it supports the type. */
function startedRecorder(stream: MediaStream, mimeType: string, end: () => void): ReturnType<typeof recorderOf> {
  try {
    return recorderOf(stream, mimeType);
  } catch (error) {
    end();
    throw error;
  }
}

// Transparent areas are filled white: not every browser's WebM keeps alpha, and black would read as part of the picture.
const VIDEO_BACKGROUND = "#ffffff";

/** The canvas's stream; a browser that has the method but refuses the capture cannot record, as one without it cannot. */
function capturedStream(canvas: HTMLCanvasElement): MediaStream {
  try {
    return canvas.captureStream(0);
  } catch (error) {
    throw new VideoExportUnsupported(`this browser cannot capture a canvas: ${String(error)}`);
  }
}

function canvasSink(width: number, height: number, mimeType: string): VideoSink {
  const { canvas, context } = canvasOf(width, height);
  const stream = capturedStream(canvas);
  const end = () => stream.getTracks().forEach((each) => each.stop());
  const track = stream.getVideoTracks()[0];
  if (!canPushFrames(track)) {
    end();
    throw new VideoExportUnsupported("this browser cannot push canvas frames");
  }
  const { recorder, done } = startedRecorder(stream, mimeType, end);
  return {
    prepare: async (svg) => {
      const image = await decoded(svg);
      return () => {
        context.fillStyle = VIDEO_BACKGROUND;
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        track.requestFrame();
      };
    },
    finish: async () => {
      try {
        recorder.stop();
        return await done;
      } finally {
        end();
      }
    },
    // Called more than once (the abort, then the failure it causes): each step does nothing the second time.
    abandon: () => {
      if (recorder.state !== "inactive") recorder.stop();
      end();
    },
  };
}

// A partial implementation can throw from the probe itself; that is a browser that cannot record, not a failed recording.
function browserCanRecord(type: string): boolean {
  try {
    return typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type);
  } catch {
    return false;
  }
}

/** The animation as a WebM video, recorded in real time in this browser. Throws `VideoExportUnsupported` when it cannot. */
export async function recordWebm(animation: Animation, options: RecordOptions = {}, clock: Clock = realClock): Promise<Blob> {
  const mimeType = pickWebmType(browserCanRecord);
  if (!mimeType) throw new VideoExportUnsupported("this browser cannot record WebM");
  const { width, height } = videoSize(animation);
  return recordFrames(animation, canvasSink(width, height, mimeType), clock, options);
}
