# Review guidelines

Read the source Issue and the PR's declared scope. Record the PR head commit
SHA and review its diff against `main`. Compare the evidence for each applicable
mandatory criterion with the expected result. Run or inspect the checks as
needed to confirm the behavior at that head.

## Blocking findings

Block on a reproducible problem within the Issue's agreed scope or a missing
mandatory requirement for that scope. Include the following in each finding.

- Cite the Issue number, requirement or criterion, and reviewed head SHA.
- Identify the affected file and line, failing check, or missing evidence.
- Give reproduction steps, expected and observed results, and the impact.
  For a missing dependency, point to the Issue's requirement and explain what
  evidence is still needed.
- Explain how to verify the correction and what result would resolve the finding.

Keep style preferences and unrelated improvements non-blocking. For an
intentionally partial PR, check that the remaining work is explicit and the
Issue will stay open. Apply the [completion rules](development-flow.md#open-the-pull-request)
and leave [publication-only checks](development-flow.md#verify-after-publication)
for after merge and closure.

## When to resume

If review, publication, or merge is blocked, record the head SHA, reason, and
specific condition for resuming on the PR or Issue. Wait for a material change
that addresses the blocker, such as a relevant fix, a completed CI run, newly
available evidence, or a decision requested in the Issue. Do not repeat the
same attempt while the condition is unchanged.

On resuming, confirm the current head, recheck the finding and any affected
criteria, and record the outcome. Approve only when the evidence supports the
agreed scope and no blocking findings remain.
