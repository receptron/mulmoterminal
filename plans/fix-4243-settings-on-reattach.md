# A second server opening a session must not redirect its hooks (#4243)

Two servers on one home share the tmux server. The files a Claude session is started with (settings, MCP config, appended
prompt) are named by the session alone and carry the server's port. A server that opened a session another one had started
wrote them again with its own port, before it knew that it only attached.

- The arguments are built in the spawn, right after it has asked whether the agent already runs. Where it does, a file that
  is there is left as it is; one that is missing is written, for an agent that ends in between.
- Naming the files by port too was not done: a session that outlives its server's port would leave a file with a token that no
  server on another port knows to remove.
- Files are used only for a session with a credential in its settings, and for each Claude session on Windows. Everything else
  is in the arguments, which attaching ignores.
