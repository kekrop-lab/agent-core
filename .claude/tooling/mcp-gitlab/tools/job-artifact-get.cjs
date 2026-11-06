// VENDORED from agent-core@v2.20.6 — do not edit here; open a task in agent-core
/*
 * tools/job-artifact-get.cjs — downloads one CI job's artifact (one file, or
 * the whole archive unpacked) to temp_md/artifacts/<jobId>/ of the server's
 * launch directory and returns only local paths and byte sizes (Task #917,
 * child of Issue #914: no tool read a job's artifacts, and the fence blocks
 * glab/curl). Read-only toward GitLab; the only thing it writes is local
 * files under temp_md/artifacts/, which is git-ignored so a worktree holding
 * them still removes cleanly.
 *
 * File content is never returned: an agent reads the file with its own
 * tools, and a large report never lands in the transcript. The zip reader,
 * the zip-slip rules, the inflated-size cap and the retention sweep live in
 * tools/lib/artifact-zip.cjs.
 *
 * HOW A REFUSAL CAUSE IS TOLD APART: GitLab answers 404 for a missing job,
 * for a job without artifacts, for expired artifacts and for a path that is
 * not in the archive, with the same body. So the job itself is read first
 * (GET .../jobs/:id): 404 there is "job not found"; the job's own
 * artifacts_file / artifacts_expire_at fields then say "no artifacts" or
 * "expired"; only then does a 404 on the download itself mean "not in the
 * archive".
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const ctxLib = require('../context.cjs');
const zip = require('./lib/artifact-zip.cjs');

// Syscalls this tool issues itself: only an error from one of them is a local write failure (a socket error is not).
const FS_SYSCALLS = new Set(['mkdir', 'rename', 'open', 'unlink', 'rmdir', 'lstat', 'stat', 'mkdtemp', 'utime', 'write', 'close']);

function refusal(rule, detail) {
  return ctxLib.refusedResult(`${rule}: ${detail}`, { rule });
}

function hasArchive(job) {
  if (job.artifacts_file && typeof job.artifacts_file === 'object') return true;
  return Array.isArray(job.artifacts) && job.artifacts.some((a) => a && a.file_type === 'archive');
}

module.exports = {
  name: 'job_artifact_get',
  description:
    'Downloads one artifact file (with "path") or the whole unpacked archive of a CI job to temp_md/artifacts/<jobId>/ and returns local paths and byte sizes, never content.',
  inputSchema: {
    type: 'object',
    properties: {
      jobId: { type: 'integer', description: 'Numeric job id on this project.' },
      path: { type: 'string', description: 'Optional artifact path inside the archive; omit to download and unpack the whole archive.' },
    },
    required: ['jobId'],
    additionalProperties: false,
  },
  async handler(args) {
    // Retention sweep first, before anything else, including argument checks (a refused call still tidies).
    const artifactsRoot = path.resolve(process.cwd(), 'temp_md', 'artifacts');
    const retention = zip.pruneOldJobDirs(artifactsRoot, Date.now());

    const jobId = args && args.jobId;
    if (!Number.isSafeInteger(jobId) || jobId <= 0) {
      return ctxLib.refusedResult('job_artifact_get requires a positive integer "jobId"');
    }
    const wantPath = args.path;
    if (wantPath !== undefined && (typeof wantPath !== 'string' || wantPath === '')) {
      return ctxLib.refusedResult('job_artifact_get "path", when given, must be a non-empty string');
    }
    const dest = path.join(artifactsRoot, String(jobId));
    let rel;
    let fileTarget;
    if (wantPath !== undefined) {
      try {
        rel = zip.safeRelativePath(wantPath, 'path');
        if (rel === '') throw new zip.ArtifactRefusal('unsafe-entry-path', `path ${JSON.stringify(wantPath)} names no file`);
        fileTarget = zip.resolveInside(dest, rel, 'path');
        zip.checkTargetFree(fileTarget, 'path');
      } catch (e) {
        if (e instanceof zip.ArtifactRefusal) return refusal(e.rule, e.message);
        throw e;
      }
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const job = await ctxLib.probeStatus(
        async () => (await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/jobs/${jobId}`) })).json,
        404,
        null,
      );
      if (!job || typeof job !== 'object') {
        return refusal('job-not-found', `job ${jobId} does not exist on the pinned project`);
      }
      const expireAt = job.artifacts_expire_at ? Date.parse(job.artifacts_expire_at) : NaN;
      if (!Number.isNaN(expireAt) && expireAt <= Date.now()) {
        return refusal('artifacts-expired', `the artifacts of job ${jobId} expired at ${job.artifacts_expire_at}`);
      }
      if (!hasArchive(job)) {
        return refusal('no-artifacts', `job ${jobId} has no artifacts archive`);
      }

      const createdDirs = [];
      const note = (top) => {
        if (top) createdDirs.push(top);
      };
      const cleanup = () => {
        for (const dir of createdDirs) fs.rmSync(dir, { recursive: true, force: true });
      };
      let files;
      let part = null;
      try {
        if (fileTarget) {
          note(zip.mkdirTracked(path.dirname(fileTarget)));
          part = zip.partName(fileTarget);
          const encoded = rel.split('/').map(encodeURIComponent).join('/');
          const res = await client.download({
            path: ctxLib.projectPath(projectId, `/jobs/${jobId}/artifacts/${encoded}`),
            destFile: part,
          });
          if (res.statusCode === 404) {
            cleanup();
            return refusal('path-not-in-archive', `${JSON.stringify(wantPath)} is not in the artifacts of job ${jobId}`);
          }
          if (res.statusCode < 200 || res.statusCode >= 300) {
            cleanup();
            return refusal('download-failed', `GitLab answered HTTP ${res.statusCode} for the artifact${res.text ? `: ${res.text}` : ''}`);
          }
          fs.renameSync(part, fileTarget);
          files = [{ path: fileTarget, bytes: res.bytes }];
        } else {
          const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'job-artifact-'));
          try {
            const zipFile = path.join(scratch, 'artifacts.zip');
            const res = await client.download({
              path: ctxLib.projectPath(projectId, `/jobs/${jobId}/artifacts`),
              destFile: zipFile,
            });
            if (res.statusCode < 200 || res.statusCode >= 300) {
              return refusal('download-failed', `GitLab answered HTTP ${res.statusCode} for the artifacts archive${res.text ? `: ${res.text}` : ''}`);
            }
            files = await zip.extractZip(zipFile, dest);
          } finally {
            fs.rmSync(scratch, { recursive: true, force: true });
          }
        }
      } catch (e) {
        if (part) fs.rmSync(part, { force: true });
        cleanup();
        if (e instanceof zip.ArtifactRefusal) return refusal(e.rule, e.message);
        // A file-system failure (permissions, a file where a directory must go) is a refusal naming its cause, not a transport error.
        if (e && typeof e.code === 'string' && FS_SYSCALLS.has(e.syscall)) {
          return refusal('write-failed', `${e.code} while writing under temp_md/artifacts/${jobId}/ (${e.syscall})`);
        }
        throw e;
      }

      // Stamp the job directory so the 7-day sweep measures from this write, not from the last time its direct children changed.
      const now = new Date();
      fs.mkdirSync(dest, { recursive: true });
      fs.utimesSync(dest, now, now);
      return ctxLib.textResult({
        jobId,
        mode: fileTarget ? 'file' : 'archive',
        destination: dest,
        files,
        totalBytes: files.reduce((n, f) => n + f.bytes, 0),
        retention,
      });
    });
  },
};
