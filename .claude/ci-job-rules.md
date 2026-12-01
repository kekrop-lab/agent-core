<!-- VENDORED from agent-core@v2.41.0 — do not edit here; open a task in agent-core -->
# Rules for writing or changing a CI job

Read by every role that writes or changes a CI job (DevOps and Coder) before it does.

<!-- id: no-install-at-run-time -->
## No tool is installed while a job runs

* A job script runs no package or tool installation: no `apk add`, `apt-get install`, `npm install` of a tool, `pip install`, `curl | sh` or similar.
* A job that needs a tool runs on an image that already contains it.
* The job's owner owns that image: agent-core for a job it ships (the managed block of `.gitlab-ci.yml`, a layer's CI fragment), the consumer for a job of its own. The consumer builds its own image itself, for example from the `stack/container` template, and never asks agent-core to extend agent-core's image for a consumer-owned job.* The one exception: installing the project's own dependencies from its lockfile with the lockfile frozen (`npm ci`, `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile`). They are the project, not a tool, and the job's owner cannot prebuild them into an image. There is no other exception.

<!-- id: maintenance-check -->
## A third-party tool or image is checked as maintained before it is adopted

* Before choosing a third-party tool or image for CI, check that it is maintained: not archived or deprecated upstream, and with recent releases.
* Record the check with its date and its evidence (the upstream state and the latest release seen), on the work item or as a fact.
