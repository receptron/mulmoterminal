import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { useOpenFile, type OpenFile } from "../../src/composables/useOpenFile";

// The two endpoints an open file talks to, answered in memory, and a host to mount it in. The
// specs that use these still mock the editor and the pub-sub themselves: `vi.mock` is per file.

export type Reply = { ok: boolean; status?: number; body: unknown };
export interface Server {
  text?: (path: string) => Reply;
  write?: Reply;
  backup?: Reply;
  version?: string;
}

/** A reply as the real `fetch` would hand it back. Built rather than asserted into shape, so `ok`
 *  follows from the status the way a browser's does and nothing here needs a cast. */
export const replied = (reply: Reply): Response => new Response(JSON.stringify(reply.body), { status: reply.status ?? (reply.ok ? 200 : 500) });

/** Every request the open file can make, and a log of what was sent. */
export function serve(server: Server): { calls: string[]; bodies: string[] } {
  const calls: string[] = [];
  const bodies: string[] = [];
  const answer: typeof fetch = async (input, init) => {
    const url = new URL(String(input), "https://x");
    const path = url.searchParams.get("path") ?? "";
    const keepalive = init?.keepalive === true ? ":keepalive" : "";
    if (typeof init?.body === "string") bodies.push(init.body);
    if (url.pathname.endsWith("/version")) {
      calls.push(`version:${path}`);
      return replied({ ok: true, body: { version: server.version ?? "v1" } });
    }
    if (url.pathname.endsWith("/write")) {
      calls.push(`write:${path}${keepalive}`);
      return replied(server.write ?? { ok: true, body: { version: "v2" } });
    }
    if (url.pathname.endsWith("/backup")) {
      calls.push(`backup:${path}${keepalive}`);
      return replied(server.backup ?? { ok: true, body: { stored: true } });
    }
    calls.push(`text:${path}`);
    return replied(server.text?.(path) ?? { ok: true, body: { text: "on disk", version: "v1" } });
  };
  globalThis.fetch = answer;
  return { calls, bodies };
}

/** A component context, because the composable owns a `pagehide` listener and the disk watch — the
 *  two things about an open file that outlive any one read. Unmounting the host ends both. */
export function mountOpenFile(): { file: OpenFile; unmount: () => void } {
  let file!: OpenFile;
  const host = mount(
    defineComponent({
      setup() {
        file = useOpenFile(() => "/proj");
        return () => h("div");
      },
    }),
  );
  file.attach(document.createElement("div"));
  return { file, unmount: () => host.unmount() };
}

/** Open a file and let every request settle. */
export async function opened(file: OpenFile, pathRel = "notes.md"): Promise<void> {
  await file.load(pathRel);
  await flushPromises();
}

/** Hold the first request of `kind` ("text", "write", "backup" or "version") for `path` until released. */
export function holdNext(kind: string, path: string): () => void {
  const inner = globalThis.fetch;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let used = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input), "https://x");
    const last = url.pathname.split("/").pop() ?? "";
    const requestKind = ["write", "backup", "version"].includes(last) ? last : "text";
    if (!used && requestKind === kind && url.searchParams.get("path") === path) {
      used = true;
      await gate;
    }
    return inner(input, init);
  };
  return release;
}
