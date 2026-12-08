import { askJob, postJson, withVideoPath } from "./jobClient.js";
import type { OutputJobStatus } from "./outputJobStatus.js";

// The card's half of an output job: start it, ask how it goes, stop it.

export interface OutputJobClient<Done extends object, Asked extends object = never> {
  /** `asked` goes in the body beside the video: what the start asks of the run, for a job that takes more. */
  start: (videoPath: string, asked?: Asked) => Promise<OutputJobStatus<Done>>;
  status: (videoPath: string) => Promise<OutputJobStatus<Done>>;
  cancel: (videoPath: string) => Promise<OutputJobStatus<Done>>;
}

export function outputJobClient<Done extends object, Asked extends object = never>(
  routes: { route: string; cancelRoute: string },
  isStatus: (value: unknown) => value is OutputJobStatus<Done>,
): OutputJobClient<Done, Asked> {
  const ask = (url: string, init?: RequestInit): Promise<OutputJobStatus<Done>> => askJob(url, init, isStatus);
  return {
    start: (videoPath, asked) => ask(routes.route, postJson({ ...asked, videoPath })),
    status: (videoPath) => ask(withVideoPath(routes.route, videoPath)),
    cancel: (videoPath) => ask(routes.cancelRoute, postJson({ videoPath })),
  };
}
