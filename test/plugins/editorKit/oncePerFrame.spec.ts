import { afterEach, describe, expect, it, vi } from "vitest";
import { oncePerFrame } from "../../../plugins/editorKit/oncePerFrame";

const frames: (() => void)[] = [];
const nextFrame = () => frames.splice(0).forEach((frame) => frame());

afterEach(() => {
  frames.length = 0;
  vi.unstubAllGlobals();
});

function stubFrames() {
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
}

describe("oncePerFrame", () => {
  it("paints once at the next frame however many times it is asked before then", () => {
    stubFrames();
    const paint = vi.fn();
    const schedule = oncePerFrame(paint);
    schedule();
    schedule();
    schedule();
    expect(paint).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);
    nextFrame();
    expect(paint).toHaveBeenCalledTimes(1);
  });

  it("asks for a new frame once the last one has painted", () => {
    stubFrames();
    const paint = vi.fn();
    const schedule = oncePerFrame(paint);
    schedule();
    nextFrame();
    schedule();
    expect(frames).toHaveLength(1);
    nextFrame();
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it("paints what is current at the frame, not when it was asked", () => {
    stubFrames();
    const seen: number[] = [];
    const state = { value: 1 };
    const schedule = oncePerFrame(() => seen.push(state.value));
    schedule();
    state.value = 2;
    nextFrame();
    expect(seen).toEqual([2]);
  });

  it("keeps each scheduler's pending frame to itself", () => {
    stubFrames();
    const first = vi.fn();
    const second = vi.fn();
    oncePerFrame(first)();
    oncePerFrame(second)();
    nextFrame();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
