// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { Overview } from "../../../common/overview.js";
import { mountOverviewRoute } from "../../../server/routes/overview-routes.js";

const EMPTY: Overview = { waiting: [], projects: [], issues: [] };
let server: Server | undefined;

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
  vi.restoreAllMocks();
});

async function ask(read: () => Promise<Overview>): Promise<Response> {
  const app = express();
  mountOverviewRoute(app, { read });
  const listening = app.listen(0, "127.0.0.1");
  server = listening;
  await new Promise<void>((resolve) => listening.once("listening", () => resolve()));
  const address = listening.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return fetch(`http://127.0.0.1:${port}/api/overview`);
}

describe("GET /api/overview", () => {
  it("answers what was read", async () => {
    const res = await ask(async () => EMPTY);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(EMPTY);
  });

  it("answers 500 when the read throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await ask(async () => {
      throw new Error("boom");
    });
    expect(res.status).toBe(500);
  });
});
