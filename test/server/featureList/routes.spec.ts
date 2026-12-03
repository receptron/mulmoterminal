// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import express from "express";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { routeCall } from "../../helpers/routeCall";
import { mountFeatureListRoutes } from "../../../server/featureList/routes.js";

let guideDir: string;

const writePage = (language: string, title: string) => {
  mkdirSync(path.join(guideDir, language), { recursive: true });
  writeFileSync(path.join(guideDir, language, "feature-list.md"), `---\nnav_title: ${title}\nas_of: 1.2.3\n---\n\n# ${title}\n\nBody of ${title}\n`);
};

const call = (query: string) => {
  const app = express();
  mountFeatureListRoutes(app, { guideDir });
  return routeCall(app)(`/api/feature-list${query}`);
};

beforeEach(() => {
  guideDir = mkdtempSync(path.join(os.tmpdir(), "feature-list-"));
  writePage("en", "Feature list");
  writePage("ja", "全機能リスト");
});

afterEach(() => {
  rmSync(guideDir, { recursive: true, force: true });
});

describe("GET /api/feature-list", () => {
  it("answers the Japanese page for ja", async () => {
    const res = await call("?lang=ja");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      title: "全機能リスト",
      asOf: "1.2.3",
      markdown: "Body of 全機能リスト",
      url: "https://www.mulmoterminal.com/guide/ja/feature-list.html",
    });
  });

  it.each(["?lang=en", "?lang=ko", "?lang=zh-CN", "", "?lang=../../etc", "?lang=ja&lang=en"])("answers English for %j", async (query) => {
    const res = await call(query);
    expect(res.status).toBe(200);
    expect(res.body.title).toBe("Feature list");
  });

  it("falls back to English when the Japanese page is missing", async () => {
    rmSync(path.join(guideDir, "ja"), { recursive: true });
    const res = await call("?lang=ja");
    expect(res.body).toMatchObject({ title: "Feature list", url: "https://www.mulmoterminal.com/guide/en/feature-list.html" });
  });

  it("answers 404 when there is no page at all", async () => {
    rmSync(path.join(guideDir, "en"), { recursive: true });
    rmSync(path.join(guideDir, "ja"), { recursive: true });
    expect((await call("?lang=ja")).status).toBe(404);
    expect((await call("?lang=en")).status).toBe(404);
  });
});
