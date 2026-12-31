# Board

## T-004

```json
{
  "id": "T-004",
  "title": "Show the last commit",
  "owner": "builder",
  "stage": "merged",
  "planRevision": "p1",
  "branch": "task/T-004-last-commit",
  "pr": 2,
  "doneWhen": "No commits shows \"No commits yet\"; a first multiline commit shows its first line, short SHA and age.",
  "blocker": null,
  "lessonRecorded": true
}
```

## T-005

```json
{
  "id": "T-005",
  "title": "Require GitHub App sign-in",
  "owner": "builder",
  "stage": "merged",
  "planRevision": "p2",
  "branch": "task/T-005-sign-in",
  "pr": 3,
  "doneWhen": "A free Cloudflare Worker verifies OAuth state and completes login. The office blocks access before sign-in, after expiry and after logout.",
  "blocker": null,
  "lessonRecorded": true
}
```

## T-006

```json
{
  "id": "T-006",
  "title": "List only selected repositories",
  "owner": "builder",
  "stage": "merged",
  "planRevision": "p1",
  "branch": "task/T-006-repo-picker",
  "pr": 4,
  "doneWhen": "Users can install or adjust read-only access and pick from repos both they and the installation can access. Empty lists explain how to proceed.",
  "blocker": null,
  "lessonRecorded": true
}
```

## T-007

```json
{
  "id": "T-007",
  "title": "Authenticate all office reads",
  "owner": "builder",
  "stage": "merged",
  "planRevision": "p1",
  "branch": "task/T-007-authenticated-reads",
  "pr": 5,
  "doneWhen": "The Worker limits reads to authorized repos, rejects writes and revoked access, and uses GitHub’s authenticated quota with no anonymous fallback.",
  "blocker": null,
  "lessonRecorded": true
}
```

## T-008

```json
{
  "id": "T-008",
  "title": "Support any roster and reviewer",
  "owner": "builder",
  "stage": "building",
  "planRevision": "p1",
  "branch": "task/T-008-roster",
  "pr": null,
  "doneWhen": "Task status and review activity follow configured identities, including a new reviewer and a renamed person, with no fixed names.",
  "blocker": null
}
```

## T-009

```json
{
  "id": "T-009",
  "title": "Scale the office to any desk count",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-009-desks",
  "pr": null,
  "doneWhen": "Empty, single and large rosters render without overlap. Every desk remains reachable as the roster grows.",
  "blocker": null
}
```

## T-010

```json
{
  "id": "T-010",
  "title": "Suggest people and agents from recent activity",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-010-detection",
  "pr": null,
  "doneWhen": "Recent PR and branch fixtures identify Claude Code, Cursor, Copilot, Codex, Antigravity and humans. Ambiguous matches stay unconfirmed.",
  "blocker": null
}
```

## T-011

```json
{
  "id": "T-011",
  "title": "Confirm and customize the team on screen",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-011-team-setup",
  "pr": null,
  "doneWhen": "Users can correct, add or remove suggestions, rename members, choose sprites and assign reviewers even with no history.",
  "blocker": null
}
```

## T-012

```json
{
  "id": "T-012",
  "title": "Autosave setup per repository",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-012-autosave",
  "pr": null,
  "doneWhen": "A new user reaches the office without editing files. Reload restores confirmed settings and switching accounts or repos keeps them separate.",
  "blocker": null
}
```

## T-013

```json
{
  "id": "T-013",
  "title": "Create portable role skills",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-013-role-skills",
  "pr": null,
  "doneWhen": "Each role has one plain Markdown skills/<role>/SKILL.md that any agent can follow, including the review rules.",
  "blocker": null
}
```

## T-014

```json
{
  "id": "T-014",
  "title": "Show skills on the office shelf",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-014-skills-shelf",
  "pr": null,
  "doneWhen": "The shelf lists approved role skills, opens their instructions and handles an empty folder.",
  "blocker": null
}
```

## T-015

```json
{
  "id": "T-015",
  "title": "Propose a task lesson as a skill",
  "owner": "builder",
  "stage": "todo",
  "planRevision": null,
  "branch": "task/T-015-lesson-approval",
  "pr": null,
  "doneWhen": "Any reviewer can link a draft skill to a task. Only boss approval allows publication, and pending or rejected drafts stay off the shelf.",
  "blocker": null
}
```
