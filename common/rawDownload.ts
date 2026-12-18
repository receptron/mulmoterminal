// The query that asks `/api/files/raw` for a save rather than a view. Shared because the route, the
// gateway's allowlist (common/remoteRoutes.ts) and the Files pane must all spell it the same.

export const RAW_DOWNLOAD_PARAM = "download";
export const RAW_DOWNLOAD_ON = "1";
