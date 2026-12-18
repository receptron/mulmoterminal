import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createRememberedLists,
  dirListReadsInFlight,
  useResumableSessions,
  useDirScripts,
  useDirSkills,
  useDirWorktrees,
} from "../../../src/composables/useDirLists";
import { dirKeyOf } from "../../../src/composables/dirAddress";
import { forgetLastKnown } from "../../../src/composables/lastKnown";
import { usePaletteMenuEntries } from "../../../src/composables/usePaletteMenuEntries";
import { effectScope, nextTick } from "vue";

// The three launcher lists share one loader, so the hazards are tested once each: a superseded
// answer must not land, a refused read must not keep the previous directory's rows, and no
// directory must not fetch at all.

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const ok = (json: unknown) => ({ ok: true, json: async () => json });

beforeEach(() => {
  globalThis.fetch = vi.fn(async () => ok({})) as unknown as typeof fetch;
});

describe("useResumableSessions", () => {
  it("lists the sessions and the cwd they were resolved for", async () => {
    globalThis.fetch = vi.fn(async () => ok({ sessions: [{ id: "a", title: "one", mtime: 1 }], cwd: "/resolved" })) as unknown as typeof fetch;
    const { value, load } = useResumableSessions();
    await load("/typed", "claude");
    expect(value.value).toEqual({ sessions: [{ id: "a", title: "one", mtime: 1 }], cwd: "/resolved" });
  });

  it("falls back to the requested dir when the server doesn't name one", async () => {
    globalThis.fetch = vi.fn(async () => ok({ sessions: [] })) as unknown as typeof fetch;
    const { value, load } = useResumableSessions();
    await load("/asked", "claude");
    expect(value.value.cwd).toBe("/asked");
  });

  it("empties the list — and forgets the cwd — when there is no dir to ask about", async () => {
    globalThis.fetch = vi.fn(async () => ok({ sessions: [{ id: "a", title: "one", mtime: 1 }], cwd: "/x" })) as unknown as typeof fetch;
    const { value, load } = useResumableSessions();
    await load("/x", "claude");
    await load(null, "claude");
    expect(value.value).toEqual({ sessions: [], cwd: null });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  // The reason every one of these carries a request token: typing a path fires a read per
  // keystroke, and the answers can come back in any order.
  it("drops an answer a newer request has superseded", async () => {
    const slow = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async (url: string) =>
      String(url).includes("slow") ? slow.promise : ok({ sessions: [{ id: "fast", title: "fast", mtime: 2 }], cwd: "/fast" }),
    ) as unknown as typeof fetch;

    const { value, load } = useResumableSessions();
    const first = load("/slow", "claude");
    await load("/fast", "claude");
    slow.resolve(ok({ sessions: [{ id: "stale", title: "stale", mtime: 1 }], cwd: "/slow" }));
    await first;

    expect(value.value).toEqual({ sessions: [{ id: "fast", title: "fast", mtime: 2 }], cwd: "/fast" });
  });

  // #1372: the rows have to go when the FIELD changes, not when the replacement lands. Until then
  // they are the previous directory's, and clicking one resumes exactly the session it names.
  it("empties the rows and reports loading the moment the dir is forgotten", async () => {
    globalThis.fetch = vi.fn(async () => ok({ sessions: [{ id: "a", title: "one", mtime: 1 }], cwd: "/x" })) as unknown as typeof fetch;
    const { value, loading, forget, load } = useResumableSessions();
    await load("/x", "claude");
    expect(loading.value).toBe(false);
    forget();
    expect(value.value).toEqual({ sessions: [], cwd: null });
    expect(loading.value).toBe(true);
  });

  it("drops an answer that was already in flight when the dir was forgotten", async () => {
    const slow = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => slow.promise) as unknown as typeof fetch;
    const { value, load, forget } = useResumableSessions();
    const pending = load("/slow", "claude");
    forget();
    slow.resolve(ok({ sessions: [{ id: "stale", title: "stale", mtime: 1 }], cwd: "/slow" }));
    await pending;
    expect(value.value).toEqual({ sessions: [], cwd: null });
  });

  it("empties the rows before it fetches, and stops loading when the answer lands", async () => {
    globalThis.fetch = vi.fn(async (url: string) => {
      const cwd = new URL(String(url), "http://localhost").searchParams.get("cwd");
      return ok({ sessions: [{ id: `s:${cwd}`, title: "one", mtime: 1 }], cwd });
    }) as unknown as typeof fetch;
    const { value, loading, load } = useResumableSessions();
    await load("/x", "claude");
    const next = load("/y", "claude");
    // Not awaited: /x's row is gone already, rather than standing there until /y answers.
    expect(value.value).toEqual({ sessions: [], cwd: null });
    expect(loading.value).toBe(true);
    await next;
    expect(value.value.cwd).toBe("/y");
    expect(loading.value).toBe(false);
  });

  it("is not left loading when there is no dir to ask about", async () => {
    const { loading, forget, load } = useResumableSessions();
    forget();
    await load(null, "claude");
    expect(loading.value).toBe(false);
  });

  // The flag follows the same rule as the value: the newest request owns it. A superseded one
  // clearing it would say "loaded" while the request that replaced it is still in flight.
  it("leaves the flag to the request that superseded this one", async () => {
    const slow = deferred<ReturnType<typeof ok>>();
    const stillPending = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async (url: string) => (String(url).includes("slow") ? slow.promise : stillPending.promise)) as unknown as typeof fetch;
    const { loading, load } = useResumableSessions();
    const first = load("/slow", "claude");
    const newer = load("/newer", "claude");
    slow.resolve(ok({ sessions: [], cwd: "/slow" }));
    await first;
    expect(loading.value).toBe(true);
    stillPending.resolve(ok({ sessions: [], cwd: "/newer" }));
    await newer;
    expect(loading.value).toBe(false);
  });

  // #1417: the list is per AGENT as well as per directory. Every agent keeps its history in its
  // own store, so asking the wrong route offers conversations the picked agent cannot resume —
  // which is what this did for codex, agy and grok until the route became a function of the agent.
  it("asks each agent's own route", async () => {
    const urls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string) => {
      urls.push(String(url));
      return ok({ sessions: [], cwd: "/x" });
    }) as unknown as typeof fetch;
    const { load } = useResumableSessions();
    await load("/x", "claude");
    await load("/x", "codex");
    await load("/x", "antigravity");
    await load("/x", "grok");
    expect(urls).toEqual(["/api/sessions?cwd=%2Fx", "/api/codex/sessions?cwd=%2Fx", "/api/antigravity/sessions?cwd=%2Fx", "/api/grok/sessions?cwd=%2Fx"]);
  });

  // The agent is read when the URL is built, not when the answer lands: a switch mid-flight must
  // supersede the older request rather than relabel it.
  it("keeps a superseded agent's answer out of the newer agent's list", async () => {
    const slow = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async (url: string) =>
      String(url).includes("codex") ? slow.promise : ok({ sessions: [{ id: "cl", title: "claude row", mtime: 2 }], cwd: "/x" }),
    ) as unknown as typeof fetch;
    const { value, load } = useResumableSessions();
    const codex = load("/x", "codex");
    await load("/x", "claude");
    slow.resolve(ok({ sessions: [{ id: "cx", title: "codex row", mtime: 1 }], cwd: "/x" }));
    await codex;
    expect(value.value.sessions).toEqual([{ id: "cl", title: "claude row", mtime: 2 }]);
  });

  it("clears the rows when the read throws, rather than showing another dir's", async () => {
    globalThis.fetch = vi.fn(async () => ok({ sessions: [{ id: "a", title: "one", mtime: 1 }], cwd: "/x" })) as unknown as typeof fetch;
    const { value, load } = useResumableSessions();
    await load("/x", "claude");
    globalThis.fetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await load("/y", "claude");
    expect(value.value).toEqual({ sessions: [], cwd: null });
  });
});

