# Development flow

Contributors and ProjectWeave use English for repository guidance, Issue and
pull request (PR) text, reviews, and commit messages. The integration branch
is `main`.

## Define the Issue

Use the [Issue template](../.github/ISSUE_TEMPLATE/task.md) to state the goal,
what belongs in the change, and what is out of scope.

- Give each mandatory pre-merge criterion an identifier, a command or inspection
  an agent can perform, and an observable expected result. For example,
  “AC1. Follow every relative link in the README and confirm that each target
  file and any named heading exist.”
- If a decision or evidence from someone else is essential before merge, record
  what is needed, who or what can provide it, and why the agent cannot verify
  it independently. Avoid routine requests for human sign-off.
- List [publication-only checks](#verify-after-publication) separately. A check
  that can run on the PR but is waiting for CI still belongs before merge.

## Implement and validate

Start a branch or assigned worktree from `main`. Keep the change within the
Issue's scope. Run the specified checks, inspect the diff, and commit with a
concise message that explains the change and refers to the Issue.

## Open the pull request

Target `main` and fill in the [PR template](../.github/pull_request_template.md).
Describe the changes and record each criterion's command or inspection,
expected result, and actual result. Link relevant CI runs or other evidence.
Identify anything that failed or has not run and explain why.

| State | Source Issue reference and next step |
| --- | --- |
| Complete | Use `Closes #N` when the full scope and every mandatory pre-merge check are satisfied. |
| Intentionally partial | Use `Refs #N`, identify the delivered subset and list the remaining work. Keep the Issue open after merge. |
| Blocked | Use `Refs #N`, record the unmet requirement and the condition for resuming, and wait before merging. |

Partial work must pass the checks for its stated scope. A failed or pending
required check for that scope is a blocker. Update the reference and evidence
when the PR's status changes.

## Review and merge

Follow the [review guidelines](review-guidelines.md). Address blocking findings,
rerun affected checks, and update the PR evidence for the latest head. Before
merging into `main`, confirm that the reviewed head is still current, required
checks have passed, and no blockers remain for the agreed scope.

After merging a complete PR, confirm that the source Issue closed. If it is
still open, close it with a link to the merged PR. For a partial PR, keep the
remaining work visible on the open Issue.

## Verify after publication

Some checks require a published result, such as inspecting a page served only
from merged changes. They do not block merge or Issue closure. Merge the
complete PR and close the source Issue first. Once the result is published,
run the listed checks and record the published revision or URL, steps, and
actual results on the merged PR or closed Issue. Open a separate Issue for
each defect and link it to that record.
