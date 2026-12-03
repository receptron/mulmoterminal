import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import FilesUnpreviewable from "../../../src/components/FilesUnpreviewable.vue";
import { i18n } from "../../../src/i18n";
import type { OpenWithAppAction } from "../../../src/components/filesRowActions";

type Props = { kind: "image" | "pdf" | null; canOpen?: boolean; apps?: OpenWithAppAction[] };
const view = ({ kind, ...rest }: Props) =>
  mount(FilesUnpreviewable, { props: { kind, src: "/raw/x", name: "x", message: "Binary file", ...rest }, global: { plugins: [i18n] } });

const RETOUCH: OpenWithAppAction = {
  id: "open-with-app",
  labelKey: "filesRowMenu.openWithApp",
  labelValues: { app: "retouchPhoto" },
  icon: "edit",
  appName: "retouchPhoto",
  args: { adjustments: {}, imagePath: "/p/a.jpg" },
};
const VIEWER: OpenWithAppAction = { ...RETOUCH, labelValues: { app: "photoViewer" }, appName: "photoViewer", args: { path: "/p/a.jpg" } };

describe("FilesUnpreviewable", () => {
  it("asks for the file to be opened in the OS", async () => {
    const w = view({ kind: null });
    await w.find('[data-testid="files-open-in-os"]').trigger("click");
    expect(w.emitted("open-in-os")).toHaveLength(1);
  });

  it("names a file it cannot draw, and draws one it can instead", () => {
    expect(view({ kind: null }).text()).toContain("Binary file");
    expect(view({ kind: "image" }).text()).not.toContain("Binary file");
  });

  it("gives a PDF the whole area and centres everything else", () => {
    expect(view({ kind: "pdf" }).classes()).toContain("flex-auto");
    expect(view({ kind: "image" }).classes()).toContain("m-auto");
  });

  // #3841: the right-click menu's "Open in <app>" entries, offered on the preview too.
  it("offers each app that opens the file, before Open in OS, named as the menu names it", () => {
    const w = view({ kind: "image", apps: [RETOUCH, VIEWER] });
    const labels = w.findAll("button").map((b) => b.text().replace(/^\S+\s+/, ""));
    expect(labels).toEqual(["Open in retouchPhoto", "Open in photoViewer", "Open in OS"]);
  });

  it("asks for the app picked, with that entry's arguments", async () => {
    const w = view({ kind: "image", apps: [RETOUCH, VIEWER] });
    await w.find('[data-testid="files-open-with-app-photoViewer"]').trigger("click");
    expect(w.emitted("open-with-app")).toEqual([["photoViewer", { path: "/p/a.jpg" }]]);
  });

  it("offers no app buttons when no app opens the file, and the apps alone when the OS cannot open it", () => {
    expect(view({ kind: "image" }).findAll('[data-testid^="files-open-with-app-"]')).toHaveLength(0);
    const remote = view({ kind: "image", canOpen: false, apps: [RETOUCH] });
    expect(remote.find('[data-testid="files-open-in-os"]').exists()).toBe(false);
    expect(remote.find('[data-testid="files-open-with-app-retouchPhoto"]').exists()).toBe(true);
    expect(view({ kind: "image", canOpen: false }).findAll("button")).toHaveLength(0);
  });
});
