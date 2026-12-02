import { describe, it, expect } from "vitest";
import { appArguments, appFormFields, emptyValues } from "../../../src/utils/appForm";

const SCHEMA = {
  type: "object",
  properties: {
    exposure: { type: "number", description: "EV" },
    imagePath: { type: "string", description: "The photo" },
    look: { type: "string", enum: ["warm", "cool"] },
    flip: { type: "boolean" },
    turns: { type: "integer" },
    crop: { type: "object" },
    adjustments: { type: "object", properties: { exposure: { type: "number" } } },
    filter: { type: "object", required: ["name"] },
    caption: { type: "string" },
    either: { anyOf: [{ type: "string" }, { type: "number" }] },
  },
  required: ["imagePath", "flip", "adjustments", "filter"],
};

describe("appFormFields", () => {
  it("gives each property a control, required ones first, paths with the file dialog", () => {
    const fields = appFormFields(SCHEMA);
    expect(fields.map((field) => [field.name, field.kind, field.required])).toEqual([
      ["imagePath", "path", true],
      ["flip", "boolean", true],
      ["adjustments", "json", true],
      ["filter", "json", true],
      ["exposure", "number", false],
      ["look", "choice", false],
      ["turns", "integer", false],
      ["crop", "json", false],
      ["caption", "text", false],
      ["either", "json", false],
    ]);
    expect(fields.find((field) => field.name === "look")?.choices).toEqual(["warm", "cool"]);
    expect(fields[0]?.description).toBe("The photo");
  });

  it.each([null, undefined, "x", [], {}, { properties: [] }, { properties: null }])("gives no fields for %j", (schema) => {
    expect(appFormFields(schema)).toEqual([]);
  });

  it("ignores a required list that is not names, and a property that is not a schema", () => {
    expect(appFormFields({ properties: { a: 1 }, required: "a" })).toEqual([
      { name: "a", kind: "json", required: false, description: "", choices: [], emptyObject: false },
    ]);
  });
});

describe("appArguments", () => {
  const fields = appFormFields(SCHEMA);
  const filled = (values: Record<string, string | boolean>) => ({ ...emptyValues(fields), ...values });

  it("sends what was filled, leaving out empty optional fields and unchecked optional boxes", () => {
    const base = { imagePath: " /a.jpg ", filter: '{"name":"warm"}' };
    expect(appArguments(fields, filled({ ...base, exposure: "0.5", turns: "2", look: "warm", crop: '{"x":1}' }))).toEqual({
      ok: true,
      args: { imagePath: "/a.jpg", flip: false, adjustments: {}, filter: { name: "warm" }, exposure: 0.5, turns: 2, look: "warm", crop: { x: 1 } },
    });
    expect(appArguments(fields, filled({ ...base, flip: true, adjustments: '{"exposure":1}' }))).toMatchObject({
      ok: true,
      args: { flip: true, adjustments: { exposure: 1 } },
    });
  });

  it.each([
    [{}, "imagePath", "required"],
    [{ imagePath: "   " }, "imagePath", "required"],
    [{ imagePath: "/a" }, "filter", "required"],
    [{ imagePath: "/a", filter: "{}", exposure: "x" }, "exposure", "notNumber"],
    [{ imagePath: "/a", filter: "{}", exposure: "Infinity" }, "exposure", "notNumber"],
    [{ imagePath: "/a", filter: "{}", turns: "1.5" }, "turns", "notInteger"],
    [{ imagePath: "/a", filter: "{}", crop: "{nope" }, "crop", "notJson"],
  ])("stops at %j with %s %s", (values, field, problem) => {
    expect(appArguments(fields, filled(values))).toEqual({ ok: false, field, problem });
  });

  it("calls an app with no fields with {}", () => {
    expect(appArguments([], {})).toEqual({ ok: true, args: {} });
  });
});
