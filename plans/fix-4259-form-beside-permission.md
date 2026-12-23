# A form that opens while an older permission request is on record (#4259)

Nothing reports that a permission request was granted, so it stays on record until its call ends. A form an MCP server
asks for meanwhile was taken for a second announcement of that request and not recorded. Once the screen showed that the
request was gone, the session counted as stopped on nothing.

- A form and a permission request of one agent are both kept, whichever came first, and each ends by itself. Replacing the
  request would lose one that still shows.
- A form no longer ends when another call that ran beside it ends, only on an MCP tool's end: only such a tool asks for one.
- Beside a question, or a form already on record, the notification is still a second announcement.

Whether Claude Code really runs calls side by side in this way was not tried; the rule is tested on its own.
