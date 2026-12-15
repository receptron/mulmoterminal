import { describe, it, expect } from "vitest";
import { isNewVersionOfSameFile, resumeTime_s } from "../../../src/components/mediaResume";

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

describe("resumeTime_s", () => {
  it("returns where it was", () => {
    expect(resumeTime_s({ time_s: 12.5, paused: false }, 60)).toBe(12.5);
  });

  it("stops at the end of a shorter new version", () => {
    expect(resumeTime_s({ time_s: 50, paused: true }, 20)).toBe(20);
  });

  it("keeps the time when the length is not known yet", () => {
    expect(resumeTime_s({ time_s: 7, paused: true }, Number.NaN)).toBe(7);
    expect(resumeTime_s({ time_s: 7, paused: true }, Number.POSITIVE_INFINITY)).toBe(7);
  });

  it.each([Number.NaN, -3, 0])("starts at 0 for a time of %s", (time_s) => {
    expect(resumeTime_s({ time_s, paused: true }, 60)).toBe(0);
  });
});
