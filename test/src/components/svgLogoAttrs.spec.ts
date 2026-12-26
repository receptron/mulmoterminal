import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import GithubIcon from "../../../src/components/GithubIcon.vue";
import NpmIcon from "../../../src/components/NpmIcon.vue";

const Host = {
  components: { GithubIcon, NpmIcon },
  props: ["attrs"],
  template: '<p><GithubIcon name="mark-github" v-bind="attrs" /><NpmIcon v-bind="attrs" /></p>',
};

describe("the logo icons", () => {
  it("drop a class, an attribute and a listener the caller takes away", async () => {
    const onClick = vi.fn();
    const w = mount(Host, { props: { attrs: { class: "probe", title: "before", onClick } } });
    const icons = w.findAll("svg");
    expect(icons.map((icon) => [icon.classes("probe"), icon.attributes("title")])).toEqual([
      [true, "before"],
      [true, "before"],
    ]);
    await w.setProps({ attrs: {} });
    await Promise.all(icons.map((icon) => icon.trigger("click")));
    expect(icons.map((icon) => [icon.classes("probe"), icon.attributes("title")])).toEqual([
      [false, undefined],
      [false, undefined],
    ]);
    expect(onClick).not.toHaveBeenCalled();
  });
});
