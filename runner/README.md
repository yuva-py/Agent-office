# Local review runner

It runs one planned task on your computer: a builder writes, fixed checks run, an independent reviewer reads the exact commit, and findings go back to the builder. It reads GitHub and never writes to it. You publish and merge.

## Try it without any account

```bash
npm ci
npm run runner -- demo
```

The demo uses fake agents and a made-up repository. Every line says `SIMULATED`. It needs bubblewrap (`sudo apt install bubblewrap`).

`npm run replay` shows a recording of that demo in the pixel office, without an account. If no browser opens, go to http://localhost:5173/replay.html.

After a change that alters what the demo does, record it again. CI compares the file with a fresh recording:

```bash
npm run runner -- demo --record src/replay/demo.json
```

Put the digest that it prints into `KNOWN_DIGEST` in `src/replay/recording.ts`. Never edit the recording by hand.

## Real runs

> No real model has been used with this yet. Do a first real run only after Dot's code review.

1. Use Linux, or Ubuntu inside WSL. Keep the repository in the Linux home folder, not under `/mnt/c`.
2. Install Claude Code and Codex inside Linux and sign in to both.
3. Run `npm run runner -- doctor`. It tries to break out of every boundary, with the real programs and a stand-in for their models. Real runs stay locked until it passes, and again after each update of these programs.
4. Write a run file **outside** the repository:

```json
{
  "repo": "yuva-py/Agent-office",
  "task": "T-018",
  "builder": { "id": "builder", "name": "Claude", "adapter": "claude-code" },
  "reviewer": { "id": "astra", "name": "Dot", "adapter": "codex" },
  "allowedPaths": ["src/**"],
  "checks": [
    { "name": "Tests", "command": ["npx", "vitest", "run"] },
    { "name": "Types", "command": ["npx", "tsc", "--noEmit"] }
  ],
  "dependencies": {
    "install": ["npm", "ci", "--ignore-scripts"],
    "inputs": ["package.json", "package-lock.json"]
  },
  "requiredChecks": ["Unit tests", "Acceptance tests"]
}
```

5. Run `npm run runner -- start <run file>`. It shows the programs, how they are paid for and the most sessions it can start, and waits for you to type `yes`.

| Command | What it does |
| --- | --- |
| `start <run file>` | Builds and reviews one task that has a PLAN_OK |
| `status [<run>]` | Shows the runs, or every step of one |
| `resume <run>` | Continues after a pause. An agent that may have been started before is started again only with `--repeat-step` |
| `verify <run>` | Compares the reviewed commit with GitHub now. Starts no agent |

A plain name in `requiredChecks` means that GitHub Actions has to report it. For another provider, name its GitHub App by ID: `{ "name": "build", "appId": 12345 }`. When another app uses the name of a required check, the log and the office page show that app's ID. Look up the app before you trust it. The office has its own list in `office.config.json`, so keep the two equal.

Optional settings: `baseBranch`, `mailboxBranch`, `team`, `allowedConfig`, `maxFixes` (2), `minutes`, `allowApiKeys` (false), `maxBudgetUsd`, and `model` for each agent.

GitHub allows 60 reads an hour without a token, about one look at the board. For real runs set `AGENT_OFFICE_GITHUB_TOKEN` to a fine-grained token with read-only access to this repository. Agents never receive it. **Private repositories:** GitHub does not let fine-grained tokens read checks there. By its documentation a classic token with `repo` can, but that token can also write, and this was not tried.

## What the results mean

- **Reviewed locally**: the reviewer approved this exact commit. The report shows how to push it unchanged.
- **Ready**: at this moment the PR has that commit, the plan and `main` are unchanged, the board still has the task with this builder, and the trusted app reports that each required check passes. Other failing checks are only noted. The protocol still needs its published verdict, and you decide.
- **Paused**: something is missing that can still arrive, or the board has the task on hold.
- **Blocked**: the run cannot finish as it is, and the reason is shown.

If `main` moves, merge it into the branch yourself and use `start --new-run --review-first`.

## How it is built

- `core/` decides the next step from the log and does nothing else. The reviewer tests use the same code through `acceptance.ts`.
- `live.ts` does the work of each step, and `commands.ts` is what you type.
- `agents/` has one file per agent program. `github/`, `git/`, `workspace/` and `checks/` are the boundaries.
- `sim/` holds the fake agents and the made-up GitHub for the demo and the tests.
- Runs are kept in `~/.agent-office`, which `AGENT_OFFICE_HOME` can change.
