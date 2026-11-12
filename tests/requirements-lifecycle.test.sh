#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the feature-lifecycle text of the `stack/requirements` layer (facts REQ-LIFE-1 .. REQ-LIFE-17)
# and for the draft-requirements condition in stack/ui/design.md#routing (UI-DSG-13, REQ-LIFE-6).
# Reads the WORKING TREE layer text only; no install, no network. Needs bash and node on PATH.
#
# Usage: bash tests/requirements-lifecycle.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

node - "$REPO_ROOT" <<'JS'
const fs = require('fs');
const path = require('path');
const root = process.argv[2];
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const fails = [];
const check = (name, ok, detail) => { if (!ok) fails.push(`FAIL [${name}]: ${typeof detail === 'string' ? detail.slice(0, 400) : JSON.stringify(detail).slice(0, 400)}`); };

const doc = read('stack', 'requirements', 'requirements.md');
const section = (id, text) => (text.split(`<!-- id: ${id} -->`)[1] || '').split(/\n<!-- id: /)[0];
const life = section('lifecycle', doc);
const using = section('using', doc);

// REQ-LIFE-1: a third named section for the Architect, six steps in order.
check('REQ-LIFE-1 the lifecycle section exists and is for the Architect', life.length > 0 && /^## .*Feature lifecycle/m.test(life) && /For the Architect/.test(life), life);
const labels = ['Idea', 'Draft requirements', 'Design', 'Approval', 'Implementation', 'Done'];
const positions = labels.map((l, i) => life.indexOf(`${i + 1}. **${l}:**`));
check('REQ-LIFE-1 the six steps are named in order', positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1])), positions);
check('REQ-LIFE-1 the section is distinct from the writing and using sections', /### 4\.1 Writing requirements/.test(doc) && /### 4\.2 Using requirements/.test(doc) && !/Writing requirements|Using requirements/.test(life), 'headings');
const step = (n) => { const m = life.match(new RegExp(`^${n}\\. \\*\\*[^\\n]*`, 'm')); return m ? m[0] : ''; };

// REQ-LIFE-2: the on-demand architect row in the layer index.
const idx = read('stack', 'requirements', 'index.md');
const rows = idx.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const lifeRows = rows.filter((r) => r[0] === 'architect' && r[2].includes('requirements.md#lifecycle'));
check('REQ-LIFE-2 one architect row names the lifecycle section', lifeRows.length === 1, rows);
check('REQ-LIFE-2 it is on-demand, triggered by taking up a feature or requirement Issue', lifeRows.length === 1 && lifeRows[0][1] === 'requirements.md' && lifeRows[0][2].startsWith('on-demand:') && /feature/.test(lifeRows[0][2]) && /requirement Issue/.test(lifeRows[0][2]), lifeRows);
const coreNaming = require('child_process').execSync('git ls-files core', { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && /requirements\.md#lifecycle/.test(read(f)));
check('REQ-LIFE-2 no core file names the section, so a project without the layer reads none of it', coreNaming.length === 0, coreNaming);

// REQ-LIFE-3: the idea Issue, the child requirements Task, drafts by the Analyst.
check('REQ-LIFE-3 step 1 holds the owner wording and the clarified answers', /owner's own wording/.test(step(1)) && /answers/.test(step(1)), step(1));
check('REQ-LIFE-3 step 2 is a requirements Task, a child of the Issue, writing drafts as draft', /kind::requirements/.test(step(2)) && /child of the Issue/.test(step(2)) && /Analyst/.test(step(2)) && /`draft`/.test(step(2)), step(2));

// REQ-LIFE-4: the design step only where visible on screen and stack/ui selected; three outcomes.
check('REQ-LIFE-4 design applies only to a feature on screen in a project selecting stack/ui', /only for a feature visible on screen/.test(step(3)) && /selects `stack\/ui`/.test(step(3)) && /goes from the drafts to approval/.test(step(3)), step(3));
check('REQ-LIFE-4 a design Task draws against the draft requirements', /draws against the draft requirements/.test(step(3)), step(3));
check('REQ-LIFE-4 the outcome is accept, rework or reject', /\*\*accept\*\*[\s\S]*\*\*rework\*\*[\s\S]*\*\*reject\*\*/.test(step(3)), step(3));

// REQ-LIFE-5: reject removes drafts by a requirements Task and closes the Issue; rework keeps draft.
check('REQ-LIFE-5 reject has a requirements Task remove the drafts and then the Issue is closed', /\*\*reject\*\*, where a `kind::requirements` Task removes the drafts[\s\S]*then the Issue is closed/.test(step(3)), step(3));
check('REQ-LIFE-5 the reason is that only the Analyst edits the package', /only the Analyst edits the package/.test(step(3)), step(3));
check('REQ-LIFE-5 rework changes the drafts in a requirements Task and they stay draft', /\*\*rework\*\*, which returns to step 2[\s\S]*requirements` Task[\s\S]*stay `draft`/.test(step(3)), step(3));

// REQ-LIFE-6: the condition in stack/ui/design.md#routing, only where stack/requirements is selected.
const design = read('stack', 'ui', 'design.md');
const routing = (design.split('<!-- id: routing -->')[1] || '').split('<!-- id: cutting -->')[0];
check('REQ-LIFE-6 routing states the draft-requirements condition on the selection of stack/requirements', /Where `stack\/requirements` is selected, the facts it draws against are the draft requirements the Task names, written by the earlier `requirements` Task/.test(routing) && !/instead of/.test(routing), routing);
const routingOcc = (routing.match(/draft requirements/g) || []).length;
check('REQ-LIFE-6 the condition is stated once in routing and nowhere unconditionally', routingOcc === 1 && /Where `stack\/requirements` is selected[^.]*draft requirements/.test(routing), routingOcc);
check('REQ-LIFE-6 the rule for a project without the layer stands unchanged', /the facts it draws against are written before it exists/.test(routing) && /Name the facts it draws against in the Task\./.test(routing), routing);
check('UI-DSG-13 the lifecycle design step points at stack/ui/design.md#routing', /stack\/ui\/design\.md#routing/.test(step(3)), step(3));

// UI-DSG-34: the flow with the layer, in stack/ui/design.md#flow; UI-DSG-13: without it, unchanged.
const flow = (design.split('<!-- id: flow -->')[1] || '').split('<!-- id: routing -->')[0];
check('UI-DSG-34 flow step 1: with the layer the Analyst writes draft requirements in a requirements Task', /1\. [^\n]*Tech-Writer[^\n]*Where `stack\/requirements` is selected, the Analyst writes them as `draft` in a `requirements` Task/.test(flow), flow);
check('UI-DSG-34 flow step 2: with the layer the design draws against those draft requirements', /2\. [^\n]*against those facts \(where `stack\/requirements` is selected, against those draft requirements\)/.test(flow), flow);
check('UI-DSG-34 flow step 4: with the layer implementation follows the recorded approval and approved status', /4\. Only then are the implementation Tasks cut \(where `stack\/requirements` is selected, after the owner's approval is recorded on the Issue and a `requirements` Task sets `approved`\)/.test(flow), flow);
check('UI-DSG-13 the text for a project without the layer keeps its steps', /recorded as `docs\/` facts by the Tech-Writer, like any feature\./.test(flow) && /Approval is the closing of the design Task\./.test(flow), flow);

// REQ-LIFE-7: approval is the owner's recorded word; a requirements Task sets approved.
check('REQ-LIFE-7 approval is recorded on the Issue and a requirements Task under it sets approved', /owner's approving words on the Issue/.test(step(4)) && /approval-record/.test(step(4)) && /kind::requirements` Task under the Issue that sets `approved`/.test(step(4)) && /resume the Task/.test(step(4)), step(4));
check('REQ-LIFE-7 no agent decides approval', /No agent decides approval/.test(step(4)), step(4));

// REQ-LIFE-17 (successor rule, parked approval Task): the drafting Task closes only into its successor; the approval
// Task is created parked with the owner's question.
check('REQ-LIFE-17 step 2 closes only into its successor, filed before the close under the same Issue, passed as next', /closes only into its successor/.test(step(2)) && /filed before the close as a child of the same Issue/.test(step(2)) && /design Task where step 3 applies, otherwise the approval Task of step 4/.test(step(2)) && /passes the successor as `next`/.test(step(2)), step(2));
check('REQ-LIFE-17 step 4 is created already parked at awaiting-answer, the question asks approval naming the draft IDs', /created already parked at `status::awaiting-answer`/.test(step(4)) && /`park`/.test(step(4)) && /asks the owner to approve and names the draft requirement IDs/.test(step(4)), step(4));
check('REQ-LIFE-17 on the owner answer the approval is recorded on the Issue, then the Task resumes', /On the owner's answer, record the owner's approving words on the Issue/.test(step(4)) && /then resume the Task/.test(step(4)), step(4));
check('REQ-LIFE-17 the design step closes with next set to the approval Task', /closes with `next` set to the approval Task of step 4/.test(step(3)), step(3));
// REQ-LIFE-5 (MCP-WI-38, MCP-WI-39): the reject branch closes the Issue only with the owner's rejection recorded, named by the close.
check('REQ-LIFE-5 the reject close names the recorded rejection comment (requirementsRejectedNoteId)', /closes only with the owner's rejection recorded on it/.test(step(3)) && /comment quoting the owner's words/.test(step(3)) && /`requirementsRejectedNoteId`/.test(step(3)), step(3));

// REQ-LIFE-8 / REQ-LIFE-9: implementation Tasks per implemented-by; sibling Issue; named in the package MR.
check('REQ-LIFE-8 Tasks in every repository that implemented-by names', /every repository that `implemented-by` names/.test(step(5)), step(5));
check('REQ-LIFE-8 another repository gets a sibling Issue by sibling_issue_create and cuts its own Tasks', /sibling_issue_create/.test(step(5)) && /cuts its own Tasks/.test(step(5)), step(5));
check('REQ-LIFE-9 the Issue is named as <project path>#<iid> in the package MR when the gate asks, filed before the merge', /<project path>#<iid>/.test(step(5)) && /change gate asks/.test(step(5)) && /checks the text only/.test(step(5)) && /before the merge request is merged/.test(step(5)), step(5));

// REQ-LIFE-10: done = the feature Issue closes under the item_close check; a draft does not hold the feature open.
check('REQ-LIFE-10 done is the Issue close under the item_close check, with check green apart from the debt line', /feature Issue of each repository closes under the `item_close` check/.test(step(6)) && /`implements` line on the default branch/.test(step(6)) && /`check` is green apart from the debt lines/.test(step(6)) && /stale pins not yet reviewed and accepted by the implementation Task/.test(step(6)), step(6));
check('REQ-LIFE-10 the close check also refuses, in a same-repository package, a listed requirement with a stale pin', /in a package kept in the same repository, while such a requirement has a stale pin there/.test(step(6)), step(6));
// REQ-LIFE-8 (MCP-STAT-18, MCP-WI-20): the Issue field is listed and passed to the sibling Issue.
check('REQ-LIFE-8 step 5 lists the Issue requirement field and passes it to the sibling Issue', /Issue requirement field/.test(step(5)) && /`work_item_update`/.test(step(5)) && /same `requirements` list/.test(step(5)), step(5));
// REQ-LIFE-1: approved is only the owner's decision (approval-record).
check('REQ-LIFE-1 the approval-record section says approved is only the owner decision and implementation is never set', /What `approved` means:\*\* only the owner's decision/.test(doc) && /never set/.test(doc), 'approval-record');
check('REQ-LIFE-16 a draft needs no implementation and does not hold the feature open', /draft needs no implementation and does not hold the feature open/.test(step(6)), step(6));

// REQ-LIFE-11 .. REQ-LIFE-13: corrections.
const corr = (life.split('**Corrections during implementation:**')[1] || '');
const bullets = corr.split('\n').filter((l) => l.startsWith('* '));
check('REQ-LIFE-11 a value nobody asked the owner for goes into the implementation fact, no requirements Task, no edit', bullets.length === 4 && /implementation fact/.test(bullets[0]) && /Tech-Writer/.test(bullets[0]) && /File no `kind::requirements` Task/.test(bullets[0]) && /do not edit the requirement/.test(bullets[0]), bullets);
check('REQ-LIFE-12 an owner change is a requirements Task: back to draft, new record, on from approval', /change of the owner's requirement is a `kind::requirements` Task/.test(bullets[1] || '') && /returns the requirement to `draft`/.test(bullets[1] || '') && /new approval record/.test(bullets[1] || '') && /from step 4/.test(bullets[1] || ''), bullets);
check('REQ-LIFE-13 a stale pin is a Task in the implementing repository that reviews and then accepts', /pin that went stale/.test(bullets[2] || '') && /Task in that repository/.test(bullets[2] || '') && /reviews the implementation fact file against the changed requirement/.test(bullets[2] || '') && /changing the fact first/.test(bullets[2] || '') && /`accept`/.test(bullets[2] || '') && /debt line of `check`/.test(bullets[2] || '') && /implementation Task of the feature/.test(bullets[2] || ''), bullets);
check('REQ-LIFE-15 the Issue that holds a requirement change lists the changed IDs so its item_close enforces the stale pins', /same repository/.test(bullets[3] || '') && /Issue that holds the owner's change of a requirement lists the changed requirement IDs in its requirement field/.test(bullets[3] || '') && /`item_close` refuses while a pin the change made stale remains/.test(bullets[3] || '') && /already closed/.test(bullets[3] || '') && /implementation Task under that Issue/.test(bullets[3] || '') && /`accept` of a fact of it/.test(bullets[3] || ''), bullets);

// REQ-LIFE-14: the using section states the Tech-Writer's duties.
const closing = (using.match(/^\* \*\*Closing the Issue:\*\*[^\n]*/m) || [''])[0];
check('REQ-LIFE-14 the using section says item_close refuses until an implements line names the requirement and, with the package here, no pin of it is stale', /`item_close` on that Issue refuses until an `implements` line merged to the default branch names the requirement/.test(closing) && /and, when the package is in this repository, no `implements` pin of it is stale there/.test(closing), closing);
const duty = (using.match(/^\* \*\*The Tech-Writer's duties here:\*\*[^\n]*/m) || [''])[0];
check('REQ-LIFE-14 the using section has the Tech-Writer duties bullet', duty.length > 0, using);
check('REQ-LIFE-14 it writes an implements line in every new fact file with a req fact', /`implements:` line in every new fact file that holds a `req` fact/.test(duty), duty);
check('REQ-LIFE-14 it links a touched baseline file and removes the entry', /listed in the baseline, link the file and remove its entry/.test(duty), duty);
check('REQ-LIFE-14 it never edits a file of the package; a needed change is a request to the Architect', /never edit a file of the package/.test(duty) && /request to the Architect/.test(duty), duty);

if (fails.length) { console.error(fails.join('\n')); console.error(`FAILED: ${fails.length} case(s)`); process.exit(1); }
console.log('OK: requirements-lifecycle.test.sh -- the lifecycle section, its index row, the draft-requirements condition in stack/ui and the Tech-Writer duties (REQ-LIFE-1 .. REQ-LIFE-17, UI-DSG-13, UI-DSG-34)');
JS
