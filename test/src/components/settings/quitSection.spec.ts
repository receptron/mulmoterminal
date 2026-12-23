import { describe, it, expect, vi, beforeEach } from "vitest";
import { nextTick, ref } from "vue";
import { mount, flushPromises } from "@vue/test-utils";

import QuitSection from "../../../../src/components/settings/QuitSection.vue";
import { createWholeListSaver } from "../../../../src/composables/wholeListSaver";

// Mocked rather than read back: the real one is a module-level, ONE-WAY flag (nothing can clear it,
// because there is no server left to say otherwise), so a test that set it would decide the answer
// for every test after it in this file.
const { markServerStopped } = vi.hoisted(() => ({ markServerStopped: vi.fn() }));
vi.mock("../../../../src/composables/useServerStopped", () => ({ markServerStopped }));

// The one control in this app that takes everything else away (#1820), so what is pinned here is
// that it CANNOT be reached in a single click, and that the page is only declared stopped when the
// server actually said so.
const respond = (ok: boolean) => {
  globalThis.fetch = vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => ({ stopping: ok }) })) as unknown as typeof fetch;
};

const calls = (): { url: string; method: string | undefined }[] =>
  (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => ({
    url: String(c[0]),
    method: (c[1] as RequestInit | undefined)?.method,
  }));

beforeEach(() => {
  vi.restoreAllMocks();
  markServerStopped.mockClear();
  respond(true);
});

describe("the quit section", () => {
  it("does not stop anything on the first click — it asks first", async () => {
    const w = mount(QuitSection);
    await w.get('[data-testid="quit-server"]').trigger("click");
    await flushPromises();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(w.find('[data-testid="quit-confirm"]').exists()).toBe(true);
  });

  it("says what happens to the running sessions, which a browser confirm has no room for", async () => {
    const w = mount(QuitSection);
    await w.get('[data-testid="quit-server"]').trigger("click");
    // Not the exact words — that they are SHOWN. The wording is i18n's to own; its absence is a
    // user pressing a destructive button without being told the one thing they would ask.
    expect(w.get('[data-testid="quit-confirm"]').text().length).toBeGreaterThan(0);
    expect(w.findAll('[data-testid="quit-confirm"] p')).toHaveLength(2);
  });

  it("backs out without asking the server anything", async () => {
    const w = mount(QuitSection);
    await w.get('[data-testid="quit-server"]').trigger("click");
    await w.get('[data-testid="quit-cancel"]').trigger("click");
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(w.find('[data-testid="quit-server"]').exists()).toBe(true);
  });

  it("posts to the path MulmoClaude uses, so both hosts stop the same way", async () => {
    const w = mount(QuitSection);
    await w.get('[data-testid="quit-server"]').trigger("click");
    await w.get('[data-testid="quit-confirm-yes"]').trigger("click");
    await flushPromises();
    expect(calls()).toEqual([{ url: "/api/shutdown", method: "POST" }]);
    // Only now, on the server's own acknowledgement — the page is not declared dead on a click.
    expect(markServerStopped).toHaveBeenCalledTimes(1);
  });

  it("leaves the page usable when the server refused, rather than claiming it stopped", async () => {
    respond(false);
    const w = mount(QuitSection);
    await w.get('[data-testid="quit-server"]').trigger("click");
    await w.get('[data-testid="quit-confirm-yes"]').trigger("click");
    await flushPromises();
    expect(markServerStopped).not.toHaveBeenCalled();
    expect(w.find('[data-testid="quit-failed"]').exists()).toBe(true);
    // Back to the un-armed state: the next attempt has to pass the confirmation again.
    expect(w.find('[data-testid="quit-server"]').exists()).toBe(true);
  });

  it("cannot fire twice from a double click", async () => {
    const w = mount(QuitSection);
    await w.get('[data-testid="quit-server"]').trigger("click");
    const confirm = w.get('[data-testid="quit-confirm-yes"]');
    await confirm.trigger("click");
    await confirm.trigger("click");
    await flushPromises();
    expect(calls()).toHaveLength(1);
  });
});

// Focus, because both buttons are REPLACED by the other's panel when clicked. Without moving it,
// focus lands on <body> and a keyboard user is dropped out of the modal — the defect #1568 fixed
// for the skill-launch confirmation in this same modal.
describe("the quit section and the keyboard", () => {
  it("moves focus into the confirmation it just opened", async () => {
    const w = mount(QuitSection, { attachTo: document.body });
    try {
      await w.get('[data-testid="quit-server"]').trigger("click");
      await nextTick();
      expect(document.activeElement).toBe(w.get('[data-testid="quit-confirm-yes"]').element);
    } finally {
      w.unmount();
    }
  });

  it("hands focus back to the button that opened it when cancelled", async () => {
    const w = mount(QuitSection, { attachTo: document.body });
    try {
      await w.get('[data-testid="quit-server"]').trigger("click");
      await nextTick();
      await w.get('[data-testid="quit-cancel"]').trigger("click");
      await nextTick();
      expect(document.activeElement).toBe(w.get('[data-testid="quit-server"]').element);
    } finally {
      w.unmount();
    }
  });

  // The server stopping would leave an edit still waiting its turn unsaved.
  it("waits for the edits of a list to be saved, and stops at one that fails", async () => {
    const answers: ((ok: boolean) => void)[] = [];
    const sent: string[] = [];
    globalThis.fetch = vi.fn((url: unknown, init?: RequestInit) => {
      if (url === "/api/shutdown") {
        sent.push("shutdown");
        return Promise.resolve(new Response("{}"));
      }
      sent.push(`save ${String(init?.body)}`);
      const refused = () => new Response(JSON.stringify({ error: "x", code: "busy" }), { status: 503 });
      return new Promise<Response>((resolve) => answers.push((ok) => resolve(ok ? new Response(String(init?.body)) : refused())));
    });
    const { save } = createWholeListSaver<string[]>("prRepos", ref<string[]>([]), () => []);
    void save(["a"]);
    void save(["b"]);
    const w = mount(QuitSection);
    const stop = async () => {
      await w.get('[data-testid="quit-confirm-yes"]').trigger("click");
      await flushPromises();
    };
    await w.get('[data-testid="quit-server"]').trigger("click");
    await stop();
    answers[0](true);
    await flushPromises();
    expect(sent).toEqual(['save {"prRepos":["a"]}', 'save {"prRepos":["b"]}']);
    answers[1](false);
    await flushPromises();
    expect(sent).toHaveLength(2);
    expect(markServerStopped).not.toHaveBeenCalled();
    await stop();
    expect(sent.at(-1)).toBe("shutdown");
    expect(markServerStopped).toHaveBeenCalledTimes(1);
  });
});
