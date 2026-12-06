import { describe, it, expect } from "vitest";
import { transcriptionLanguage } from "../../../plugins/editVideo/transcriptionLanguage";

describe("transcriptionLanguage", () => {
  it("lets whisper detect the language when voice input follows the browser's", () => {
    expect(transcriptionLanguage("locale")).toBe("auto");
  });

  it("keeps detection when that is the setting", () => {
    expect(transcriptionLanguage("auto")).toBe("auto");
  });

  it("uses a language the user fixed", () => {
    expect(transcriptionLanguage("ja")).toBe("ja");
    expect(transcriptionLanguage("en")).toBe("en");
  });
});
