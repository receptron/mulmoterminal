import type { ToolGroup } from "../../../common/toolGroups";

export const launchMcpGroupsEn = {
  mcpGroupsTitle: "GUI tools for this folder",
  mcpGroupsOrder: "Least reach at the top",
  mcpGroupsAll: "All of them, automatically ({groups}). The workspace needs no per-folder registration.",
  mcpGroupAlwaysOn: "always on",
  mcpGroupBrep: "Also allow 3D solids (presentBrep)",
  mcpGroupBrepHint: "Runs JavaScript the agent wrote inside the MulmoTerminal server, unsandboxed. Only for folders you trust.",
  mcpGroupBrepIncluded:
    "Turning this on also allows 3D solids (presentBrep), which run JavaScript the agent wrote inside the MulmoTerminal server, unsandboxed. Only for folders you trust.",
  mcpGroups: {
    render: { title: "Display", hint: "Shows charts, tables, documents and 3D models on the Canvas." },
    data: { title: "Workspace data", hint: "Reads and writes collections and accounting, and publishes shared apps. For folders that manage data." },
    media: { title: "Image, video and audio generation", hint: "Can call paid generation APIs, and saves the files. For folders where you make media." },
    external: { title: "External services", hint: "Reaches outside accounts and APIs: Google, X, public statistics. Only in folders that use them." },
    plugins: { title: "Installed plugins", hint: "Tools from plugins you installed; what they do is up to the plugin. Only in folders that use them." },
  } satisfies Record<ToolGroup, { title: string; hint: string }>,
};
