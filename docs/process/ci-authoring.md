### PROC-CIA-1 — A CI job installs no tool while it runs
- **kind:** req

A job script runs no package or tool installation: no `apk add`, `apt-get install`, `npm install` of a tool, `pip install`, `curl | sh` or similar.
A job that needs a tool runs on an image that already contains it.
The one exception is installing the project's own dependencies from its lockfile with the lockfile frozen (`npm ci`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`): they are the project, not a tool, and the job's owner cannot prebuild them into an image.
There is no other exception.

### PROC-CIA-2 — The owner of a job owns the image it runs on
- **kind:** req
- **depends:** PROC-CIA-1

For a job agent-core ships (in the managed block of `.gitlab-ci.yml` or in a layer's CI fragment), the image is agent-core's.
For a job of the consumer's own, the image is the consumer's: it builds that image itself, for example with the `.container-image-build` template, which every consumer receives.
A consumer never asks agent-core to extend agent-core's image for a consumer-owned job.

### PROC-CIA-3 — A third-party tool or image is checked as maintained before it is adopted
- **kind:** req

Before a role chooses a third-party tool or image for CI, it checks that the tool is maintained: not archived or deprecated upstream, and with recent releases.
The check is recorded with its date and its evidence (the upstream state and the latest release seen), on the work item or as a fact.
### PROC-CIA-4 — The two CI rules are delivered to the roles that write CI through vendored text
- **kind:** info
- **depends:** PROC-CIA-1, PROC-CIA-2, PROC-CIA-3

The DevOps and Coder roles write CI. The rules of PROC-CIA-1, PROC-CIA-2 and PROC-CIA-3 are in the vendored on-demand file `.claude/ci-job-rules.md`, and the DevOps and Coder core texts each carry a one-line pointer to read it before writing or changing a CI job. Every consumer receives the file and the pointers on its next sync.
No mechanical check enforces them: they are prose rules, judged by the Reviewer.