describe("useDirScripts", () => {
  // #3506: a remote directory's scripts are its host's, and run in its plain path there.
  it("asks a remote directory's host, and gives the plain path to run in", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [{ index: 0, label: "build", command: "yarn build" }] })) as unknown as typeof fetch;
    const { value, load } = useDirScripts();
    await load(dirKeyOf("lx", "/srv/p"));
    expect(vi.mocked(globalThis.fetch).mock.calls.map(([url]) => String(url))).toEqual(["/remote/lx/api/scripts?cwd=%2Fsrv%2Fp"]);
    expect(value.value.cwd).toBe("/srv/p");
  });

  it("lists the scripts and the cwd they run in", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [{ index: 0, label: "build", command: "yarn build" }], cwd: "/resolved" })) as unknown as typeof fetch;
    const { value, load } = useDirScripts();
    await load("/typed");
    expect(value.value).toEqual({ scripts: [{ index: 0, label: "build", command: "yarn build" }], cwd: "/resolved" });
  });

  // A refused read means "nothing to offer here", not "keep what the last directory had" — and
  // the dir asked about is still the one the (empty) list belongs to.
  it("reads a refused response as an empty list for the dir asked about", async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })) as unknown as typeof fetch;
    const { value, load } = useDirScripts();
    await load("/asked");
    expect(value.value).toEqual({ scripts: [], cwd: "/asked" });
  });

  it("ignores a body whose list is not an array", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: "nope", cwd: "/x" })) as unknown as typeof fetch;
    const { value, load } = useDirScripts();
    await load("/x");
    expect(value.value.scripts).toEqual([]);
  });
});

