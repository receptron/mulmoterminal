# A second server opening a session must not redirect its hooks (#4243)

Two servers on one home share the tmux server. The files a Claude session is started with (settings, MCP config, appended
prompt) were named by the session alone, and the first two carry the server's port. A server that opened a session another one had
started wrote them again with its own port, although it only attached.

- A spawn that expects to attach writes files of its own, named by the session and a random tag. The running agent's stay as they are.
- They are written at all because the answer can be outdated by the time tmux is asked: an agent that ended in between is replaced by
  one that reads this spawn's arguments, so these have to be whole and its own. Keeping the running agent's files for that case was
  tried first, and gave a new process the other server's port and an old credential.
- They are written before anything is recorded about the process (its token, its tool groups, the claim on the GUI tools): a spawn
  that cannot write has changed none of that. Whether the agent runs is asked again after the writing, and only that answer decides
  what is recorded: in between the agent may have ended, or another server may have started it.
- Two servers that START one session at the same moment still write the same plain files, as before.
- A spawn that fails takes only the files it wrote itself, and only files: a directory of such a name stays. Those of a session go together when it ends, and at boot when it is gone.
  Until then each attach by a restarted server leaves its few small files, readable by the user alone.
- Files are used only for a session with a credential in its settings, and for each Claude session on Windows. Everything else
  is in the arguments, which attaching ignores.
