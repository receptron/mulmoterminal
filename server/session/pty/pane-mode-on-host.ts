// The copy-mode watch as this server runs it: told of what the host types, as the browser's input tells it itself.
import { setOnTypedByName } from "../write-to-session.js";
import { createPaneModePublisher, type PaneModePublishDeps } from "./pane-mode-publish.js";
import { createPaneModeWatch, type PaneModeWatchDeps } from "./pane-mode-watch.js";

export function startPaneModeWatch({ modeOf, ...publishing }: PaneModePublishDeps & Pick<PaneModeWatchDeps, "modeOf">) {
  const watch = createPaneModeWatch({ modeOf, publish: createPaneModePublisher(publishing) });
  setOnTypedByName(watch.requestCheck);
  return watch;
}