describe("useDirWorktrees", () => {
  it("reports the repo and its worktrees", async () => {
    const worktrees = [{ path: "/wt/a", branch: "agent/a", task: "a", dirty: true }];
    globalThis.fetch = vi.fn(async () => ok({ isGit: true, worktrees })) as unknown as typeof fetch;
    const { value, load } = useDirWorktrees();
    await load("/repo");
    expect(value.value).toEqual({ isGit: true, worktrees });
  });

  it("says not-a-repo when the read is refused", async () => {
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })) as unknown as typeof fetch;
    const { value, load } = useDirWorktrees();
    await load("/plain");
    expect(value.value).toEqual({ isGit: false, worktrees: [] });
  });
});

// #4135: a cell coming back to a directory shows its Run and Skill buttons at once, from what that
// directory answered last, and the fresh read replaces it.
describe("remembered lists (scripts, skills)", () => {
  const SCRIPT = { index: 0, label: "build", command: "yarn build" };

  it("starts a directory read before from its last answer, still loading until the fresh one lands", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [SCRIPT], cwd: "/x" })) as unknown as typeof fetch;
    await useDirScripts().load("/x");

    const fresh = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => fresh.promise) as unknown as typeof fetch;
    const { value, loading, load } = useDirScripts();
    const pending = load("/x");
    expect(value.value).toEqual({ scripts: [SCRIPT], cwd: "/x" });
    expect(loading.value).toBe(true);

    fresh.resolve(ok({ scripts: [], cwd: "/x" }));
    await pending;
    expect(value.value).toEqual({ scripts: [], cwd: "/x" });
    expect(loading.value).toBe(false);
  });

  it("never seeds a directory from another directory's answer", async () => {
    globalThis.fetch = vi.fn(async () => ok({ skills: [{ slug: "commit", description: "d" }] })) as unknown as typeof fetch;
    await useDirSkills().load("/x");

    const fresh = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => fresh.promise) as unknown as typeof fetch;
    const { value, load } = useDirSkills();
    const pending = load("/y");
    expect(value.value).toEqual({ skills: [] });
    fresh.resolve(ok({ skills: [] }));
    await pending;
  });

  it("clears a remembered list when the fresh read throws", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [SCRIPT], cwd: "/x" })) as unknown as typeof fetch;
    const { value, load } = useDirScripts();
    await load("/x");
    globalThis.fetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await load("/x");
    expect(value.value).toEqual({ scripts: [], cwd: null });
  });

  it("still empties at once on forget, remembered or not", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [SCRIPT], cwd: "/x" })) as unknown as typeof fetch;
    const { value, forget, load } = useDirScripts();
    await load("/x");
    forget();
    expect(value.value).toEqual({ scripts: [], cwd: null });
  });

  // Each reader asks for itself: a read begun before an edit to script.json must not answer a reader
  // that started after it, or that reader would enable an index the edit gave to another script.
  it("sends each reader's own request, and each gets the rows", async () => {
    globalThis.fetch = vi.fn(async () => ok({ skills: [{ slug: "commit", description: "d" }] })) as unknown as typeof fetch;
    const menu = useDirSkills();
    const palette = useDirSkills();
    await Promise.all([menu.load("/x"), palette.load("/x")]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(menu.value.value).toEqual({ skills: [{ slug: "commit", description: "d" }] });
    expect(palette.value.value).toEqual({ skills: [{ slug: "commit", description: "d" }] });
  });

  it("lets one reader move to another directory while the other still gets its answer", async () => {
    const pendingX = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async (url: string) => (String(url).includes("%2Fx") ? pendingX.promise : ok({ skills: [] }))) as unknown as typeof fetch;
    const stays = useDirSkills();
    const moves = useDirSkills();
    const first = Promise.all([stays.load("/x"), moves.load("/x")]);
    await moves.load("/y");
    pendingX.resolve(ok({ skills: [{ slug: "commit", description: "d" }] }));
    await first;
    expect(stays.value.value).toEqual({ skills: [{ slug: "commit", description: "d" }] });
    expect(moves.value.value).toEqual({ skills: [] });
  });

  // A read that fails confirms nothing, so the next load must not offer the rows it could not confirm.
  it("does not offer remembered rows again after a read that failed", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [SCRIPT], cwd: "/x" })) as unknown as typeof fetch;
    await useDirScripts().load("/x");
    globalThis.fetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    await useDirScripts().load("/x");

    const retry = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => retry.promise) as unknown as typeof fetch;
    const { value, load } = useDirScripts();
    const pending = load("/x");
    expect(value.value).toEqual({ scripts: [], cwd: null });
    retry.resolve(ok({ scripts: [], cwd: "/x" }));
    await pending;
  });

  // forgetLastKnown is the reset between specs: a read begun before it must not seed the emptied store.
  it("lets a read begun before a reset seed nothing", async () => {
    const before = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => before.promise) as unknown as typeof fetch;
    const old = useDirSkills().load("/x");
    forgetLastKnown();
    before.resolve(ok({ skills: [{ slug: "stale", description: "d" }] }));
    await old;

    const after = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => after.promise) as unknown as typeof fetch;
    const reader = useDirSkills();
    const current = reader.load("/x");
    expect(reader.value.value).toEqual({ skills: [] });
    after.resolve(ok({ skills: [] }));
    await current;
  });

  // Two views read one directory with their own tokens, so their answers can land in either order.
  // The remembered entry must be the answer of the read that STARTED last.
  it("keeps the later-started read's answer when an older one lands after it", async () => {
    const older = deferred<ReturnType<typeof ok>>();
    const newer = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi
      .fn()
      .mockImplementationOnce(async () => older.promise)
      .mockImplementationOnce(async () => newer.promise) as unknown as typeof fetch;
    const menu = useDirScripts();
    const palette = useDirScripts();
    const first = menu.load("/x");
    const second = palette.load("/x");
    newer.resolve(ok({ scripts: [], cwd: "/x" }));
    await second;
    older.resolve(ok({ scripts: [{ index: 0, label: "removed", command: "old" }], cwd: "/x" }));
    await first;

    const settles = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => settles.promise) as unknown as typeof fetch;
    const next = useDirScripts();
    const third = next.load("/x");
    expect(next.value.value).toEqual({ scripts: [], cwd: "/x" });
    settles.resolve(ok({ scripts: [], cwd: "/x" }));
    await third;
  });

  it("does not let an older read's failure erase a later-started read's answer", async () => {
    const older = deferred<ReturnType<typeof ok>>();
    const newer = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi
      .fn()
      .mockImplementationOnce(async () => older.promise)
      .mockImplementationOnce(async () => newer.promise) as unknown as typeof fetch;
    const first = useDirSkills().load("/x");
    const second = useDirSkills().load("/x");
    newer.resolve(ok({ skills: [{ slug: "commit", description: "d" }] }));
    await second;
    older.resolve(Promise.reject(new Error("offline")) as unknown as ReturnType<typeof ok>);
    await first;

    const settles = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => settles.promise) as unknown as typeof fetch;
    const next = useDirSkills();
    const third = next.load("/x");
    expect(next.value.value).toEqual({ skills: [{ slug: "commit", description: "d" }] });
    settles.resolve(ok({ skills: [] }));
    await third;
  });

  // A superseded answer is dropped before its body is read, as it was before the lists were remembered.
  it("does not read the body of an answer a newer load superseded", async () => {
    const pending = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => pending.promise) as unknown as typeof fetch;
    const { load } = useDirScripts();
    const first = load("/x");
    await load(null);
    const json = vi.fn(async () => ({ scripts: [SCRIPT], cwd: "/x" }));
    pending.resolve({ ok: true, json });
    await first;
    expect(json).not.toHaveBeenCalled();
  });

  // The second token check: a directory change that lands while the old answer's BODY is still being
  // read must keep that body out of the view and out of the old directory's remembered entry.
  it("drops an answer superseded while its body was being read", async () => {
    const bodyStarted = deferred<boolean>();
    const oldBody = deferred<unknown>();
    globalThis.fetch = vi.fn(async (url: string) =>
      String(url).includes("%2Fa")
        ? {
            ok: true,
            json: () => {
              bodyStarted.resolve(true);
              return oldBody.promise;
            },
          }
        : ok({ scripts: [], cwd: "/b" }),
    ) as unknown as typeof fetch;
    const view = useDirScripts();
    const first = view.load("/a");
    await bodyStarted.promise;
    await view.load("/b");
    oldBody.resolve({ scripts: [SCRIPT], cwd: "/a" });
    await first;
    expect(view.value.value).toEqual({ scripts: [], cwd: "/b" });

    globalThis.fetch = vi.fn(async () => ok({ scripts: [] })) as unknown as typeof fetch;
    const next = useDirScripts();
    const probe = next.load("/a");
    expect(next.value.value).toEqual({ scripts: [], cwd: null });
    await probe;
  });

  it("keeps a newer answer when an older read of the same view fails after it", async () => {
    const oldRead = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async (url: string) =>
      String(url).includes("%2Fa") ? oldRead.promise : ok({ scripts: [SCRIPT], cwd: "/b" }),
    ) as unknown as typeof fetch;
    const view = useDirScripts();
    const first = view.load("/a");
    await view.load("/b");
    oldRead.reject(new Error("offline"));
    await first;
    expect(view.value.value).toEqual({ scripts: [SCRIPT], cwd: "/b" });
    expect(view.loading.value).toBe(false);
  });

  // The store is keyed by the whole directory key, so one host's list never seeds another host's
  // directory of the same path, nor the local one.
  it("keeps a remote host's list to that host's key", async () => {
    globalThis.fetch = vi.fn(async () => ok({ scripts: [SCRIPT] })) as unknown as typeof fetch;
    await useDirScripts().load(dirKeyOf("lx", "/srv/p"));

    const pending = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => pending.promise) as unknown as typeof fetch;
    const otherHost = useDirScripts();
    const local = useDirScripts();
    const sameHost = useDirScripts();
    const reads = [otherHost.load(dirKeyOf("ly", "/srv/p")), local.load("/srv/p"), sameHost.load(dirKeyOf("lx", "/srv/p"))];
    expect(otherHost.value.value).toEqual({ scripts: [], cwd: null });
    expect(local.value.value).toEqual({ scripts: [], cwd: null });
    expect(sameHost.value.value).toEqual({ scripts: [SCRIPT], cwd: "/srv/p" });
    pending.resolve(ok({ scripts: [] }));
    await Promise.all(reads);
  });

  // The resumable list's rows decide a resume, so it is not seeded.
  it("leaves the resumable-session list unremembered", async () => {
    globalThis.fetch = vi.fn(async () => ok({ sessions: [{ id: "a", title: "one", mtime: 1 }], cwd: "/x" })) as unknown as typeof fetch;
    await useResumableSessions().load("/x", "claude");

    const fresh = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async () => fresh.promise) as unknown as typeof fetch;
    const first = useResumableSessions();
    const second = useResumableSessions();
    const both = Promise.all([first.load("/x", "claude"), second.load("/x", "claude")]);
    expect(first.value.value).toEqual({ sessions: [], cwd: null });
    fresh.resolve(ok({ sessions: [], cwd: "/x" }));
    await both;
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  // The palette offers a remembered row only once the fresh list has answered, for the reason the
  // menus disable their triggers.
  it("keeps the palette's rows empty until the fresh lists answer", async () => {
    globalThis.fetch = vi.fn(async (url: string) =>
      ok(String(url).includes("scripts") ? { scripts: [SCRIPT], cwd: "/x" } : { skills: [{ slug: "commit", description: "d" }] }),
    ) as unknown as typeof fetch;
    await Promise.all([useDirScripts().load("/x"), useDirSkills().load("/x")]);

    const fresh = deferred<ReturnType<typeof ok>>();
    const runScript = vi.fn();
    globalThis.fetch = vi.fn(async () => fresh.promise) as unknown as typeof fetch;
    const scope = effectScope();
    const entries = scope.run(() => usePaletteMenuEntries(() => ({ cwd: "/x", runScript, runSkill: vi.fn() })));
    if (!entries) throw new Error("no palette entries");
    await nextTick();
    expect(entries.scripts.value).toEqual([]);
    expect(entries.skills.value).toEqual([]);
    entries.runScript(SCRIPT);
    expect(runScript).not.toHaveBeenCalled();

    fresh.resolve(ok({ scripts: [SCRIPT], cwd: "/x", skills: [{ slug: "commit", description: "d" }] }));
    await vi.waitFor(() => expect(entries.scripts.value).toEqual([SCRIPT]));
    expect(entries.skills.value).toEqual([{ slug: "commit", description: "d" }]);
    scope.stop();
  });
});

