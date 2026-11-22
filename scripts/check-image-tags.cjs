#!/usr/bin/env node
/*
 * scripts/check-image-tags.cjs - fact TOOL-IMG-7: a tag of a tool image is never pushed again with other content, so a
 * change to the Dockerfile of an image must come with a new tag.
 *
 * Reads .gitlab/image-builds.yml (the build jobs of agent-core's images) in the working tree and in the base ref,
 * and fails when a Dockerfile differs from the base while the tag of its build job is the tag the base uses. It runs in
 * the merge request pipeline BEFORE the build jobs (they name it in `needs:`), so the push of a reused tag never happens.
 *
 * Accepted behaviour: a tag the base does not use (a new tag, or a new image) may be pushed again by the pipelines of the
 * merge request that introduces it. Only the default branch's tag is protected, because that is the one consumers and
 * this repository's own jobs pull.
 *
 * Usage: node scripts/check-image-tags.cjs [--base <ref>]     (default: origin/$CI_DEFAULT_BRANCH, else origin/master)
 * Exit: 0 and one OK line; 1 and one line per violation; 2 on a usage or git error.
 * Needs: node and git, run from the repository root with the base ref fetched and enough history for a three-dot diff.
 */
'use strict';

const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const FILE = '.gitlab/image-builds.yml';

function git(args) {
  const r = cp.spawnSync('git', args, { encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// {job: {dockerfile, tag}} of every build-image-* job in the text.
function parse(text) {
  const out = {};
  for (const m of text.matchAll(/^(build-image-[a-z-]+):\n((?:[ \t].*\n|\n)*)/gm)) {
    const dockerfile = /IMAGE_BUILD_DOCKERFILE:\s*"([^"]+)"/.exec(m[2]);
    const tag = /IMAGE_BUILD_TAG:\s*"([^"]+)"/.exec(m[2]);
    if (dockerfile && tag) out[m[1]] = { dockerfile: dockerfile[1], tag: tag[1] };
  }
  return out;
}

function main(argv) {
  let base = `origin/${process.env.CI_DEFAULT_BRANCH || 'master'}`;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base' && argv[i + 1]) base = argv[++i];
    else {
      process.stderr.write(`check-image-tags: unknown argument ${argv[i]}; usage: node scripts/check-image-tags.cjs [--base <ref>]\n`);
      return 2;
    }
  }
  if (!fs.existsSync(FILE)) {
    process.stderr.write(`check-image-tags: ${FILE} not found; run from the repository root\n`);
    return 2;
  }
  const mine = parse(fs.readFileSync(FILE, 'utf8'));
  const baseFile = git(['show', `${base}:${FILE}`]);
  // No such file on the base: no image is built there yet, so no tag of it is in use.
  const theirs = baseFile.status === 0 ? parse(baseFile.stdout) : {};
  const bad = [];
  for (const [job, { dockerfile, tag }] of Object.entries(mine)) {
    // A Dockerfile at the root is one file; an image directory holds its Dockerfile and anything it copies.
    const scopeOf = (file) => (path.posix.dirname(file) === '.' ? file : path.posix.dirname(file));
    const scope = scopeOf(dockerfile);
    let changed;
    if (theirs[job] && theirs[job].dockerfile !== dockerfile) {
      // The image directory moved (a Dockerfile that became a file of a layer, say): the path differs from the
      // base's but the image does not, so the content of the two directories is what decides, never the path.
      const before = git(['rev-parse', `${base}:${scopeOf(theirs[job].dockerfile)}`]);
      const after = git(['rev-parse', `HEAD:${scope}`]);
      changed = before.status !== 0 || after.status !== 0 || before.stdout !== after.stdout;
    } else {
      const diff = git(['diff', '--quiet', `${base}...HEAD`, '--', scope]);
      if (diff.status !== 0 && diff.status !== 1) {
        process.stderr.write(`check-image-tags: git diff ${base}...HEAD failed: ${diff.stderr.trim()}\n`);
        return 2;
      }
      changed = diff.status === 1;
    }
    if (changed && theirs[job] && theirs[job].tag === tag) {
      bad.push(`check-image-tags: ${job}: ${scope} differs from ${base} but the tag ${tag} is the one ${base} uses; bump the tag of the image and every reference to it (TOOL-IMG-7)`);
    }
  }
  if (bad.length > 0) {
    process.stderr.write(`${bad.join('\n')}\n`);
    return 1;
  }
  process.stdout.write(`check-image-tags: OK (${Object.keys(mine).length} images; every changed Dockerfile has a new tag against ${base})\n`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
