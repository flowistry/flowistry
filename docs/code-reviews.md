# Developing Flowistry inside Flowistry

Deploy the server, web and runner images from the same revision. The server applies migration
`0055_code_reviews` at startup. Keep PostgreSQL and the repository cache on persistent storage.
Back up both. The database records commit IDs, while the cache holds unpublished commits.

## First setup

1. In Project Settings assign an Agent Pool with an online manager. Configure a default LLM
   that supports tool calls and structured output. The runner needs Git, Node, pnpm and access
   to the package registry. Use isolated runners for code and package scripts.
2. In Repos connect the Flowistry repository and sync the target branch, normally `dev`.
   The server needs permission to push to this branch. If your host requires external pull
   requests, use a separate integration branch that permits fast-forward pushes.
3. Open **Code reviews → Set up development**. Choose the repository and target.
   The optional deletion checkbox removes the listed pipelines, their runs and linked actions.
   Leave it clear to keep them. The transaction rejects changed revisions, running or queued
   jobs on pipelines selected for deletion, duplicate board names and conflicting field keys.
4. Create a ticket in **Code Implementation**. Try a small reproducible bug with an expected
   result. Check **Run logs** if triage does not start. To test without publishing, stop at
   the review or choose **Close**.

Setup creates a board, a collapsed project field group, an Implement action and seven enabled
pipelines. The selected tracked branch blocks direct upstream pushes through the runner API.
External Git clients still follow the Git host's permissions.

| Pipeline | When it runs | Result |
| --- | --- | --- |
| Triage | Ticket created | Sets type, complexity, risk, automation mode and acceptance criteria. Only a small low-risk bug marked Automatic moves to In Progress. |
| Implement | Entering In Progress or clicking Implement | Checks out the ticket branch, edits and commits, records the summary, pushes to the ticket, opens a review and moves the ticket to In Review. |
| Build and test | New review or revision | Installs dependencies, runs Typecheck, Build and Tests, and records logs against the reviewed commit. |
| Independent review | Same events in a separate job | A read-only agent looks for regressions, unrelated edits and missing coverage. |
| Check results | All results reported | Requests fixes for failures on revisions 1 and 2. Worker errors require a manual retry. |
| Revise | Changes requested | Gives the developer the feedback, line comments and check results. Publishing creates a fresh revision. |
| Finish | Review merged | Moves the ticket to Done. |

The preset assumes one delivery per ticket on the selected repository and target. Edit the
pipelines for other stacks or multiple deliveries. The template uses the project's default model
for both agent roles. For a different reviewer, edit Independent review.

## Daily review

Open **Code reviews → Ready for review**. Read the summary, inspect Changes and expand check
details or follow the run links. Add comments on specific lines. Use **Request changes** with a
summary to send the revision back. A comment by itself leaves the review open.

**Approve** records a decision. **Approve & merge** also sends the exact approved commit to
the configured upstream target. All planned checks must finish and all required checks must
pass. New commits, **Retry checks** and **Update from …** start a fresh revision and invalidate
the previous approval. If the target changed, use **Update from …**. Conflicts need manual
resolution in a ticket checkout. A rejected push leaves the approval available for retry.

## Custom pipelines

Use **Checkout ticket branch → Git commit → Push to ticket → Create review**, with your own
editing steps before the commit. Push to ticket only advances the ticket branch if its original
head still matches. The server keeps immutable snapshots in the mirror under
`refs/heads/flowistry/tickets/<ticket>/<branch>/<commit>`. A second push to an open review
automatically starts another revision. The ticket has Branches and Reviews tabs.

Create review accepts a JSON check plan such as
`[{"name":"Tests"},{"name":"Lint","required":false}]`. Include at least one required check.
Use matching **Review created** and **Review updated** triggers with **Checkout review**,
**Start check** and **Complete check** in the same run. Check names must match exactly.
Missing listeners leave checks pending. Fix the pipeline and retry from the review.
The API is available via `FlowistryClient.reviews(org, project)`. Project review routes require
project and repository read access. Decisions require repository write access. Runner jobs
cannot approve a revision.

## Local tests

Run `pnpm build`, `pnpm typecheck` and `pnpm -r test`. For the integration suite set
`FLOWISTRY_TEST_DATABASE_URL` to an isolated PostgreSQL instance with database creation
permission and run `pnpm test:reviews`. The suite creates and drops a separate database and
uses a local bare Git remote. Model responses are simulated. Without that variable only the
check policy test runs in this suite.
