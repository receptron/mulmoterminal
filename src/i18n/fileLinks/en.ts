// A path clicked in the terminal: its menu, and what a tab says when a file outside the cell
// cannot be shown (#3024). Out of the locale file, which is at its line cap.
export const fileLinksEn = {
  pathMenu: {
    insertFilePath: "Insert a file path",
    reveal: "Reveal in the file manager",
    browseFiles: "Browse files in the app",
    dirSettings: "This directory's settings",
    newTerminal: "New terminal here",
    openCount: "{label}: {count} open",
    openNpm: "Open {name} on npm",
  },
  linkMenu: {
    title: "Open this path",
    openInPane: "Open in the pane",
    openInTab: "Open in a new tab",
    openInFiles: "Open in the Files view",
    reveal: "Show in folder",
    copyPath: "Copy the path",
    copied: "Path copied",
    copyFailed: "The path could not be copied: {path}",
  },
  outsideFile: {
    missing: "{path} is not there anymore.",
    refused: "{path} could not be opened in a tab.",
    symlinkNotShown: "{path} is behind a symbolic link that leads outside this folder, so it cannot be shown here.",
    notShown: "{path} could not be shown here.",
    ambiguous: "{path} was not opened: this folder also holds a folder named {name}, so it is not clear which file is meant.",
    unchecked: "{path} was not opened: this folder could not be listed to check that no folder here has the same name. Try again.",
  },
  replyFiles: {
    none: "none",
    label: "From the last reply",
    refresh: "Read the last reply again",
    open: "Open {path} in the pane",
  },
  outputsMenu: {
    label: "Outputs",
    tip: "Open one of the newest results",
    none: "No files yet",
    unseen: "New files since you last looked",
    open: "Open {path}",
  },
};
