# Issue tracker: Jira, with GitHub for pull requests

Issues, specs, and tickets live in the Jira project `AIRI`. Agents reach it through the T3 Code issue tools.
T3 Code binds the project to this repository under Settings > Source control & issues.
Code and pull requests live on GitHub. GitHub Issues stay off on the fork.

Do not put the Jira site URL in the repository or on GitHub. It is private data.

## Operations

- **Read**: `read_issue` with `key: "AIRI-<n>"`. The result lists its states, labels, assignees, and comments.
- **List**: `list_issues`, with `query` to search. Keep only the rows with `tracker: jira` and `scope: AIRI`.
- **Create**: `create_issue` with `scope: "AIRI"`, a title, a body, and the triage label in `labels`. Then call `link_issue`.
- **Sub-issue**: the T3 tools cannot set a Jira parent. Start the child body with `Parent: AIRI-<n>`. Then comment the child key on the parent.
- **Blocked by**: the T3 tools cannot set a Jira issue link. Put `Blocked by: AIRI-<n>, AIRI-<m>` under the `Parent:` line.
  A ticket is unblocked when each issue in its list is in a `closed` state.
- **Claim**: move the issue to `In Progress` with `set_issue_state`. Then comment `Claimed by <harness>:<model>, branch <branch>`.
  An issue in `In Progress` is claimed.
- **Comment**: `comment_on_issue` with the key and the body.
- **Label**: set labels in `create_issue`. The T3 tools cannot change the labels of an existing issue.
  To change a triage role, comment `Triage: <label>`, and ask the user to change the label in Jira.
- **Close**: comment the reason. Then move the issue to a `closed` state with `set_issue_state`. `read_issue` lists the states.

## Pull requests

- Put the key in the branch name: `<username>/feat/airi-<n>-short-name`.
- Put the key at the end of the PR title: `feat(<package name>): add runner reconnect backoff (AIRI-<n>)`.
- Name the key in the PR body. Do not link the Jira issue.
- After you open the PR, comment its URL on the Jira issue. The T3 tools do not link pull requests to Jira.
- After the PR merges, close the Jira issue.
- For a PR to the upstream `moeru-ai/airi`, do not put the key in the branch, the title, or the body.

## Skill actions

- **Publish a spec** (`specs`): comment the spec on its source issue.
- **Publish tickets** (`to-tickets`): create one issue for each ticket, with its `Parent:` and `Blocked by:` lines.
  Then comment the list of ticket keys on the source issue.
- **Claim a ticket** (`swarm-tickets`): do the steps in Claim.
