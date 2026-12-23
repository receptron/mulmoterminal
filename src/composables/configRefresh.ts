import { inject, provide, type InjectionKey } from "vue";

const REFRESH_CONFIG: InjectionKey<() => Promise<void>> = Symbol("refresh-config");

/** For the view that loads the config, the only one that may (see createConfigLoader in useAppConfig). */
export const provideConfigRefresh = (load: () => Promise<void>): void => provide(REFRESH_CONFIG, load);

/** Reads the running config into this page again. */
export const useConfigRefresh = (): (() => Promise<void>) => inject(REFRESH_CONFIG, async () => {});
