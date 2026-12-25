// @vitest-environment node
import { describe, it, expect, inject } from "vitest";
import os from "node:os";
import path from "node:path";
import { MULMOTERMINAL_HOME } from "../../server/config/env.js";

describe("the home folder a spec runs under", () => {
  it("is one of its own, not the account's", () => {
    expect(os.homedir()).not.toBe(os.userInfo().homedir);
    expect(path.dirname(os.homedir())).toBe(inject("specHomes"));
  });

  it("is moved before a module of the server settles where its state lives", () => {
    expect(MULMOTERMINAL_HOME).toBe(path.join(os.homedir(), ".mulmoterminal"));
  });
});
