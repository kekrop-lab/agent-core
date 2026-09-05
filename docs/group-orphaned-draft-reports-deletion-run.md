# Group-wide orphaned-draft-report deletion — this run's own numbers (Task #512)

Record of the one time `tooling/delete-orphaned-draft-reports.cjs` was run, with `--write`, against the 24-Task list `tooling/measure-shadowed-report-notes.cjs` (Task #510) found group-wide: every Task carrying TWO `kekrop-task-report/1`-shaped notes — one genuine finalized report (`"draft": false`) plus one orphaned draft (`"draft": true`) left behind by an interrupted `report_open`. The user's decision (2026-09-05, the first half of the shadowed-note answer, on #510's own measurement): delete ONLY the orphaned draft on each of these 24 Tasks. The finalized report is never touched.

**The list was taken from a FRESH `measure-shadowed-report-notes.cjs` run** (`node tooling/measure-shadowed-report-notes.cjs --host http://localhost:8929 --group kekrop-lab`, 2026-09-05), never from Task #512's own description — it reproduced #510's own 24-Task list exactly: 8 in `kekrop-lab/dnd-helper/back/core`, 16 in `kekrop-lab/kekrop-framework/back/core`, every one still in the `exactly-one-finalized-note` shape (one finalized report, one orphaned draft, nothing else) and the cross-check (`closedAllDraftsCount`) still at zero.

## Method

1. Fresh sweep: `tooling/measure-shadowed-report-notes.cjs --host http://localhost:8929 --group kekrop-lab` — read-only, no write path at all. Confirmed the same 24 (project, iid) pairs and the same note ids #510 already recorded.
2. Every one of the 24 targets was re-verified LIVE, immediately before any write, against BOTH of its own two exact note ids (`tooling/delete-orphaned-draft-reports.cjs`'s own `TARGETS` table): the draft note must still exist and still parse as a `kekrop-task-report/1` fence with `"draft": true`, AND the finalized sibling note must still exist and still parse the same way with `"draft": false`. A single mismatch anywhere would have aborted the entire run before any delete — none occurred; all 24 verified clean.
3. **Transcribed below, verbatim, BEFORE deletion** — every draft note's own full raw body, id, author and timestamps (plus its finalized sibling's id and creation time) — the same discipline #509 applied to agent-core #278's own orphaned draft. Once a note is deleted this record is the only evidence it ever existed.
4. `--write` deleted one target's draft note at a time, in table order, and re-listed the Task's notes immediately after each delete to confirm: the draft note is genuinely gone AND the finalized sibling is still present and still parses as finalized — never a bare 2xx read as proof. A hard stop on the first mismatch would leave every prior deletion already verified and touch nothing further.
5. A second fresh `measure-shadowed-report-notes.cjs` run afterwards confirms the shadowed-note class is at zero group-wide.

Credentials: `architect.pat`, falling back to `agent.pat` — the identical resolution `delete-unrepairable-reports.cjs` (#509) already used; Task #491's coder.pat-first widening was deliberately never repeated. This run resolved `architect.pat`.

## Scope — 24 targets, 2 projects

| Project | Task | draft note (id, created) | finalized note (id, created) |
|---|---:|---|---|
| `kekrop-lab/dnd-helper/back/core` | #34 | 12385, 2026-08-20T09:03:22.095Z | 12767, 2026-08-20T13:31:56.692Z |
| `kekrop-lab/dnd-helper/back/core` | #49 | 13276, 2026-08-21T04:11:46.104Z | 13367, 2026-08-21T04:35:17.907Z |
| `kekrop-lab/dnd-helper/back/core` | #50 | 13374, 2026-08-21T04:36:31.029Z | 13426, 2026-08-21T04:55:49.701Z |
| `kekrop-lab/dnd-helper/back/core` | #51 | 13428, 2026-08-21T04:56:40.042Z | 13462, 2026-08-21T05:06:05.753Z |
| `kekrop-lab/dnd-helper/back/core` | #52 | 13277, 2026-08-21T04:11:46.710Z | 13370, 2026-08-21T04:35:18.212Z |
| `kekrop-lab/dnd-helper/back/core` | #54 | 13278, 2026-08-21T04:11:47.740Z | 13372, 2026-08-21T04:35:18.531Z |
| `kekrop-lab/dnd-helper/back/core` | #55 | 13375, 2026-08-21T04:42:42.714Z | 13410, 2026-08-21T04:51:01.249Z |
| `kekrop-lab/dnd-helper/back/core` | #56 | 13514, 2026-08-21T05:53:01.547Z | 13521, 2026-08-21T06:01:02.235Z |
| `kekrop-lab/kekrop-framework/back/core` | #157 | 1921, 2026-07-24T11:09:00.748Z | 1927, 2026-07-24T11:41:20.847Z |
| `kekrop-lab/kekrop-framework/back/core` | #238 | 9588, 2026-08-16T12:06:39.965Z | 9636, 2026-08-16T13:03:52.489Z |
| `kekrop-lab/kekrop-framework/back/core` | #241 | 9839, 2026-08-16T17:05:15.995Z | 9853, 2026-08-16T17:12:44.342Z |
| `kekrop-lab/kekrop-framework/back/core` | #242 | 9855, 2026-08-16T17:14:01.967Z | 9946, 2026-08-16T18:01:51.408Z |
| `kekrop-lab/kekrop-framework/back/core` | #243 | 9950, 2026-08-16T18:02:43.211Z | 10045, 2026-08-16T18:54:54.240Z |
| `kekrop-lab/kekrop-framework/back/core` | #244 | 10048, 2026-08-16T18:55:43.526Z | 10458, 2026-08-17T11:53:43.176Z |
| `kekrop-lab/kekrop-framework/back/core` | #246 | 9955, 2026-08-16T18:10:32.445Z | 10466, 2026-08-17T11:57:30.291Z |
| `kekrop-lab/kekrop-framework/back/core` | #247 | 9858, 2026-08-16T17:14:02.956Z | 9900, 2026-08-16T17:38:26.304Z |
| `kekrop-lab/kekrop-framework/back/core` | #248 | 10477, 2026-08-17T11:59:18.099Z | 10543, 2026-08-17T12:52:23.558Z |
| `kekrop-lab/kekrop-framework/back/core` | #253 | 9922, 2026-08-16T17:45:56.499Z | 9932, 2026-08-16T17:54:43.242Z |
| `kekrop-lab/kekrop-framework/back/core` | #262 | 11031, 2026-08-18T13:28:14.615Z | 11510, 2026-08-19T05:03:57.629Z |
| `kekrop-lab/kekrop-framework/back/core` | #266 | 11991, 2026-08-19T16:01:33.972Z | 12042, 2026-08-19T18:07:40.650Z |
| `kekrop-lab/kekrop-framework/back/core` | #277 | 11909, 2026-08-19T14:11:39.658Z | 11985, 2026-08-19T16:00:27.616Z |
| `kekrop-lab/kekrop-framework/back/core` | #278 | 11910, 2026-08-19T14:11:40.117Z | 11965, 2026-08-19T15:35:41.939Z |
| `kekrop-lab/kekrop-framework/back/core` | #280 | 12056, 2026-08-19T18:08:36.245Z | 12082, 2026-08-19T18:32:56.855Z |
| `kekrop-lab/kekrop-framework/back/core` | #281 | 12057, 2026-08-19T18:08:36.657Z | 12097, 2026-08-19T18:40:18.588Z |

## Pre-deletion transcript — every draft note, verbatim, full content

One entry per target, in the same order as the table above. `Raw body` is reproduced exactly as GitLab stored it (including its own internal fenced ```json block) — never reformatted, never summarized.

### `kekrop-lab/dnd-helper/back/core` #34 — note 12385

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-20T09:03:22.095Z`
* **Updated:** `2026-08-20T09:11:36.038Z`
* **Note id:** `12385` (`noteable_type: Issue`, `noteable_iid: 34`)
* **Finalized sibling:** note `12767`, created `2026-08-20T13:31:56.692Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #34, live `dispatches` recording per `.claude/task-close.md`.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 34, "issue": 4, "branch": "task/34-user-role-concept-package", "mr": null,
   "route": null,
   "timing": null,
   "dispatches": [
    {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
     "started": "2026-08-20T09:03:21Z", "ended": "2026-08-20T09:10:08Z", "tokens": 146098}
   ],
   "review": {"cap": 3, "rounds": []},
   "qa": {"cap": 3, "rounds": []},
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #49 — note 13276

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T04:11:46.104Z`
* **Updated:** `2026-08-21T04:28:51.424Z`
* **Note id:** `13276` (`noteable_type: Issue`, `noteable_iid: 49`)
* **Finalized sibling:** note `13367`, created `2026-08-21T04:35:17.907Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #49, branch `task/49-permission-api-package`. Dispatches are recorded live; the
  report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 49,
   "issue": 48,
   "branch": "task/49-permission-api-package",
   "mr": 58,
   "route": [
    "ready",
    "impl",
    "review",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "coder",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:11:45Z",
     "ended": "2026-08-21T04:16:03Z",
     "tokens": 111200
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:17:54Z",
     "ended": "2026-08-21T04:20:19Z",
     "tokens": 114760
    },
    {
     "seq": 3,
     "role": "coder",
     "kind": "rework",
     "model": "sonnet",
     "started": "2026-08-21T04:24:01Z",
     "ended": "2026-08-21T04:25:49Z",
     "tokens": 60143
    },
    {
     "seq": 4,
     "role": "reviewer",
     "kind": "rework",
     "model": "sonnet",
     "started": "2026-08-21T04:26:18Z",
     "ended": "2026-08-21T04:28:46Z",
     "tokens": 117420
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #50 — note 13374

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T04:36:31.029Z`
* **Updated:** `2026-08-21T04:55:24.835Z`
* **Note id:** `13374` (`noteable_type: Issue`, `noteable_iid: 50`)
* **Finalized sibling:** note `13426`, created `2026-08-21T04:55:49.701Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #50, branch `task/50-require-saved-internal`. Dispatches are
  recorded live; the report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 50,
   "issue": 48,
   "branch": "task/50-require-saved-internal",
   "mr": 60,
   "route": [
    "ready",
    "impl",
    "review",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "coder",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:36:30Z",
     "ended": "2026-08-21T04:44:57Z",
     "tokens": 154445
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:45:38Z",
     "ended": "2026-08-21T04:50:10Z",
     "tokens": 126578
    },
    {
     "seq": 3,
     "role": "coder",
     "kind": "rework",
     "model": "sonnet",
     "started": "2026-08-21T04:51:00Z",
     "ended": "2026-08-21T04:53:13Z",
     "tokens": 81715
    },
    {
     "seq": 4,
     "role": "reviewer",
     "kind": "rework",
     "model": "sonnet",
     "started": "2026-08-21T04:53:18Z",
     "ended": "2026-08-21T04:55:22Z",
     "tokens": 116819
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #51 — note 13428

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T04:56:40.042Z`
* **Updated:** `2026-08-21T05:05:30.882Z`
* **Note id:** `13428` (`noteable_type: Issue`, `noteable_iid: 51`)
* **Finalized sibling:** note `13462`, created `2026-08-21T05:06:05.753Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #51, branch `task/51-entity-constructors`. Dispatches are
  recorded live; the report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 51,
   "issue": 48,
   "branch": "task/51-entity-constructors",
   "mr": 61,
   "route": [
    "ready",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "coder",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:56:39Z",
     "ended": "2026-08-21T05:02:50Z",
     "tokens": 146174
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T05:03:08Z",
     "ended": "2026-08-21T05:05:26Z",
     "tokens": 94477
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #52 — note 13277

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T04:11:46.710Z`
* **Updated:** `2026-08-21T04:28:53.338Z`
* **Note id:** `13277` (`noteable_type: Issue`, `noteable_iid: 52`)
* **Finalized sibling:** note `13370`, created `2026-08-21T04:35:18.212Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #52, branch `task/52-user-module-oracle-list`. Dispatches are recorded live; the
  report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 52,
   "issue": 48,
   "branch": "task/52-user-module-oracle-list",
   "mr": 57,
   "route": [
    "ready",
    "impl",
    "review",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "tech-writer",
     "kind": "initial",
     "model": "haiku",
     "started": "2026-08-21T04:11:45Z",
     "ended": "2026-08-21T04:13:56Z",
     "tokens": 67433
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:17:54Z",
     "ended": "2026-08-21T04:23:18Z",
     "tokens": 128971
    },
    {
     "seq": 3,
     "role": "tech-writer",
     "kind": "rework",
     "model": "haiku",
     "started": "2026-08-21T04:24:01Z",
     "ended": "2026-08-21T04:25:07Z",
     "tokens": 44700
    },
    {
     "seq": 4,
     "role": "reviewer",
     "kind": "rework",
     "model": "sonnet",
     "started": "2026-08-21T04:26:18Z",
     "ended": "2026-08-21T04:28:46Z",
     "tokens": 118460
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #54 — note 13278

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T04:11:47.740Z`
* **Updated:** `2026-08-21T04:28:55.357Z`
* **Note id:** `13278` (`noteable_type: Issue`, `noteable_iid: 54`)
* **Finalized sibling:** note `13372`, created `2026-08-21T04:35:18.531Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #54, branch `task/54-root-readme`. Dispatches are recorded live; the
  report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 54,
   "issue": 53,
   "branch": "task/54-root-readme",
   "mr": 56,
   "route": [
    "ready",
    "impl",
    "review",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "tech-writer",
     "kind": "initial",
     "model": "haiku",
     "started": "2026-08-21T04:11:45Z",
     "ended": "2026-08-21T04:13:41Z",
     "tokens": 60070
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:17:54Z",
     "ended": "2026-08-21T04:21:06Z",
     "tokens": 109267
    },
    {
     "seq": 3,
     "role": "tech-writer",
     "kind": "rework",
     "model": "haiku",
     "started": "2026-08-21T04:24:01Z",
     "ended": "2026-08-21T04:25:46Z",
     "tokens": 50561
    },
    {
     "seq": 4,
     "role": "reviewer",
     "kind": "rework",
     "model": "sonnet",
     "started": "2026-08-21T04:26:18Z",
     "ended": "2026-08-21T04:28:30Z",
     "tokens": 109830
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #55 — note 13375

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T04:42:42.714Z`
* **Updated:** `2026-08-21T04:50:15.237Z`
* **Note id:** `13375` (`noteable_type: Issue`, `noteable_iid: 55`)
* **Finalized sibling:** note `13410`, created `2026-08-21T04:51:01.249Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #55, branch `task/55-user-status-package-doc`. Dispatches are
  recorded live; the report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 55,
   "issue": null,
   "branch": "task/55-user-status-package-doc",
   "mr": 59,
   "route": [
    "backlog",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "tech-writer",
     "kind": "initial",
     "model": "haiku",
     "started": "2026-08-21T04:42:42Z",
     "ended": "2026-08-21T04:44:49Z",
     "tokens": 51969
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T04:45:38Z",
     "ended": "2026-08-21T04:47:20Z",
     "tokens": 104762
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/dnd-helper/back/core` #56 — note 13514

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-21T05:53:01.547Z`
* **Updated:** `2026-08-21T06:00:39.032Z`
* **Note id:** `13514` (`noteable_type: Issue`, `noteable_iid: 56`)
* **Finalized sibling:** note `13521`, created `2026-08-21T06:01:02.235Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #56, branch `task/56-version-single-sourcing`. Dispatches are
  recorded live; the report is finalized at close.
  
  ```json
  {
   "schema": "kekrop-task-report/1",
   "draft": true,
   "task": 56,
   "issue": null,
   "branch": "task/56-version-single-sourcing",
   "mr": 62,
   "route": [
    "ready",
    "impl",
    "review"
   ],
   "timing": null,
   "dispatches": [
    {
     "seq": 1,
     "role": "devops",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T05:53:01Z",
     "ended": "2026-08-21T05:58:38Z",
     "tokens": 139012
    },
    {
     "seq": 2,
     "role": "reviewer",
     "kind": "initial",
     "model": "sonnet",
     "started": "2026-08-21T05:58:58Z",
     "ended": "2026-08-21T06:00:37Z",
     "tokens": 100089
    }
   ],
   "review": null,
   "qa": null,
   "pipelines": null,
   "code": null
  }
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #157 — note 1921

* **Author:** `root` (id 1)
* **Created:** `2026-07-24T11:09:00.748Z`
* **Updated:** `2026-07-24T11:13:03.908Z`
* **Note id:** `1921` (`noteable_type: Issue`, `noteable_iid: 157`)
* **Finalized sibling:** note `1927`, created `2026-07-24T11:41:20.847Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live dispatch log; finalized at close.
  
  ```json
  {
    "schema": "kekrop-task-report/1",
    "draft": true,
    "task": 157,
    "issue": 152,
    "branch": "task/157-db1-1-design-doc",
    "mr": 44,
    "route": [
      "planning",
      "impl",
      "review"
    ],
    "timing": null,
    "dispatches": [
      {
        "seq": 1,
        "role": "coder",
        "kind": "initial",
        "model": "sonnet",
        "started": "2026-07-24T11:09:00Z",
        "ended": "2026-07-24T11:13:02Z",
        "tokens": 94002
      },
      {
        "seq": 2,
        "role": "reviewer",
        "kind": "initial",
        "model": "opus",
        "started": "2026-07-24T11:13:02Z",
        "ended": null,
        "tokens": null
      }
    ],
    "review": null,
    "qa": null,
    "pipelines": null,
    "code": null
  }
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #238 — note 9588

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T12:06:39.965Z`
* **Updated:** `2026-08-16T12:13:37.031Z`
* **Note id:** `9588` (`noteable_type: Issue`, `noteable_iid: 238`)
* **Finalized sibling:** note `9636`, created `2026-08-16T13:03:52.489Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — Task #238, branch `task/238-purge-version-literals`, MR !128.
  Route: planning -> impl -> review. Dispatch 1: tech-writer (initial). Dispatch 2: reviewer (initial), started 2026-08-16T12:13:35Z.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 238, "issue": 237, "branch": "task/238-purge-version-literals", "mr": 128,
   "route": ["planning", "impl", "review"],
   "timing": {"created": "2026-08-16T11:21:04.091Z", "closed": null, "stage_seconds": null,
              "awaiting_answer": null},
   "dispatches": [
     {"seq": 1, "role": "tech-writer", "kind": "initial", "model": "haiku",
      "started": "2026-08-16T13:35:00Z", "ended": "2026-08-16T13:41:00Z", "tokens": 93374},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "opus",
      "started": "2026-08-16T12:13:35Z", "ended": null, "tokens": null}
   ],
   "review": {"cap": 3, "rounds": []},
   "qa": null,
   "pipelines": null,
   "code": null}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #241 — note 9839

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T17:05:15.995Z`
* **Updated:** `2026-08-16T17:07:37.677Z`
* **Note id:** `9839` (`noteable_type: Issue`, `noteable_iid: 241`)
* **Finalized sibling:** note `9853`, created `2026-08-16T17:12:44.342Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — dispatch 1: tech-writer (initial), dispatch 2: reviewer (initial).
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 241, "issue": 235, "branch": "task/241-reopen-database-quad", "mr": 132,
   "route": ["ready", "impl", "review"],
   "dispatches": [
     {"seq": 1, "role": "tech-writer", "kind": "initial", "model": "haiku",
      "started": "2026-08-16", "ended": "2026-08-16", "tokens": 96119},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "opus",
      "started": "2026-08-16", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #242 — note 9855

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T17:14:01.967Z`
* **Updated:** `2026-08-16T17:14:01.967Z`
* **Note id:** `9855` (`noteable_type: Issue`, `noteable_iid: 242`)
* **Finalized sibling:** note `9946`, created `2026-08-16T18:01:51.408Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — dispatch 1: coder, initial, `status::impl`.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 242, "issue": 235, "branch": "task/242-hook-annotations-api", "mr": 133,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #243 — note 9950

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T18:02:43.211Z`
* **Updated:** `2026-08-16T18:02:43.211Z`
* **Note id:** `9950` (`noteable_type: Issue`, `noteable_iid: 243`)
* **Finalized sibling:** note `10045`, created `2026-08-16T18:54:54.240Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — dispatch 1: coder, initial, `status::impl`.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 243, "issue": 235, "branch": "task/243-hook-runtime-seam", "mr": 136,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #244 — note 10048

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T18:55:43.526Z`
* **Updated:** `2026-08-17T11:48:22.177Z`
* **Note id:** `10048` (`noteable_type: Issue`, `noteable_iid: 244`)
* **Finalized sibling:** note `10458`, created `2026-08-17T11:53:43.176Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** - dispatch 1: coder, initial, `status::impl`; dispatch 2: reviewer, initial, `status::review` (approved, no findings); dispatch 3: coder, rework, `status::impl` - Qodana cleanup of this Task's own new test files (18 findings, pipeline 1800 / job 4649) plus a merge of the moved `master`; dispatch 4: qa, initial, `status::verify`.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 244, "issue": 235, "branch": "task/244-hook-codegen", "mr": 138,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "sonnet",
      "started": "2026-08-17", "ended": "2026-08-17", "tokens": 172651},
     {"seq": 3, "role": "coder", "kind": "rework", "model": "sonnet",
      "started": "2026-08-17", "ended": "2026-08-17", "tokens": 111010},
     {"seq": 4, "role": "qa", "kind": "initial", "model": "sonnet",
      "started": "2026-08-17", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #246 — note 9955

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T18:10:32.445Z`
* **Updated:** `2026-08-17T11:35:19.411Z`
* **Note id:** `9955` (`noteable_type: Issue`, `noteable_iid: 246`)
* **Finalized sibling:** note `10466`, created `2026-08-17T11:57:30.291Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** - dispatch 1: coder, initial, `status::impl`. Parked at `status::awaiting-answer` before this dispatch (note 9912) and released by the user answer (note 9954).
  
  Dispatches 2-4 were made by the orchestration session that died in the 2026-08-16 machine crash and were never appended live; they are reconstructed here from tracker evidence (MR !137 thread authorship and timestamps) - `tokens` and `ended` are honestly `null`, not estimated. Dispatch 5 is the resumed verify pass under the `/release-turnkey v0.11.0` run.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 246, "issue": 236, "branch": "task/246-column-seed-schema-ops", "mr": 137,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null},
     {"seq": 3, "role": "qa", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null},
     {"seq": 4, "role": "qa", "kind": "rework", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null},
     {"seq": 5, "role": "qa", "kind": "rework", "model": "sonnet",
      "started": "2026-08-17", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #247 — note 9858

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T17:14:02.956Z`
* **Updated:** `2026-08-16T17:22:37.245Z`
* **Note id:** `9858` (`noteable_type: Issue`, `noteable_iid: 247`)
* **Finalized sibling:** note `9900`, created `2026-08-16T17:38:26.304Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — dispatch 3: coder (rework r1).
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 247, "issue": 236, "branch": "task/247-optimistic-lock-exception", "mr": 134,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": "2026-08-16", "tokens": 116014},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "opus",
      "started": "2026-08-16", "ended": "2026-08-16", "tokens": 125526},
     {"seq": 3, "role": "coder", "kind": "rework", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #248 — note 10477

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-17T11:59:18.099Z`
* **Updated:** `2026-08-17T12:15:19.994Z`
* **Note id:** `10477` (`noteable_type: Issue`, `noteable_iid: 248`)
* **Finalized sibling:** note `10543`, created `2026-08-17T12:52:23.558Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** - dispatch 1: coder, initial, `status::impl`; dispatch 2: reviewer, initial, `status::review`. Follow-up #255 created from this Task's run (implicit-`version` logical column-name collision, noticed while implementing).
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 248, "issue": 236, "branch": "task/248-implicit-version-column", "mr": 142,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
      "started": "2026-08-17", "ended": "2026-08-17", "tokens": 329569},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "sonnet",
      "started": "2026-08-17", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #253 — note 9922

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-16T17:45:56.499Z`
* **Updated:** `2026-08-16T17:45:56.499Z`
* **Note id:** `9922` (`noteable_type: Issue`, `noteable_iid: 253`)
* **Finalized sibling:** note `9932`, created `2026-08-16T17:54:43.242Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — dispatch 1: devops, initial, `status::impl`.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 253, "issue": 252, "branch": "task/253-qodana-linter-key", "mr": 135,
   "route": ["ready", "impl", "review"],
   "dispatches": [
     {"seq": 1, "role": "devops", "kind": "initial", "model": "sonnet",
      "started": "2026-08-16", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #262 — note 11031

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-18T13:28:14.615Z`
* **Updated:** `2026-08-18T13:28:14.615Z`
* **Note id:** `11031` (`noteable_type: Issue`, `noteable_iid: 262`)
* **Finalized sibling:** note `11510`, created `2026-08-19T05:03:57.629Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live, appended at every dispatch; finalized at close.
  
  ```json
  {
    "schema": "kekrop-task-report/1",
    "task": 262, "issue": 258, "branch": "task/262-inherit-attributes", "mr": null,
    "route": ["ready", "impl", "review", "verify"],
    "draft": true,
    "timing": {"created": "2026-08-18T12:19:44Z", "closed": null,
               "stage_seconds": {}, "awaiting_answer": {"parks": 0, "seconds": 0}},
    "dispatches": [
      {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
       "started": "2026-08-18T13:30:00Z", "ended": null, "tokens": null}
    ],
    "review": {"cap": 3, "rounds": []},
    "qa": {"cap": 3, "rounds": []},
    "pipelines": [],
    "code": {}
  }
  ```
  
  Run note: dispatched in an isolated git worktree (`kekrop-wt/262`), branch cut from `master` at
  `b47c584` so it already carries #259 and #261.
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #266 — note 11991

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-19T16:01:33.972Z`
* **Updated:** `2026-08-19T16:01:33.972Z`
* **Note id:** `11991` (`noteable_type: Issue`, `noteable_iid: 266`)
* **Finalized sibling:** note `12042`, created `2026-08-19T18:07:40.650Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live, appended at every dispatch; finalized at close.
  
  Routing decision: a freeze-checkpoint chore, so the route is `impl` (tech-writer javadoc pass, then the
  expensive leg run locally and any fixes it forces) → `review` (the correctness-only pass that is the
  evidence the residual is Bucket B). The freeze decision itself is the user's and is surfaced separately.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 266, "issue": 258, "branch": "task/266-refreeze-database-quad-engine", "mr": 170,
   "route": ["ready", "impl", "review"],
   "dispatches": [
     {"seq": 1, "role": "tech-writer", "kind": "initial", "model": "haiku", "started": "2026-08-19T16:20:00Z", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #277 — note 11909

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-19T14:11:39.658Z`
* **Updated:** `2026-08-19T15:47:57.350Z`
* **Note id:** `11909` (`noteable_type: Issue`, `noteable_iid: 277`)
* **Finalized sibling:** note `11985`, created `2026-08-19T16:00:27.616Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live, appended at every dispatch; finalized at close.
  
  Routing decision: the deliverable is the standing e2e oracle itself, so the Task is routed `tests` (QA
  authors the entity and the IT) → `review`, with no separate QA verify pass over QA's own work.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 277, "issue": 272, "branch": "task/277-e2e-framework-timestamps", "mr": 168,
   "route": ["ready", "tests", "awaiting-answer", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "qa", "kind": "initial", "model": "sonnet", "started": "2026-08-19T14:11:37Z", "ended": "2026-08-19T14:21:00Z", "tokens": null},
     {"seq": 2, "role": "coder", "kind": "initial", "model": "sonnet", "started": "2026-08-19T15:50:00Z", "ended": null, "tokens": null, "note": "authorized second-module fix (option A) after the park", "ended": "2026-08-19T15:58:00Z", "tokens": 132040},
     {"seq": 3, "role": "reviewer", "kind": "initial", "model": "opus", "started": "2026-08-19T16:00:00Z", "ended": "2026-08-19T16:03:00Z", "tokens": 151977},
     {"seq": 4, "role": "qa", "kind": "reverify", "round": 1, "model": "sonnet", "started": "2026-08-19T16:05:00Z", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #278 — note 11910

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-19T14:11:40.117Z`
* **Updated:** `2026-08-19T15:30:43.497Z`
* **Note id:** `11910` (`noteable_type: Issue`, `noteable_iid: 278`)
* **Finalized sibling:** note `11965`, created `2026-08-19T15:35:41.939Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live, appended at every dispatch; finalized at close.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 278, "issue": 272, "branch": "task/278-tablesuperclass-timestamp-flags", "mr": 169,
   "route": ["ready", "impl", "review", "verify"],
   "dispatches": [
     {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet", "started": "2026-08-19T14:11:37Z", "ended": "2026-08-19T14:26:00Z", "tokens": null},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "opus", "started": "2026-08-19T14:27:00Z", "ended": "2026-08-19T14:40:00Z", "tokens": null},
     {"seq": 3, "role": "tech-writer", "kind": "rework", "round": 1, "model": "haiku", "started": "2026-08-19T14:41:00Z", "ended": "2026-08-19T14:51:00Z", "tokens": null},
     {"seq": 4, "role": "reviewer", "kind": "rework", "round": 1, "model": "opus", "started": "2026-08-19T14:51:30Z", "ended": "2026-08-19T14:53:11Z", "tokens": null},
     {"seq": 5, "role": "qa", "kind": "initial", "model": "sonnet", "started": "2026-08-19T14:55:00Z", "ended": null, "note": "first attempt died with the host machine; uncommitted probes discarded, re-dispatched", "ended": "2026-08-19T15:12:00Z", "tokens": 169683},
     {"seq": 6, "role": "coder", "kind": "rework", "round": 1, "model": "sonnet", "started": "2026-08-19T15:14:00Z", "ended": "2026-08-19T15:24:00Z", "tokens": 188636},
     {"seq": 7, "role": "qa", "kind": "reverify", "round": 1, "model": "sonnet", "started": "2026-08-19T15:26:00Z", "ended": "2026-08-19T15:29:00Z", "tokens": 104842},
     {"seq": 8, "role": "reviewer", "kind": "rework", "round": 2, "model": "opus", "started": "2026-08-19T15:31:00Z", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #280 — note 12056

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-19T18:08:36.245Z`
* **Updated:** `2026-08-19T18:08:36.245Z`
* **Note id:** `12056` (`noteable_type: Issue`, `noteable_iid: 280`)
* **Finalized sibling:** note `12082`, created `2026-08-19T18:32:56.855Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live, appended at every dispatch; finalized at close.
  
  Routing decision: the deliverable is the e2e case itself, so the Task is routed `tests` (QA authors the
  rig module and the IT) → `review`, with no separate QA verify pass over QA's own work — the same routing
  #277 and #264 used for their oracles.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 280, "issue": 279, "branch": "task/280-e2e-cross-module-timestamps", "mr": 171,
   "route": ["ready", "tests", "review"],
   "dispatches": [
     {"seq": 1, "role": "qa", "kind": "initial", "model": "sonnet", "started": "2026-08-19T18:25:00Z", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

### `kekrop-lab/kekrop-framework/back/core` #281 — note 12057

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-19T18:08:36.657Z`
* **Updated:** `2026-08-19T18:16:56.542Z`
* **Note id:** `12057` (`noteable_type: Issue`, `noteable_iid: 281`)
* **Finalized sibling:** note `12097`, created `2026-08-19T18:40:18.588Z` — untouched by this run
* **Raw body** (verbatim):

  ~~~
  **Execution report (draft)** — live, appended at every dispatch; finalized at close.
  
  Routing decision: documentation only, so the Task is routed `impl` (tech-writer) → `review`, with no QA
  verify pass — there is no behaviour to test, and the build/`instructions-drift` legs are the only
  mechanical oracle that applies.
  
  ```json
  {"schema": "kekrop-task-report/1", "draft": true,
   "task": 281, "issue": 279, "branch": "task/281-split-handler-module-doc", "mr": 172,
   "route": ["ready", "impl", "review"],
   "dispatches": [
     {"seq": 1, "role": "tech-writer", "kind": "initial", "model": "haiku", "started": "2026-08-19T18:25:00Z", "ended": "2026-08-19T18:33:00Z", "tokens": 120263},
     {"seq": 2, "role": "reviewer", "kind": "initial", "model": "opus", "started": "2026-08-19T18:35:00Z", "ended": null, "tokens": null}
   ]}
  ```
  ~~~

## Result — all 24 deleted and verified, zero left unattempted

`--write` deleted every one of the 24 draft notes above, one at a time, in the table's own order.
Each delete was immediately followed by a re-list of the same Task's notes, confirming: the draft note
itself is gone, AND the finalized sibling note is still present and still parses as
`kekrop-task-report/1` with `"draft": false` — never a bare 2xx read as proof. No hard stop occurred;
every target succeeded on the first attempt.

| Project | Task | draft note id (deleted) |
|---|---:|---:|
| `kekrop-lab/dnd-helper/back/core` | #34 | 12385 |
| `kekrop-lab/dnd-helper/back/core` | #49 | 13276 |
| `kekrop-lab/dnd-helper/back/core` | #50 | 13374 |
| `kekrop-lab/dnd-helper/back/core` | #51 | 13428 |
| `kekrop-lab/dnd-helper/back/core` | #52 | 13277 |
| `kekrop-lab/dnd-helper/back/core` | #54 | 13278 |
| `kekrop-lab/dnd-helper/back/core` | #55 | 13375 |
| `kekrop-lab/dnd-helper/back/core` | #56 | 13514 |
| `kekrop-lab/kekrop-framework/back/core` | #157 | 1921 |
| `kekrop-lab/kekrop-framework/back/core` | #238 | 9588 |
| `kekrop-lab/kekrop-framework/back/core` | #241 | 9839 |
| `kekrop-lab/kekrop-framework/back/core` | #242 | 9855 |
| `kekrop-lab/kekrop-framework/back/core` | #243 | 9950 |
| `kekrop-lab/kekrop-framework/back/core` | #244 | 10048 |
| `kekrop-lab/kekrop-framework/back/core` | #246 | 9955 |
| `kekrop-lab/kekrop-framework/back/core` | #247 | 9858 |
| `kekrop-lab/kekrop-framework/back/core` | #248 | 10477 |
| `kekrop-lab/kekrop-framework/back/core` | #253 | 9922 |
| `kekrop-lab/kekrop-framework/back/core` | #262 | 11031 |
| `kekrop-lab/kekrop-framework/back/core` | #266 | 11991 |
| `kekrop-lab/kekrop-framework/back/core` | #277 | 11909 |
| `kekrop-lab/kekrop-framework/back/core` | #278 | 11910 |
| `kekrop-lab/kekrop-framework/back/core` | #280 | 12056 |
| `kekrop-lab/kekrop-framework/back/core` | #281 | 12057 |

No finalized report anywhere was touched — every one of the 24 finalized-sibling note ids named in the
table above was re-verified present and still `"draft": false` immediately after its own Task's draft
delete.

## Confirmation — a fresh sweep afterwards reports zero shadowed Tasks group-wide

`node tooling/measure-shadowed-report-notes.cjs --host http://localhost:8929 --group kekrop-lab`, run
again after the write pass above:

```
PROJECT kekrop-lab/infra: tasks_seen=17 tasks_with_report_note=14 shadowed=0
PROJECT kekrop-lab/dashboards/dashboard: tasks_seen=72 tasks_with_report_note=65 shadowed=0
PROJECT kekrop-lab/agent-core/instructions: tasks_seen=433 tasks_with_report_note=408 shadowed=0
PROJECT kekrop-lab/dnd-helper/back/core: tasks_seen=55 tasks_with_report_note=49 shadowed=0
PROJECT kekrop-lab/kekrop-framework/back/core: tasks_seen=224 tasks_with_report_note=113 shadowed=0
TABLE total_tasks_seen=801 total_tasks_with_report_note=649 total_shadowed=0
CROSS_CHECK closed_all_drafts_would_flip_verdict=0
```

**Zero shadowed Tasks group-wide** — the class this Task exists to clear up is at zero. `tasks_seen`/
`tasks_with_report_note` totals are unchanged from the pre-deletion run (801 / 649), as expected: deleting
a note that was never counted as "the" report for its Task (the ordinary inventory's own candidate filter
always found the finalized one) removes zero from either total.

## What is deliberately NOT done here

The second half of the user's 2026-09-05 decision — making the MCP server delete an existing draft as
soon as a non-draft report appears, so orphans stop being created at all — is its own Task and is out of
scope here, per Task #512's own instruction. `tooling/measure-shadowed-report-notes.cjs` itself is kept,
unchanged, as the read-only oracle that decision's own Task will re-run against.

`tooling/delete-orphaned-draft-reports.cjs`, the one-off script this run used, is deleted again in a
later commit on this same branch — it is not a permanent tool, per Task #512's own "Write channel"
instruction.

