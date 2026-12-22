#!/bin/sh
# angular-storybook-build.sh — the Angular value of the Storybook build command (fact UI-ANG-37). The
# screenshot jobs of stack/ui-web run it in place of `npx storybook build` as layer.json of this layer
# declares it (`storybookBuild`) and the consumer set no UI_WEB_STORYBOOK_BUILD of its own (the resolution is UI-WEB-33).
#
# Reads angular.json in the working directory, finds the projects that have the target build-storybook and,
# when exactly one has it, runs `npx ng run <project>:build-storybook`: Storybook is built by the Angular
# builder @storybook/angular:build-storybook (template: ../templates/storybook-target.json).
# Exit 2, with the cause on stderr: angular.json is absent or not valid JSON, no project or more than one project has the target
# (the message lists them), or the outputDir option of the target is set to another value than storybook-static (the
# directory the screenshot jobs read; an absent option is the builder default and passes). Otherwise the exit status of `ng run`.
#
# POSIX sh plus Node (angular.json is JSON); no variable is read and no project name is needed.
set -eu

if [ ! -f angular.json ]; then
  echo "angular-storybook-build: angular.json not found in $(pwd); run from the Angular workspace root" >&2
  exit 2
fi

# The one project name on stdout, or the cause on stderr and exit 2. Node reads the file so a project name
# is never split by the shell; "architect" is the key of angular.json, "targets" the alias the CLI accepts.
PROJECT="$(node -e '
const fail = (m) => { process.stderr.write("angular-storybook-build: " + m + "\n"); process.exit(2); };
// The Angular CLI tolerates comments in angular.json, JSON.parse does not: name the cause instead of a stack trace.
let cfg;
try { cfg = JSON.parse(require("fs").readFileSync("angular.json", "utf8")); } catch (e) { fail("angular.json is not valid JSON (" + e.message + "); remove comments and trailing commas"); }
const targetOf = (p) => ((p && (p.architect || p.targets)) || {})["build-storybook"];
const names = Object.keys(cfg.projects || {}).filter((n) => targetOf(cfg.projects[n]));
if (names.length === 0) fail("no project in angular.json has the target build-storybook; copy stack/angular/templates/storybook-target.json into the architect section of the application project");
if (names.length > 1) fail("more than one project in angular.json has the target build-storybook (" + names.join(", ") + "); keep it on the one application project");
// An absent outputDir is the builder default, storybook-static; only another set value is refused.
const out = (targetOf(cfg.projects[names[0]]).options || {}).outputDir ?? "storybook-static";
if (out !== "storybook-static") fail("the outputDir of " + names[0] + ":build-storybook is " + JSON.stringify(out) + ", it must be \"storybook-static\" (the directory the screenshot jobs read)");
process.stdout.write(names[0]);
')"

exec npx ng run "$PROJECT:build-storybook"
