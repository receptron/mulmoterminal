// GET /api/feature-list?lang= — the guide's feature list in the reader's language, for Settings'
// Help group (#3809). Read-only, and read from the package: the page ships in `files`.
import type { Express } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { guideLanguageFor, type GuideLanguage } from "../../common/whatsNew.js";
import { packagePath } from "../infra/fs/package-root.js";
import { toFeatureListPage } from "./page.js";

const FEATURE_LIST_FILE = "feature-list.md";

export interface FeatureListDeps {
  guideDir: string;
}

const defaultDeps: FeatureListDeps = { guideDir: packagePath("docs", "guide") };

const readPage = (guideDir: string, language: GuideLanguage): Promise<string | null> =>
  readFile(path.join(guideDir, language, FEATURE_LIST_FILE), "utf-8").catch(() => null);

export function mountFeatureListRoutes(app: Express, deps: FeatureListDeps = defaultDeps): void {
  app.get("/api/feature-list", async (req, res) => {
    const language = guideLanguageFor(typeof req.query.lang === "string" ? req.query.lang : "");
    const localized = await readPage(deps.guideDir, language);
    if (localized !== null) return res.json(toFeatureListPage(localized, language));
    // Only Japanese has its own page besides English, so English is the one every reader can fall back to.
    const english = language === "en" ? null : await readPage(deps.guideDir, "en");
    if (english !== null) return res.json(toFeatureListPage(english, "en"));
    return res.status(404).json({ error: `no ${FEATURE_LIST_FILE} under ${deps.guideDir}` });
  });
}
