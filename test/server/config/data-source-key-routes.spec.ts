// @vitest-environment node
// The store is stubbed: these pin what the routes accept and that no answer carries a key.
import { describe, expect, it, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountDataSourceKeyRoutes } from "../../../server/config/data-source-key-routes";
import type { DataSourceKeyStore } from "../../../server/config/data-source-keys";

const SECRET = "very-secret-app-id";

function stubStore(over: Partial<DataSourceKeyStore> = {}): DataSourceKeyStore {
  return {
    statuses: vi.fn(async () => [{ id: "estat" as const, origin: "settings" as const, saved: true }]),
    key: vi.fn(async () => SECRET),
    save: vi.fn(async () => undefined),
    remove: vi.fn(async () => undefined),
    ...over,
  };
}

const appWith = (store: DataSourceKeyStore, allowOrigin = true) => {
  const app = express();
  app.use(express.json());
  mountDataSourceKeyRoutes(app, { isAllowedOrigin: () => allowOrigin, store });
  return app;
};

describe("mountDataSourceKeyRoutes", () => {
  it("GET lists origins only", async () => {
    const res = await routeCall(appWith(stubStore()))("/api/data-source-keys");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sources: [{ id: "estat", origin: "settings", saved: true }] });
    expect(res.text).not.toContain(SECRET);
  });

  it("POST saves a trimmed key and answers the origins, not the key", async () => {
    const store = stubStore();
    const res = await routeCall(appWith(store))("/api/data-source-keys/estat", jsonPost({ value: `  ${SECRET}  ` }));
    expect(res.status).toBe(200);
    expect(store.save).toHaveBeenCalledWith("estat", SECRET);
    expect(res.text).not.toContain(SECRET);
  });

  it.each([{}, { value: "" }, { value: 7 }, { value: "a b" }])("POST refuses %j with 400 and saves nothing", async (body) => {
    const store = stubStore();
    const res = await routeCall(appWith(store))("/api/data-source-keys/estat", jsonPost(body));
    expect(res.status).toBe(400);
    expect(store.save).not.toHaveBeenCalled();
  });

  it("an error answer does not echo the submitted value", async () => {
    const res = await routeCall(appWith(stubStore()))("/api/data-source-keys/estat", jsonPost({ value: `${SECRET} tail` }));
    expect(res.status).toBe(400);
    expect(res.text).not.toContain(SECRET);
  });

  it.each(["unknown", "toString", "ESTAT"])("POST and DELETE answer 404 for %s", async (id) => {
    const store = stubStore();
    const call = routeCall(appWith(store));
    expect((await call(`/api/data-source-keys/${id}`, jsonPost({ value: "x" }))).status).toBe(404);
    expect((await call(`/api/data-source-keys/${id}`, { method: "DELETE" })).status).toBe(404);
    expect(store.save).not.toHaveBeenCalled();
    expect(store.remove).not.toHaveBeenCalled();
  });

  it("DELETE removes the saved key", async () => {
    const store = stubStore();
    const res = await routeCall(appWith(store))("/api/data-source-keys/estat", { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(store.remove).toHaveBeenCalledWith("estat");
  });

  it("refuses a state change from a foreign origin", async () => {
    const store = stubStore();
    const call = routeCall(appWith(store, false));
    expect((await call("/api/data-source-keys/estat", jsonPost({ value: "x" }))).status).toBe(403);
    expect((await call("/api/data-source-keys/estat", { method: "DELETE" })).status).toBe(403);
    expect(store.save).not.toHaveBeenCalled();
    expect(store.remove).not.toHaveBeenCalled();
  });

  it("a malformed JSON body is a 400 that neither answers nor logs the key", async () => {
    const app = appWith(stubStore());
    app.set("env", "production");
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await routeCall(app)("/api/data-source-keys/estat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: '{"value":' + SECRET + "}",
    });
    expect(res.status).toBe(400);
    expect(res.text).not.toContain(SECRET);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(SECRET);
    errorLog.mockRestore();
  });

  it("a store failure is a 500 that names no key", async () => {
    const store = stubStore({ save: vi.fn(async () => Promise.reject(new Error("cannot write /x/keys.json: EACCES"))) });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await routeCall(appWith(store))("/api/data-source-keys/estat", jsonPost({ value: SECRET }));
    expect(res.status).toBe(500);
    expect(res.text).not.toContain(SECRET);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(SECRET);
    errorLog.mockRestore();
  });
});