// The order state behind a remembered list is kept only while a directory has a read in flight: the
// launch form reads every path a user pauses on, so keeping it forever would grow with the typing.
describe("createRememberedLists", () => {
  it("is released by every load however it settles: answered, failed or superseded", async () => {
    // Other specs here leave a read hanging on purpose, so this counts only what it adds.
    const before = dirListReadsInFlight();
    const superseded = deferred<ReturnType<typeof ok>>();
    globalThis.fetch = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes("%2Frelease-fails")) throw new Error("offline");
      if (u.includes("%2Frelease-slow")) return superseded.promise;
      return ok({ scripts: [], skills: [] });
    }) as unknown as typeof fetch;
    const view = useDirScripts();
    const slow = view.load("/release-slow");
    await view.load("/release-answers");
    superseded.resolve(ok({ scripts: [] }));
    await slow;
    await Promise.all([useDirScripts().load("/release-fails"), useDirSkills().load("/release-answers"), useDirSkills().load("/release-fails")]);
    expect(dirListReadsInFlight()).toBe(before);
  });

  it("lets go of a directory's order state once its reads have settled", () => {
    const lists = createRememberedLists<string>();
    Array.from({ length: 300 }, (_, index) => `/typed/${index}`).forEach((dir) => {
      const read = lists.beginRead(dir);
      read.write(dir);
      read.done();
    });
    expect(lists.dirsReading()).toBe(0);
  });

  it("still drops an older read's write while a later one is in flight, and after it has settled", () => {
    const lists = createRememberedLists<string>();
    const older = lists.beginRead("/x");
    const newer = lists.beginRead("/x");
    newer.write("newer");
    newer.done();
    expect(lists.dirsReading()).toBe(1);
    const later = lists.beginRead("/x");
    later.write("later");
    later.done();
    older.write("older");
    older.done();
    expect(lists.get("/x")).toBe("later");
    expect(lists.dirsReading()).toBe(0);
  });
});
