// Settings → Installed plugins: the calls to server/routes/runtime-plugin-install-routes.ts. Every
// call answers a value or an error sentence, never throws.
import { isRecord } from "../../../common/isRecord";
import {
  INSTALLED_PLUGIN_ROUTES,
  isInstalledPluginRow,
  isInstallPlanView,
  type InstalledPluginList,
  type InstallPlanView,
} from "../../../common/installedPlugins";
import { SLOW_COMMAND_TIMEOUT_MS } from "../../utils/fetchWithTimeout";
import { callSettingsApi, malformed } from "./settingsApiCall";

export type Answer<T> = { ok: true; value: T } | { ok: false; error: string; plan?: InstallPlanView };

const postJson = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/**
 * How long the page waits for a Check or an Install. The server keeps going after the page gives up
 * (it does not watch the request close), so a shorter wait would report a failure for an install
 * that then completes. It must outlast core's metadata download and package download back to back,
 * plus the unpack; core does not export those deadlines, so re-read them (METADATA_LIMITS and
 * PACKAGE_LIMITS in @mulmoclaude/core/dist/runtime-plugins) when core is upgraded.
 */
export const INSTALL_REQUEST_TIMEOUT_MS = 240_000;

async function call(url: string, init?: RequestInit, timeoutMs = SLOW_COMMAND_TIMEOUT_MS): Promise<Answer<unknown>> {
  const answer = await callSettingsApi(url, init, timeoutMs);
  if (answer.ok) return answer;
  const { error, body } = answer;
  return isRecord(body) && isInstallPlanView(body.plan) ? { ok: false, error, plan: body.plan } : { ok: false, error };
}

export async function listInstalledPlugins(): Promise<Answer<InstalledPluginList>> {
  const answer = await call(INSTALLED_PLUGIN_ROUTES.ledger);
  if (!answer.ok) return answer;
  const body = answer.value;
  if (!isRecord(body) || typeof body.ledgerPath !== "string" || !Array.isArray(body.plugins)) return malformed(INSTALLED_PLUGIN_ROUTES.ledger);
  return { ok: true, value: { ledgerPath: body.ledgerPath, plugins: body.plugins.filter(isInstalledPluginRow) } };
}

export async function checkPlugin(source: string): Promise<Answer<InstallPlanView>> {
  const answer = await call(INSTALLED_PLUGIN_ROUTES.plan, postJson({ source }), INSTALL_REQUEST_TIMEOUT_MS);
  if (!answer.ok) return answer;
  return isRecord(answer.value) && isInstallPlanView(answer.value.plan) ? { ok: true, value: answer.value.plan } : malformed(INSTALLED_PLUGIN_ROUTES.plan);
}

/** Installs `source` only if the server still computes exactly `plan` for it. */
export async function installPlugin(source: string, plan: InstallPlanView): Promise<Answer<true>> {
  const answer = await call(INSTALLED_PLUGIN_ROUTES.install, postJson({ source, plan }), INSTALL_REQUEST_TIMEOUT_MS);
  return answer.ok ? { ok: true, value: true } : answer;
}

export async function removePlugin(name: string): Promise<Answer<true>> {
  const answer = await call(INSTALLED_PLUGIN_ROUTES.uninstall, postJson({ name }));
  return answer.ok ? { ok: true, value: true } : answer;
}
