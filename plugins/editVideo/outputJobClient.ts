import { askJob, postJson, withVideoPath } from "./jobClient.js";
import type { OutputJobStatus } from "./outputJobStatus.js";

// The card's half of an output job: start it, ask how it goes, stop it.

export interface OutputJobClient<Done extends object> {
  start: (videoPath: string) => Promise<OutputJobStatus<Done>>;
  status: (videoPath: string) => Promise<OutputJobStatus<Done>>;
  cancel: (videoPath: string) => Promise<OutputJobStatus<Done>>;
}

export function outputJobClient<Done extends object>(
  routes: { route: string; cancelRoute: string },
  isStatus: (value: unknown) => value is OutputJobStatus<Done>,
): OutputJobClient<Done> {
  const ask = (url: string, init?: RequestInit): Promise<OutputJobStatus<Done>> => askJob(url, init, isStatus);
  return {
    start: (videoPath) => ask(routes.route, postJson({ videoPath })),
    status: (videoPath) => ask(withVideoPath(routes.route, videoPath)),
    cancel: (videoPath) => ask(routes.cancelRoute, postJson({ videoPath })),
  };
}
