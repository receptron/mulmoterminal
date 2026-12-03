import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { parseFeatureListPage, type FeatureListPage } from "../../common/featureList";
import { guideLanguageFor } from "../../common/whatsNew";

// Settings' feature list (#3809): the guide's page of everything MulmoTerminal does, in the guide
// language the UI locale reads.
export async function fetchFeatureList(locale: string): Promise<FeatureListPage | null> {
  try {
    const res = await fetchWithTimeout(`/api/feature-list?lang=${guideLanguageFor(locale)}`);
    return res.ok ? parseFeatureListPage(await jsonBody(res)) : null;
  } catch {
    return null;
  }
}
