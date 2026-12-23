# A page that outlives a config reload (#4280)

"Reload config file" has the server read `config.json`, then reloads the page. The page can still be
there afterwards: the browser asks before leaving a running terminal, and the answer can be lost after
the server adopted the file. It then went on with the old lists.

- **A launcher is asked for by its label.** The page sent a position, so with a list that had changed
  the server ran another command. Labels are unique in the config, so the label is looked up and an
  unknown one refused. Half of a surrogate pair, left by the length cap, is replaced when the config is
  read, because a URL would replace it on the way. This also covers a cell saved in the layout and run again after the list was
  reordered, which a page reload does not help. The position is still sent, and used only for a page
  that sends no label.
- **The page reads the config again after asking for the reload**, unless the server refused
  the file. After a refusal nothing changed, and the check for missing directories that follows a read
  would have the server take the directory list of the refused file. The view
  that loads the config provides its own loader (`configRefresh.ts`), since only one may load. It runs
  after the page reload is asked for, so an ordinary reload does not wait for it.

Not chosen: skipping the browser's question. A one-off command in a cell ends when the page goes, and
the question is the only warning.

Not done:

- A list edited in the moment between the server reading the file and this page reading it is still
  saved from the old list, as from a second tab.
- Settings that are not part of `/api/config` are read again only by a page reload.
