import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { MAX_TEXT_LENGTH, MAX_TEXTS, type TimedText } from "../../../plugins/editVideo/edit";
import TextEditor from "../../../plugins/editVideo/TextEditor.vue";
import { i18n } from "../../../src/i18n";
import { UI_LOCALES } from "../../../src/composables/uiLanguage";

const welcome: TimedText = { text: "Welcome", start: 0, end: 3, position: "top" };
const texts: TimedText[] = [welcome, { text: "Two\nlines", start: 10 / 3, end: 12, position: "bottom" }];

const mountEditor = (props: Partial<{ texts: readonly TimedText[]; length: number; time: number; selected: number | null }> = {}) =>
  mount(TextEditor, { props: { texts, length: 12, time: 4.5, selected: null, ...props } });

const rows = (wrapper: ReturnType<typeof mountEditor>) => wrapper.findAll('[data-testid="edit-video-text-item"]');
const field = <T extends Element>(wrapper: ReturnType<typeof mountEditor>, row: number, name: string) =>
  rows(wrapper)[row]?.get<T>(`[data-testid="edit-video-text-${name}"]`);

describe("TextEditor", () => {
  it("lists every text with its words, times to a hundredth, and position", () => {
    const wrapper = mountEditor();
    expect(rows(wrapper)).toHaveLength(2);
    expect(field<HTMLTextAreaElement>(wrapper, 1, "words")?.element.value).toBe("Two\nlines");
    expect(field<HTMLInputElement>(wrapper, 1, "start")?.element.value).toBe("3.33");
    expect(field<HTMLInputElement>(wrapper, 1, "end")?.element.value).toBe("12");
    expect(field<HTMLSelectElement>(wrapper, 0, "position")?.element.value).toBe("top");
    expect(field<HTMLTextAreaElement>(wrapper, 0, "words")?.attributes("maxlength")).toBe(String(MAX_TEXT_LENGTH));
  });

  it("says there is no text, and still offers to add one", () => {
    const wrapper = mountEditor({ texts: [] });
    expect(wrapper.text()).toContain("No text over the video");
    expect(wrapper.get('[data-testid="edit-video-add-text"]').attributes("disabled")).toBeUndefined();
  });

  it("adds a text at the play head, with words to start from", async () => {
    const wrapper = mountEditor();
    const add = wrapper.get('[data-testid="edit-video-add-text"]');
    expect(add.text()).toContain("Add text at 0:04.5");
    await add.trigger("click");
    expect(wrapper.emitted("add")).toEqual([["New text"]]);
  });

  it("offers no add for a full list or an edit with no time", () => {
    const full = Array.from({ length: MAX_TEXTS }, () => welcome);
    expect(mountEditor({ texts: full }).get('[data-testid="edit-video-add-text"]').attributes("disabled")).toBeDefined();
    expect(mountEditor({ length: 0 }).get('[data-testid="edit-video-add-text"]').attributes("disabled")).toBeDefined();
  });

  it("applies words when the field is left, and shows the edit's words until the card answers", async () => {
    const wrapper = mountEditor();
    const words = field<HTMLTextAreaElement>(wrapper, 0, "words");
    await words?.setValue("Hello");
    expect(wrapper.emitted("setWords")).toEqual([[0, "Hello"]]);
    expect(words?.element.value).toBe("Welcome");
  });

  it("applies a start or end time when the field is left", async () => {
    const wrapper = mountEditor();
    await field(wrapper, 1, "start")?.setValue("4.25");
    await field(wrapper, 0, "end")?.setValue("2");
    expect(wrapper.emitted("setStart")).toEqual([[1, 4.25]]);
    expect(wrapper.emitted("setEnd")).toEqual([[0, 2]]);
  });

  it("sends no time for an empty field, and puts the edit's time back", async () => {
    const wrapper = mountEditor();
    const start = field<HTMLInputElement>(wrapper, 0, "start");
    await start?.setValue("");
    await field(wrapper, 0, "end")?.setValue("   ");
    expect(wrapper.emitted("setStart")).toBeUndefined();
    expect(wrapper.emitted("setEnd")).toBeUndefined();
    expect(start?.element.value).toBe("0");
  });

  it("changes the position, and ignores a value that is not one", async () => {
    const wrapper = mountEditor();
    const position = field<HTMLSelectElement>(wrapper, 1, "position");
    await position?.setValue("middle");
    expect(wrapper.emitted("setPosition")).toEqual([[1, "middle"]]);
    if (position) position.element.value = "left";
    await position?.trigger("change");
    expect(wrapper.emitted("setPosition")).toHaveLength(1);
  });

  it("deletes and jumps to a row, by buttons named for it", async () => {
    const wrapper = mountEditor();
    const remove = field(wrapper, 1, "remove");
    const jump = field(wrapper, 1, "jump");
    expect(remove?.attributes("aria-label")).toBe("Delete text 2");
    expect(jump?.attributes("aria-label")).toBe("Play text 2 from 0:03.3");
    await remove?.trigger("click");
    await jump?.trigger("click");
    expect(wrapper.emitted("remove")).toEqual([[1]]);
    expect(wrapper.emitted("jump")).toEqual([[1]]);
  });

  it("moves a row to the play head, by a button that names the time", async () => {
    const wrapper = mountEditor();
    const move = field(wrapper, 0, "move");
    expect(move?.attributes("aria-label")).toBe("Move text 1 to start at the play head, 0:04.5");
    await move?.trigger("click");
    expect(wrapper.emitted("moveToPlayHead")).toEqual([[0]]);
  });

  it("says a text starting at or after the edit's end is not seen, and only that one", () => {
    const wrapper = mountEditor({ length: 3 });
    expect(rows(wrapper)[0]?.find('[data-testid="edit-video-text-after-end"]').exists()).toBe(false);
    expect(rows(wrapper)[1]?.find('[data-testid="edit-video-text-after-end"]').text()).toContain("not seen");
    expect(mountEditor().find('[data-testid="edit-video-text-after-end"]').exists()).toBe(false);
  });

  it("marks the selected row, and selects a row when focus enters it", async () => {
    const wrapper = mountEditor({ selected: 1 });
    expect(rows(wrapper)[1]?.attributes("aria-current")).toBe("true");
    expect(rows(wrapper)[0]?.attributes("aria-current")).toBeUndefined();
    await field(wrapper, 0, "start")?.trigger("focusin");
    expect(wrapper.emitted("select")).toEqual([[0]]);
  });

  it("labels every control, so each can be reached and named from the keyboard", () => {
    const wrapper = mountEditor();
    const controls = rows(wrapper)[0]?.findAll("textarea, input, select") ?? [];
    expect(controls).toHaveLength(4);
    controls.forEach((control) => expect(control.element.closest("label")?.textContent?.trim()).not.toBe(""));
    expect(rows(wrapper)[0]?.get("legend").text()).toBe("Text 1");
  });

  it("speaks every UI language, with no key left untranslated", () => {
    const english = mountEditor().text();
    UI_LOCALES.filter(({ code }) => code !== "en").forEach(({ code }) => {
      i18n.global.locale.value = code;
      const wrapper = mountEditor();
      expect(wrapper.text(), code).not.toContain("editVideo.");
      expect(wrapper.text(), code).not.toBe(english);
      expect(field(wrapper, 0, "remove")?.attributes("aria-label"), code).not.toContain("editVideo.");
      wrapper.unmount();
    });
  });
});
