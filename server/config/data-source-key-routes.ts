// Settings' data-source keys (#3985): where each key comes from, and saving or removing one. No
// answer carries a key — once saved it is only ever read by the server, for the fetch it is for.
import type { Express, NextFunction, Request, Response } from "express";
import { isRecord } from "../../common/isRecord.js";
import { isDataSourceId, type DataSourceId } from "../../common/dataSources.js";
import { checkDataSourceKeyInput } from "../../common/dataSourceKeys.js";
import { requestBody } from "../routes/requestBody.js";
import { requestOriginAllowed, type OriginPredicate } from "../routes/same-origin-guard.js";
import type { DataSourceKeyStore } from "./data-source-keys.js";

export const DATA_SOURCE_KEYS_API = "/api/data-source-keys";

interface DataSourceKeyRouteOptions {
  isAllowedOrigin: OriginPredicate;
  store: DataSourceKeyStore;
}

function failed(res: Response, cause: unknown, what: string): void {
  // The store's errors name a file and an fs reason, never a key; a route error never echoes the body.
  console.error(`[data-source-keys] ${what}:`, cause instanceof Error ? cause.message : String(cause));
  res.status(500).json({ error: what });
}

/** The data source the route names, or null after answering 404 for an id nothing declares. */
function namedDataSource(req: Request, res: Response): DataSourceId | null {
  const { id } = req.params;
  if (isDataSourceId(id)) return id;
  res.status(404).json({ error: "unknown data source" });
  return null;
}

export function mountDataSourceKeyRoutes(app: Express, { isAllowedOrigin, store }: DataSourceKeyRouteOptions): void {
  const forbidden = (req: Request, res: Response): boolean => {
    if (requestOriginAllowed(req, isAllowedOrigin)) return false;
    res.status(403).json({ error: "forbidden origin" });
    return true;
  };
  const sendStatuses = async (res: Response): Promise<void> => {
    res.json({ sources: await store.statuses() });
  };

  app.get(DATA_SOURCE_KEYS_API, async (req: Request, res: Response) => {
    if (forbidden(req, res)) return;
    try {
      await sendStatuses(res);
    } catch (cause) {
      failed(res, cause, "reading data source keys failed");
    }
  });

  app.post(`${DATA_SOURCE_KEYS_API}/:id`, async (req: Request, res: Response) => {
    if (forbidden(req, res)) return;
    const id = namedDataSource(req, res);
    if (id === null) return;
    const input = checkDataSourceKeyInput(requestBody(req.body).value);
    if (!input.ok) {
      res.status(400).json({ error: input.error });
      return;
    }
    try {
      await store.save(id, input.value);
      await sendStatuses(res);
    } catch (cause) {
      failed(res, cause, "saving the data source key failed");
    }
  });

  app.delete(`${DATA_SOURCE_KEYS_API}/:id`, async (req: Request, res: Response) => {
    if (forbidden(req, res)) return;
    const id = namedDataSource(req, res);
    if (id === null) return;
    try {
      await store.remove(id);
      await sendStatuses(res);
    } catch (cause) {
      failed(res, cause, "removing the data source key failed");
    }
  });

  // The global JSON parser runs before these routes, and its error carries the raw body (the key), which
  // Express's default handler would print to the server log. Answered here, without the body.
  app.use(DATA_SOURCE_KEYS_API, (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
    if (!isRecord(err) || err.type !== "entity.parse.failed") {
      next(err);
      return;
    }
    res.status(400).json({ error: "the request body is not valid JSON" });
  });
}
