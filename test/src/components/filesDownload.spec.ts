import { describe, it, expect, vi, afterEach } from "vitest";
import { downloadFile, fileDownloadUrl, saveThroughLink } from "../../../src/components/filesDownload";

const answerWith = (answer: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn<typeof fetch>(answer));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("fileDownloadUrl", () => {
  it("asks the raw route for a save", () => {
    expect(fileDownloadUrl("/proj", "dist/a&b.zip", null)).toBe("/api/files/raw?cwd=%2Fproj&path=dist%2Fa%26b.zip&download=1");
  });

  it("goes through the byte proxy on a remote host", () => {
    expect(fileDownloadUrl("/srv/p", "a.zip", "lx")).toBe("/remote/lx/bytes/api/files/raw?cwd=%2Fsrv%2Fp&path=a.zip&download=1");
  });
});

describe("saveThroughLink", () => {
  it("clicks a download link, which names no file, and leaves nothing behind", () => {
    const clicked: { href: string | null; download: string | null }[] = [];
    const listen = (event: MouseEvent): void => {
      event.preventDefault();
      if (event.target instanceof HTMLAnchorElement) clicked.push({ href: event.target.getAttribute("href"), download: event.target.getAttribute("download") });
    };
    document.addEventListener("click", listen);
    saveThroughLink("/u");
    document.removeEventListener("click", listen);
    expect(clicked).toEqual([{ href: "/u", download: "" }]);
    expect(document.querySelector("a")).toBeNull();
  });
});

describe("downloadFile", () => {
  it("drops the checked body unread, and only then saves", async () => {
    let finishCancelling: () => void = () => {};
    const cancelled = vi.fn(() => new Promise<void>((resolve) => (finishCancelling = resolve)));
    answerWith(async () => new Response(new ReadableStream({ cancel: cancelled })));
    const save = vi.fn();
    const outcome = downloadFile("/u", save);
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledOnce());
    expect(save).not.toHaveBeenCalled();
    finishCancelling();
    expect(await outcome).toBeNull();
    expect(save).toHaveBeenCalledExactlyOnceWith("/u");
  });

  it("asks for the first byte only", async () => {
    answerWith(async () => new Response("b", { status: 206 }));
    const save = vi.fn();
    expect(await downloadFile("/u", save)).toBeNull();
    expect(new Headers(vi.mocked(fetch).mock.calls[0]?.[1]?.headers).get("range")).toBe("bytes=0-0");
    expect(save).toHaveBeenCalledExactlyOnceWith("/u");
  });

  it("saves an empty file, which has no first byte to answer with", async () => {
    answerWith(async () => new Response(JSON.stringify({ error: "range not satisfiable" }), { status: 416 }));
    const save = vi.fn();
    expect(await downloadFile("/u", save)).toBeNull();
    expect(save).toHaveBeenCalledExactlyOnceWith("/u");
  });

  it.each([
    ["the server's reason", JSON.stringify({ error: "path escapes the serving root" }), 403, "path escapes the serving root"],
    ["the status when the body is not JSON", "bad gateway", 502, "HTTP 502"],
  ])("saves nothing on a refusal and answers %s", async (_what, body, status, reason) => {
    answerWith(async () => new Response(body, { status }));
    const save = vi.fn();
    expect(await downloadFile("/u", save)).toBe(reason);
    expect(save).not.toHaveBeenCalled();
  });

  it("answers why a request failed", async () => {
    answerWith(async () => {
      throw new Error("network down");
    });
    const save = vi.fn();
    expect(await downloadFile("/u", save)).toBe("network down");
    expect(save).not.toHaveBeenCalled();
  });

  it("gives up on a server that never answers", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))),
    );
    const save = vi.fn();
    const outcome = downloadFile("/u", save);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await outcome).toEqual(expect.any(String));
    expect(save).not.toHaveBeenCalled();
  });
});
