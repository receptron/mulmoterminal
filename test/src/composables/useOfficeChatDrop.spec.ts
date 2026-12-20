// The office chat's drop zone and upload state, driven with the events a browser sends.
import { describe, it, expect, vi, afterEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { resetOfficeDrops, useOfficeChatDrop, type OfficeChatDrop } from "../../../src/composables/useOfficeChatDrop";
import type { AttachmentUploadResponse } from "../../../common/officeAttachment";
import type { RawFileResult } from "../../../src/components/dropUpload";

type Upload = (file: File) => Promise<RawFileResult<AttachmentUploadResponse>>;

const saved = (name: string): RawFileResult<AttachmentUploadResponse> => ({
  ok: true,
  answer: {
    path: `data/attachments/2026/12/${name}`,
    originalPath: `data/attachments/2026/12/${name}`,
    absolutePath: `/w/data/attachments/2026/12/${name}`,
    mimeType: "text/csv",
  },
});

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  resetOfficeDrops();
});

const CELL = 7;

function host(upload: Upload, cell = CELL): OfficeChatDrop {
  let drop: OfficeChatDrop | null = null;
  wrapper = mount(
    defineComponent({
      setup() {
        drop = useOfficeChatDrop(cell, upload);
        return () => h("div");
      },
    }),
  );
  if (!drop) throw new Error("not set up");
  return drop;
}

/** A drag event as a browser sends it: jsdom has no DragEvent, so the dataTransfer is attached. */
function drag(type: string, types: string[], files: File[] = []): DragEvent {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { types, files } });
  return event as DragEvent;
}

const file = (name: string): File => new File(["a,b"], name, { type: "text/csv" });

describe("the drag", () => {
  it("shows the overlay for a file drag and keeps it while the pointer crosses children", () => {
    const drop = host(async () => saved("a.csv"));
    drop.handlers.dragenter(drag("dragenter", ["Files"]));
    drop.handlers.dragenter(drag("dragenter", ["Files"]));
    drop.handlers.dragleave(drag("dragleave", ["Files"]));
    expect(drop.dragging.value).toBe(true);
    drop.handlers.dragleave(drag("dragleave", []));
    expect(drop.dragging.value).toBe(false);
  });

  it("ignores a drag that carries no file, and leaves its default alone", () => {
    const drop = host(async () => saved("a.csv"));
    const enter = drag("dragenter", ["text/plain"]);
    drop.handlers.dragenter(enter);
    const over = drag("dragover", ["text/plain"]);
    drop.handlers.dragover(over);
    expect(drop.dragging.value).toBe(false);
    expect(enter.defaultPrevented).toBe(false);
    expect(over.defaultPrevented).toBe(false);
    drop.handlers.dragleave(drag("dragleave", ["text/plain"]));
    expect(drop.dragging.value).toBe(false);
  });

  it("is reset by a drag that ends anywhere in the window", () => {
    const drop = host(async () => saved("a.csv"));
    drop.handlers.dragenter(drag("dragenter", ["Files"]));
    window.dispatchEvent(new Event("dragend"));
    expect(drop.dragging.value).toBe(false);
    drop.handlers.dragenter(drag("dragenter", ["Files"]));
    window.dispatchEvent(new Event("drop"));
    expect(drop.dragging.value).toBe(false);
  });

  it("stops listening to the window once unmounted", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    host(async () => saved("a.csv"));
    wrapper?.unmount();
    wrapper = null;
    expect(remove.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(["drop", "dragend"]));
    remove.mockRestore();
  });
});

