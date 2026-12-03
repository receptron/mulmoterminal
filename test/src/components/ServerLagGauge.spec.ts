import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { i18n } from "../../../src/i18n";

const lag = ref<number | null>(null);
vi.mock("../../../src/composables/useMachineLoad", () => ({ useMachineLoad: () => ({ lag, start: () => undefined, stop: () => undefined }) }));

const ServerLagGauge = (await import("../../../src/components/ServerLagGauge.vue")).default;

describe("ServerLagGauge", () => {
  const show = () => mount(ServerLagGauge, { global: { plugins: [i18n] } });

  it("shows nothing while the server keeps up", async () => {
    lag.value = 120;
    expect(show().find('[data-testid="server-lag"]').exists()).toBe(false);
  });

  it("shows the lag in seconds once a person would feel it, red once it is bad", async () => {
    lag.value = 2600;
    const chip = show().get('[data-testid="server-lag"]');
    expect(chip.text()).toBe("lag 2.6s");
    expect(chip.classes()).toContain("text-err-text");
    expect(chip.attributes("data-tip")).toContain("2.6");
  });
});
