# Validation on a shared machine

Several agents share one machine. Parallel typechecks, builds, and tests have used all its memory, and the kernel stopped them with exit code 137.
Obey these rules for each heavy command: a typecheck, a build, a test run, a lint, or a `pnpm install`.

## One heavy command at a time

Run each heavy command under the shared lock. All worktrees of the repository use the same lock file.

```sh
flock "$(git rev-parse --git-common-dir)/validation.lock" nice -n 15 <command>
```

- Put environment variables before `flock`, for example `TURBO_CONCURRENCY=1 flock ...`.
- Take the lock once for each command. A locked command that calls `flock` on the same file waits forever.
- The wait for the lock counts toward the timeout of your shell tool. Run the command in the background, or set a long timeout.
- If the lock stays held after its command ends, a leftover child process holds it.
  Find the process with `fuser -v "$(git rev-parse --git-common-dir)/validation.lock"`. Stop it only if your own command started it.

## Concurrency limits

Prefer a command for one workspace to a root command. Run the workspaces one after the other.
In this table, each command goes after `nice -n 15` in the lock command.

| Task | Command |
| --- | --- |
| Typecheck one workspace | `pnpm -F <package name> typecheck` |
| Test one file | `pnpm -F <package name> exec vitest run <path> --maxWorkers=1` |
| Build one workspace | `pnpm -F <package name> build` |
| Typecheck all workspaces | `pnpm typecheck --concurrency=1` |
| Test the changes of a branch | `pnpm exec turbo run test:run --affected --concurrency=1 -- --maxWorkers=1` |
| Install dependencies | `pnpm install --ignore-scripts` |

- For a Turbo typecheck or build, use a concurrency of 1. Never use more than 2. `TURBO_CONCURRENCY` sets the same limit.
- For the tests of a branch, set `TURBO_SCM_BASE` as the Commands section of `AGENTS.md` shows.
- Do not use the root `pnpm test:run` to get a concurrency of 1. Its script sets 2, and Turbo rejects a second `--concurrency` flag.
- A `pnpm install` with scripts builds all packages, because the root `postinstall` script runs `build:packages`.
  If you need the built packages, install with `--ignore-scripts`. Then run `pnpm build:packages` under the lock with `TURBO_CONCURRENCY=2`.

## Local environment

- If `pnpm` or `node` is not found and mise manages them, run `export PATH="$HOME/.local/share/mise/shims:$PATH"`.
  A non-interactive shell does not always load the mise setup.
- Set `NODE_OPTIONS=--no-experimental-webstorage` for each test run. Without it, Node.js 26 replaces the `localStorage` of the test environment with its own.
- If the `stage-ui` browser tests cannot find Chromium, set `AIRI_TEST_CHROMIUM_PATH` to the newest cached copy:

  ```sh
  export AIRI_TEST_CHROMIUM_PATH="$(ls -d "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux64/chrome | sort -V | tail -n 1)"
  ```

  Turbo does not pass this variable to `test:run`. Run Vitest with `pnpm -F`, or add `--env-mode=loose` to the Turbo command.
- `@proj-airi/stage-tamagotchi-kirie` needs the .NET SDK. If `command -v dotnet` finds nothing, add `-F '!@proj-airi/stage-tamagotchi-kirie'` to a root Turbo command.
  Report the workspace as skipped.
- `step-welcome.browser.test.ts` and `sessions-dialog.browser.test.ts` in `stage-ui` can fail when the machine is busy.
  If one fails in a full run, run that file alone before you blame the branch. Report both results.

## Upstream pull requests

This file and `CODING_STANDARDS.md` exist only in the fork. Leave them out of a pull request to `moeru-ai/airi`.
