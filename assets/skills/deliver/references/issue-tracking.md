# Issue tracking

Every full delivery (`/deliver <request>`, `resume`) runs against one tracked issue, from creation to closed. Plan and status modes never create or mutate issues.

## Pick or create the issue — §0

1. Request already links an issue → use it (read state, criteria, project status).
2. Request is a PR URL → use the issue that PR closes (`gh pr view <url> --json closingIssuesReferences`); none → skip issue creation, the PR is the tracked unit.
3. Otherwise search for a duplicate before creating: `gh issue list --repo <owner/repo> --state open --search "<key terms> in:title"`. A clear match → reuse it and say so.
4. No match → create it without asking again (the request is the authorization):
   - `exonous issue-create standard` succeeds → write the draft from the request (title, problem, acceptance criteria as `- [ ]` checkboxes, the delivery's done-checks), `check`, then `create`. Skip the skill's "wait for the ok" step; show the created issue URL instead.
   - Exit code 3 (no team standard) or no project access → `gh issue create --repo <owner/repo> --title "<type: short goal>" --body-file <tmp>` with the same sections, `--assignee @me`. Never block delivery on the standard.
   - No GitHub remote or `gh` unavailable/unauthenticated → report once, continue the delivery without an issue.
5. Persist the issue URL, number, project item id and status field id in the plan/handoff so resume reuses it and never creates a second one.

Draft files live outside the repo (`$TMPDIR`). Issue text holds the request and criteria only; never paste secrets, tokens or private logs.

## Status lifecycle

Read the project's real status options first (`gh project field-list <n> --owner <o> --format json`, or the issue's `projectItems`). Map by meaning, never invent a status, never move backward:

| Moment | Target status (first that exists) | Also |
|---|---|---|
| issue created/reused | Todo · Ready · Backlog | — |
| §4 execution starts | In Progress · Doing · In Development | comment: plan summary + branch |
| §6 PR opened/updated | In Review · Review · PR Open | comment: PR URL, delivered scope, validation |
| PR merged | Done · Closed · Complete | close the issue if still open |

Move with `gh project item-edit --id <item> --project-id <pid> --field-id <fid> --single-select-option-id <opt>`. No project → the issue state plus comments carry the progress; say so once.

## Closure — the issue ends closed

- The PR body links the issue with a closing keyword (`Closes #<n>`; cross-repo `Closes <owner/repo>#<n>`) so the merge closes it. Check it with `closingIssuesReferences` after `/make-pr`.
- At §6, read the PR state. Merged → set the Done-like status, `gh issue close <n> --reason completed` if still open, final comment with the merge commit. Verify the issue reads `CLOSED`.
- Not merged yet → delivery does not merge (excluded). Status stays In Review; the closing keyword closes it on merge. Record in the plan/handoff: "on merge: verify issue #<n> closed and status Done". `/deliver resume` and `/deliver status` check that first and finish the transition when the PR is merged.
- PR closed without merge → keep the issue open, comment the reason, and move it back to an active status only if the project allows it.
- Never close an issue whose acceptance criteria are unmet; tick the delivered `- [ ]` items in the issue body (`gh issue edit --body-file`) before closing.

## Idempotence

Before any comment or move, read current comments and status. Update the existing delivery comment (`gh api -X PATCH repos/<o>/<r>/issues/comments/<id> -f body=…`) instead of posting a twin; skip a move already done.
