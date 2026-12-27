// tests/lib/closed-env.cjs — closes a case file that runs a job script off from the pipeline it runs in. A job script of a layer reads the CI
// variables of its job; inherited from the real one (the API address, the job token, the merge request ref), a case searches the real host for
// a store, hundreds of requests for each run, and reads what that host answers. Requiring this file removes those variables from
// `process.env`, so every process the cases start is without them; a case sets the ones it needs, against a stand-in of its own.

'use strict';

for (const name of Object.keys(process.env)) {
  if (/^(?:CI|GITLAB_CI)$|^CI_|^AGENT_CORE_CI_/.test(name)) delete process.env[name];
}
