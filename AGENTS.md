# Repository Guidelines

## Project Structure & Module Organization

Poetree is a static website prototype in `poetree/`. The deployable source lives in `poetree/dist/` with the HTML entry point, `src/` modules and styles, and `assets/` images, fonts and licenses. Edit those files directly. Browser-local demo interactions have no production backend.

Tests live under `poetree/tests/`. The site configuration lives at the project root inside `poetree/`.

## Build, Test, and Development Commands

Run the following from `poetree/` with Python 3 and Node.js 22 or newer installed. The website needs no dependency installation or build.

- `python -m http.server 4173 --bind 127.0.0.1 --directory dist` serves http://127.0.0.1:4173.
- `node --test` discovers the tests under `tests/`.
- `node qa/profile-layout.cjs` checks dedicated profile pages with isolated AWS fixtures using the existing external Playwright / `NODE_PATH` setup. Use `POETREE_QA_ORIGIN` for deployed assets and `POETREE_QA_OUTPUT` for screenshots; it changes no real accounts. See `poetree/qa/README.md`.
- `node qa/chat-layout.cjs` verifies the right-hand conversations UI using the existing external Playwright / `NODE_PATH` setup and fully mocked AWS calls; it creates no real messages or accounts. Set `POETREE_QA_ORIGIN` for deployed assets and `POETREE_QA_OUTPUT` for screenshots. See `poetree/qa/README.md`.
- Public feedback beta QA uses `POETREE_QA_PUBLIC=1` with the existing browser scripts to verify access without preview credentials; use `POETREE_QA_FIXTURE_ONLY=1` for disposable account checks. See `poetree/qa/README.md` for exact PowerShell commands and cleanup.
- `node aws/seed-classics.mjs` initializes stable classic-poem engagement records using the existing AWS CLI and stack. No dependencies are installed. Reruns preserve content/counters and reject ID conflicts; details and live classic-engagement QA are in `poetree/qa/README.md`.
- Classics-only deployed QA uses `node qa/classics.cjs` with the existing external Playwright 1.66.1 / `NODE_PATH` setup documented in `poetree/qa/README.md`. It reads private-preview credentials from AWS SSM in memory and creates no accounts or AWS records. Optional `POETREE_QA_OUTPUT` saves screenshots.
- Netlify uses root `netlify.toml` with base `poetree/`; run `node netlify/prepare-config.mjs` from `poetree/` to generate the public AWS client configuration. No app dependency installation is needed. For source-upload deployment, the external helper is pinned to `@netlify/mcp@1.23.0` (`npm install --prefix <tools-directory> --no-save @netlify/mcp@1.23.0`); obtain its protected upload command from the connected Netlify project and run from the repository root. Keep `.netlify/` ignored. Build, gate configuration and deployment checks are documented in `poetree/netlify/README.md`.
- Feedback-only deployed QA uses `node qa/feedback.cjs` with the same external Playwright 1.66.1 installation and `NODE_PATH` documented in `poetree/qa/README.md`; it requires the owner's AWS credentials to read the private preview gate. It creates no accounts and sends no email.
- Owner-controlled AWS website hosting uses the existing authenticated AWS CLI and Node 22+, with no new dependency installation: `node aws/deploy-web.mjs` creates/updates the private hosting stack, `node aws/deploy-web.mjs --outputs` reads public outputs after completion, and `node aws/deploy-web.mjs --publish` uploads `dist/` and invalidates the cache. Details are in `poetree/aws/hosting.md`. For live AWS-hosted browser QA, set `POETREE_QA_AWS_PREVIEW=1` and the origin as documented in `poetree/qa/README.md`.
- `python -m unittest discover -s tests -p 'test_*.py'` runs backend permission, search, privacy, reauthentication and deletion-checkpoint tests without AWS access.
- `python -m pip install Pillow==13.0.0` installs the pinned decoder for the image safety unit tests. The static website still needs no dependencies. AWS deployment builds a separate Linux/Python 3.13 layer with `python aws/build-image-layer.py <absolute-output.zip>`; `node aws/deploy.mjs` builds/uploads it automatically using pip and the existing private bucket.
- `npx --yes @biomejs/biome@2.6.12 format --write dist/src tests` installs and runs the formatter.
- `npx --yes @biomejs/biome@2.6.12 lint dist/src tests` installs and runs the linter.
- Optional deployed browser QA uses `node qa/deployed-flow.cjs` with Playwright 1.66.1 installed outside the repository, Chrome and trusted AWS credentials. Exact PowerShell installation commands, environment settings, hidden token/code input and disposable-fixture cleanup are documented in `poetree/qa/README.md`. These live checks are separate from the default unit test commands.

Useful repository checks include:

- `git status --short` — review pending changes before and after editing.
- `git diff --check` — detect whitespace errors in tracked changes.
- `git diff` — inspect unstaged changes to tracked files.

When introducing tooling, document its installation steps and exact build, test, and local development commands here.

## Coding Style & Naming Conventions

Follow `poetree/biome.json` for JavaScript and CSS. Use descriptive names, consistent indentation, and small modules with a clear purpose. Prefer lowercase, hyphen-separated documentation filenames, except for conventional names such as `README.md` and `AGENTS.md`.

## Testing Guidelines

Use Node's built-in test runner and name test files `*.test.mjs`. Backend unit tests use Python's standard-library unittest runner and names matching `test_*.py`. Verify layout changes in a desktop browser and at narrow mobile widths.

## Commit & Pull Request Guidelines

There is no commit history from which to infer conventions. Use concise, imperative subjects, such as `Add initial project structure`, and keep each commit focused.

Pull requests should explain the change, its purpose, and validation performed. Link related issues when applicable, and include screenshots for visible interface changes. Explicitly identify checks that could not be run.

## Release Workflow

Keep Netlify as the frontend host. Test changes locally, using mocked AWS calls for browser QA where appropriate, and push completed source changes to GitHub. Deploy only when the user explicitly asks: implementation, testing and GitHub-push requests do not authorize Netlify production/preview uploads or AWS releases. Earlier deployment permissions do not authorize future releases. Do not enable automatic deployments or trigger deploy hooks as part of a normal push. When deployment has not been requested, report that changes are tested and pushed but not deployed.
