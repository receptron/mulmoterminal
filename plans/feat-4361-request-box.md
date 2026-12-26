# A box on the Overview for what the user wants done (#4361)

Child 4 of #4224. Until now an issue got into the queue only by asking an agent in a terminal.

- **The box is on the Overview**, below what waits for the user and above the issues, where what it leads to appears.
- **The server splits nothing.** `POST /api/work-request` starts a Claude session in the workspace with the bundled skill `mulmoterminal-request`, the request as it was
  written, and the names of the GitHub repositories with a clone here. The skill files the issues and queues them (`manageIssueQueue`).
- **In the workspace, with every GUI tool**: a request may be about several projects, and `askUser` and `manageIssueQueue` have to be there.
- **Its session counts as the user's** (`noteUserSession`), for the words are: what it queues needs nobody's further approval. An issue somebody outside wrote is held as ever.
- **In the permission mode the server starts agents in**, as an implementer is. Nothing more is allowed to it.
- **It gets a cell quietly**, and the page stays where it is.
- **Only this machine's own pages may send** (the origin check of the other writing routes), and it is not offered through the gateway to other hosts.
- **The text is kept until Claude said that it took it** (its `UserPromptSubmit` hook), over leaving the page too. That the text was typed proves nothing: at a login or another
  screen of its own Claude drops it. While it asks whether to trust the folder nothing is typed, and nothing is after the route has answered, so sending again files nothing twice.
  When it was typed and not reported as taken, or no answer came, the page says that it is not certain.
- Not done: tidying up a session that is through; attachments; sending from the phone.
