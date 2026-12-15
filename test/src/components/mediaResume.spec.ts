import { describe, it, expect } from "vitest";
import { isNewVersionOfSameFile, pendingAcrossSwap, resumePlan } from "../../../src/components/mediaResume";

describe("isNewVersionOfSameFile", () => {
  it.each([
    ["/api/files/raw?path=a.mp4&v=1", "/api/files/raw?path=a.mp4&v=2"],
    ["/api/files/raw?v=1&path=a.mp4", "/api/files/raw?path=a.mp4&v=2"],
    ["/api/files/granted/t/a.mp4?v=1", "/api/files/granted/t/a.mp4?v=9"],
    ["/api/files/granted/t/a.mp4", "/api/files/granted/t/a.mp4?v=9"],
  ])("resumes %s -> %s", (before, after) => {
    expect(isNewVersionOfSameFile(before, after)).toBe(true);
  });

  it.each([
    ["another file", "/api/files/raw?path=a.mp4&v=1", "/api/files/raw?path=b.mp4&v=1"],
    ["the same src", "/api/files/raw?path=a.mp4&v=1", "/api/files/raw?path=a.mp4&v=1"],
    ["a first src", "", "/api/files/raw?path=a.mp4&v=1"],
    ["a cleared src", "/api/files/raw?path=a.mp4&v=1", ""],
    ["another host", "/h1/api/files/raw?path=a.mp4&v=1", "/h2/api/files/raw?path=a.mp4&v=2"],
  ])("does not resume for %s", (_label, before, after) => {
    expect(isNewVersionOfSameFile(before, after)).toBe(false);
  });
});

describe("resumePlan", () => {
  it("returns where it was, playing on if it was", () => {
    expect(resumePlan({ time_s: 12.5, paused: false }, 60)).toEqual({ time_s: 12.5, play: true });
    expect(resumePlan({ time_s: 12.5, paused: true }, 60)).toEqual({ time_s: 12.5, play: false });
  });

  it.each([20, 50])("stops at the end of a shorter new version without playing (was at %s)", (time_s) => {
    expect(resumePlan({ time_s, paused: false }, 20)).toEqual({ time_s: 20, play: false });
  });

  it("keeps the time when the length is not known yet", () => {
    expect(resumePlan({ time_s: 7, paused: false }, Number.NaN)).toEqual({ time_s: 7, play: true });
    expect(resumePlan({ time_s: 7, paused: true }, Number.POSITIVE_INFINITY)).toEqual({ time_s: 7, play: false });
  });

  it.each([Number.NaN, -3, 0])("starts at 0 for a time of %s", (time_s) => {
    expect(resumePlan({ time_s, paused: true }, 60).time_s).toBe(0);
  });
});

describe("pendingAcrossSwap", () => {
  const V1 = "/api/files/raw?path=a.mp4&v=1";
  const V2 = "/api/files/raw?path=a.mp4&v=2";
  const OTHER = "/api/files/raw?path=b.mp4&v=1";
  const now = () => ({ time_s: 3, paused: false });

  it("takes the player's state on a new version", () => {
    expect(pendingAcrossSwap(null, V1, V2, now)).toEqual({ time_s: 3, paused: false });
  });

  it("keeps what it remembers through a second new version", () => {
    expect(pendingAcrossSwap({ time_s: 12, paused: false }, V1, V2, now)).toEqual({ time_s: 12, paused: false });
  });

  it("forgets on another file", () => {
    expect(pendingAcrossSwap({ time_s: 12, paused: false }, V1, OTHER, now)).toBeNull();
  });

  it("is null when there is no player to read", () => {
    expect(pendingAcrossSwap(null, V1, V2, () => null)).toBeNull();
  });
});
