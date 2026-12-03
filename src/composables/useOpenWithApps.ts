// The apps a cell can call that declare the files they open (#3838), for the file tree's "Open in
// <app>". Read per session, because `/api/apps` cuts the list to what a call for that cell accepts:
// an entry for an app the cell is restricted from would only ever fail.
import { ref, watch, type Ref } from "vue";
import { appEntriesFrom } from "../utils/appEntries";
import { isUnknownArray } from "../../common/isUnknownArray";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import type { FilesRowApp } from "../components/filesRowActions";

async function fetchOpenWithApps(sessionId: string): Promise<FilesRowApp[]> {
  const res = await fetchWithTimeout(`/api/apps?sessionId=${encodeURIComponent(sessionId)}`);
  if (!res.ok) return [];
  const body = await jsonBody(res);
  return appEntriesFrom(isUnknownArray(body.apps) ? body.apps : []).flatMap((app) => (app.opensFiles ? [{ name: app.name, opensFiles: app.opensFiles }] : []));
}

/** Empty until the list arrives, and when there is no cell or it cannot be read: the menu then just offers no app. */
export function useOpenWithApps(sessionId: () => string | null | undefined): Ref<FilesRowApp[]> {
  const apps = ref<FilesRowApp[]>([]);
  // A later session's answer wins over an earlier one still in flight.
  let generation = 0;
  watch(
    sessionId,
    async (session) => {
      const mine = ++generation;
      apps.value = [];
      if (!session) return;
      try {
        const loaded = await fetchOpenWithApps(session);
        if (mine === generation) apps.value = loaded;
      } catch (err) {
        console.warn(`[files] could not list the apps for ${session}:`, err);
      }
    },
    { immediate: true },
  );
  return apps;
}
