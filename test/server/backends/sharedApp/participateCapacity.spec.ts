// @vitest-environment node
//
// What a participant's agent is told about a `capacity` collection: which ceiling the write is held
// to, and what a failed counted write was. `full` and a missing counter must never read as a
// network blip (`failed` tells the agent to read and maybe retry) or as a bare rules refusal.
import { describe, expect, it } from "vitest";
import { capacityFor, submitReason } from "../../../../server/backends/sharedApp/participate/submit.js";
import { CAPACITY_FULL, NO_COUNTER } from "../../../../server/backends/sharedApp/capacity.js";
import { TAKEN } from "../../../../server/backends/sharedApp/itemWrites.js";

describe("capacityFor", () => {
  it("reads the app document when the participant may", () => {
    expect(capacityFor({ submit: {}, collections: { seats: { capacity: 5 } } }, { capacity: 9 }, "seats")).toBe(5);
    expect(capacityFor({ submit: {}, collections: { seats: {} } }, { capacity: 9 }, "seats")).toBe("absent");
  });

  it("falls back to the published form when the app document is out of reach", () => {
    expect(capacityFor(undefined, { fields: {}, capacity: 9 }, "seats")).toBe(9);
    expect(capacityFor(undefined, { fields: {} }, "seats")).toBe("absent");
    expect(capacityFor(undefined, null, "seats")).toBe("absent");
  });

  it("calls an unusable ceiling malformed from either source", () => {
    expect(capacityFor({ submit: {}, collections: { seats: { capacity: 0 } } }, null, "seats")).toBe("malformed");
    expect(capacityFor(undefined, { capacity: "9" }, "seats")).toBe("malformed");
  });
});

describe("submitReason", () => {
  it("names a full collection as full, whatever the refusal flag says", () => {
    expect(submitReason({ error: CAPACITY_FULL, refusal: false })).toBe("full");
  });

  it("puts a missing counter on the host side, not on a retry", () => {
    expect(submitReason({ error: NO_COUNTER, refusal: false })).toBe("host");
  });

  it("keeps the answers it gave before", () => {
    expect(submitReason({ error: TAKEN, refusal: false })).toBe("taken");
    expect(submitReason({ error: "Missing or insufficient permissions.", refusal: true })).toBe("rules");
    expect(submitReason({ error: "offline", refusal: false })).toBe("failed");
  });
});
