# feat: one burner per project above the roster (#4387, item 5)

## Decisions

- **The rows are the only source.** `stoveOf` groups the rows the roster already shows, with the burner each of them wears, so
  the stove cannot say something its rows do not.
- **A project is a repository**, by the rule the Overview uses (`repoOfDir`): the remote names it, so clones and worktrees are one.
  With no remote on a git host, worktrees still count towards their clone, through the git directory they share. The Overview keeps
  treating those as separate; changing it is not part of this.
- **The browser asks once per directory** (`GET /api/dir-project`), and again when the answer is ten minutes old, as the server does. Until the answer comes the row is in no project, so worktrees do
  not appear as projects of their own and then merge. When the server cannot say, the directory stands for itself and is asked again.
- **A click goes to the session waiting for the user, else the hottest, else one that finished, else the first.** Among equals it
  takes the one after the enlarged session, so a second click does not do nothing.
- **It stays in view while the rows scroll.** The list's scroll padding is set to its height before a row is scrolled to, or a
  row under it would count as visible.
- **Its heading folds it to one line**, remembered per browser like the roster's own fold. The heading keeps the number of projects
  waiting for the user, so folding hides no one who is.
- **It is a band across the list, not a card**: a card looked like one more row, and rows showed through the gap above it.
- **A burner says how many sessions it stands for**, from two on: clones and worktrees share it, so the name alone hides how many
  terminals are behind it. The number counts rows, whatever state they are in.
- **On by default, from the second project on**, with `cockpitStove` to turn it off.

## Not covered

- The folded roster: its rail is one mark wide, and shows every session's burner already.
- A remote directory's repository: the route is this machine's, so each remote directory is its own project.