describe("the drop", () => {
  it("uploads the first file and holds its absolute path", async () => {
    const upload = vi.fn<Upload>(async () => saved("a.csv"));
    const drop = host(upload);
    const event = drag("drop", ["Files"], [file("a.csv"), file("b.csv")]);
    drop.handlers.dragenter(drag("dragenter", ["Files"]));
    drop.handlers.drop(event);
    expect(event.defaultPrevented).toBe(true);
    expect(drop.dragging.value).toBe(false);
    expect(drop.state.value).toEqual({ phase: "uploading", name: "a.csv" });
    await flushPromises();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]?.[0].name).toBe("a.csv");
    expect(drop.state.value).toEqual({ phase: "saved", name: "a.csv", path: "/w/data/attachments/2026/12/a.csv", unconvertedSlides: false });
  });

  it("leaves a drop with no file, or of text, alone", async () => {
    const upload = vi.fn<Upload>(async () => saved("a.csv"));
    const drop = host(upload);
    const text = drag("drop", ["text/plain"]);
    drop.handlers.drop(text);
    drop.handlers.drop(drag("drop", ["Files"], []));
    await flushPromises();
    expect(text.defaultPrevented).toBe(false);
    expect(upload).not.toHaveBeenCalled();
    expect(drop.state.value).toEqual({ phase: "idle" });
  });

  it("says when the upload failed, with the status", async () => {
    const drop = host(async () => ({ ok: false, status: 413 }));
    await drop.put(file("big.csv"));
    expect(drop.state.value).toEqual({ phase: "failed", status: 413 });
  });

  it("ignores the answer for a file a newer one replaced, or that was closed", async () => {
    const pending: ((value: RawFileResult<AttachmentUploadResponse>) => void)[] = [];
    const drop = host(() => new Promise((resolve) => pending.push(resolve)));
    void drop.put(file("first.csv"));
    void drop.put(file("second.csv"));
    pending[1]?.(saved("second.csv"));
    pending[0]?.(saved("first.csv"));
    await flushPromises();
    expect(drop.state.value).toEqual({ phase: "saved", name: "second.csv", path: "/w/data/attachments/2026/12/second.csv", unconvertedSlides: false });

    void drop.put(file("third.csv"));
    drop.dismiss();
    pending[2]?.(saved("third.csv"));
    await flushPromises();
    expect(drop.state.value).toEqual({ phase: "idle" });
  });
});

describe("a cell mounted anew", () => {
  it("gets the answer that arrives after the mount it was dropped on is gone", async () => {
    const pending: ((value: RawFileResult<AttachmentUploadResponse>) => void)[] = [];
    const upload: Upload = () => new Promise((resolve) => pending.push(resolve));
    const first = host(upload);
    void first.put(file("a.csv"));
    wrapper?.unmount();
    const again = host(upload);
    expect(again.state.value).toEqual({ phase: "uploading", name: "a.csv" });
    pending[0]?.(saved("a.csv"));
    await flushPromises();
    expect(again.state.value).toEqual({ phase: "saved", name: "a.csv", path: "/w/data/attachments/2026/12/a.csv", unconvertedSlides: false });
  });

  it("is another cell's own when the uid differs", async () => {
    const drop = host(async () => saved("a.csv"), 1);
    await drop.put(file("a.csv"));
    wrapper?.unmount();
    expect(host(async () => saved("b.csv"), 2).state.value).toEqual({ phase: "idle" });
  });
});

describe("choosing a file", () => {
  it("opens the input it was bound to, uploads the pick, and clears the input for the same file again", async () => {
    const upload = vi.fn<Upload>(async () => saved("a.csv"));
    const drop = host(upload);
    const input = document.createElement("input");
    input.type = "file";
    const click = vi.spyOn(input, "click").mockImplementation(() => undefined);
    drop.bindFileInput(input);
    drop.choose();
    expect(click).toHaveBeenCalledTimes(1);
    Object.defineProperty(input, "files", { value: [file("a.csv")], configurable: true });
    // jsdom will not hold a path in a file input's value, so the browser's is stood in for.
    let shown = "C:\\fakepath\\a.csv";
    Object.defineProperty(input, "value", { get: () => shown, set: (next: string) => (shown = next), configurable: true });
    drop.picked();
    await flushPromises();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(input.value).toBe("");
    drop.bindFileInput(null);
    drop.choose();
    expect(click).toHaveBeenCalledTimes(1);
  });
});
