// The Overview screen's read (#4225): every session stopped on the user, and what each project is running.
import type { Express } from "express";
import type { Overview } from "../../common/overview.js";
import { messageOf } from "../errors.js";

export interface OverviewRouteDeps {
  read: () => Promise<Overview>;
}

export function mountOverviewRoute(app: Express, deps: OverviewRouteDeps): void {
  app.get("/api/overview", async (_req, res) => {
    try {
      return res.json(await deps.read());
    } catch (err) {
      console.error(`[api] /api/overview failed: ${messageOf(err)}`);
      return res.status(500).json({ error: "could not read the overview" });
    }
  });
}
