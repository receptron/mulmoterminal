// THE PREVIEW PANE, mounted and SHAKEN HANDS WITH, as the injected bootstrap would: for specs that
// drive the pane's parent through its private channel rather than through its buttons.
//
// Imported at module scope by its callers, not inside a test: the component's module graph is billed
// to whichever test first reaches it.
import { vi } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import SharedAppPreview from "../../src/components/SharedAppPreview.vue";

export const mountPreview = async () => {
  const wrapper = mount(SharedAppPreview, { props: { cwd: "/repo" } });
  await flushPromises();
  return wrapper;
};

/** Do the handshake and return the far end of the private channel. */
export const connect = async (wrapper: VueWrapper) => {
  const frame = wrapper.find("iframe").element as HTMLIFrameElement;
  const nonce = /const nonce = "([^"]+)"/.exec(frame.getAttribute("srcdoc") ?? "")?.[1] ?? "";

  let far: MessagePort | null = null;
  const contentWindow = {
    postMessage: (_message: unknown, _origin: string, ports?: MessagePort[]) => {
      far = ports?.[0] ?? null;
    },
  };
  vi.spyOn(frame, "contentWindow", "get").mockReturnValue(contentWindow as unknown as Window);

  const ready = new MessageEvent("message", { data: { type: "mc-public-view:ready", nonce } });
  Object.defineProperty(ready, "source", { value: contentWindow });
  window.dispatchEvent(ready);
  await flushPromises();

  const port = far as MessagePort | null;
  if (port === null) throw new Error("the parent never handed over a channel");
  const answers: Record<string, unknown>[] = [];
  port.onmessage = (event: MessageEvent) => answers.push(event.data as Record<string, unknown>);
  port.start();
  // The name only the injected document knows, echoed on the port it was handed.
  port.postMessage({ nonce });
  await flushPromises();
  return { port, answers };
};

export const answered = (answers: Record<string, unknown>[], requestId: string) => () => answers.some((answer) => answer.requestId === requestId);
