// @vitest-environment node
import { describe, expect, it } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { bodySession, requireBodySession } from "../../../server/routes/requiredSession.js";

describe("bodySession", () => {
  it.each([
    [{ session: "s1" }, "s1"],
    [{ session: " " }, " "],
    [{ session: "s1", other: 1 }, "s1"],
    // Read through the prototype, as the routes' own `req.body.session` did.
    [Object.create({ session: "inherited" }), "inherited"],
    [Object.assign(Object.create(null), { session: "bare" }), "bare"],
  ])("takes the session a body names: %o", (body, expected) => {
    expect(bodySession(body)).toBe(expected);
  });

  it.each([
    ["no body", undefined],
    ["null", null],
    ["a string body", "s1"],
    ["a number body", 0],
    ["an array, even one carrying the key", Object.assign(["s1"], { session: "s1" })],
    ["no session key", {}],
    ["an empty session", { session: "" }],
    ["a number", { session: 1 }],
    ["false", { session: false }],
    ["null", { session: null }],
    ["an array", { session: ["s1"] }],
    ["an object", { session: { id: "s1" } }],
  ])("answers an empty string for %s", (_name, body) => {
    expect(bodySession(body)).toBe("");
  });
});

describe("requireBodySession", () => {
  const app = express();
  app.use(express.json());
  app.post("/s", (req, res) => {
    const session = requireBodySession(req, res);
    if (session === null) return;
    res.json({ session });
  });
  const call = routeCall(app);

  it("hands back the session and leaves the answer to the route", async () => {
    const res = await call("/s", jsonPost({ session: "s1" }));
    expect([res.status, res.body]).toEqual([200, { session: "s1" }]);
  });

  it.each([{}, { session: "" }, { session: 7 }])("answers 400 for a body naming no session: %o", async (body) => {
    const res = await call("/s", jsonPost(body));
    expect([res.status, res.body]).toEqual([400, { error: "session is required" }]);
  });
});
