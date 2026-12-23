# A page that outlives a config reload (#4280)

"Reload config file" has the server read `config.json`, then reloads the page. The page can still be
there afterwards: the browser asks before leaving a running terminal, and the answer can be lost after
the server adopted the file. It then went on with the old lists.

- **A launcher is asked for by its label.** The page sent a position, so with a list that had changed
  the server ran another command. Labels are unique in the config, so the label is looked up and an
  unknown one refused. It is sent as a JSON string: the length cap can
  leave half of a surrogate pair, which a URL would replace, making two labels one. This also covers a cell saved in the layout and run again after the list was
  reordered, which a page reload does not help. The position is still sent, and used only for a page
  that sends no label.
- **The palette's second panel finds its launcher by label too**: it keeps a row while the list may be
  replaced under it, and a row's key is the position. The key stays, as favorites are stored by it.
- **The page reads the config again after asking for the reload**, unless the server refused
  the file. After a refusal nothing changed, and the check for missing directories that follows a read
  would have the server take the directory list of the refused file. The view
  that loads the config provides its own loader (`configRefresh.ts`), since only one may load. It runs
  after the page reload is asked for, so an ordinary reload does not wait for it.
- **A read of the config during which the server took a change from this page is made again**
  (`configWrites.ts`), not adopted. The new read can run while Settings is in use, and most settings had
  nothing to keep an older answer from undoing one just saved.

Not chosen: skipping the browser's question. A one-off command in a cell ends when the page goes, and
the question is the only warning.

Not done:

- A list edited in the moment between the server reading the file and this page reading it is still
  saved from the old list, as from a second tab.
- Settings that are not part of `/api/config` are read again only by a page reload.
