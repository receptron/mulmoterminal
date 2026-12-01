import { requestFileGrant } from "../../src/composables/grantedTab.js";

/** A URL the card's <video> can load the file from: the one-file grant, as retouchPhoto loads a photo. */
export async function grantedVideoUrl(absPath: string): Promise<string> {
  const grant = await requestFileGrant(absPath);
  if (!grant.ok) throw new Error(`file grant ${grant.reason} for ${absPath}`);
  return grant.url;
}
