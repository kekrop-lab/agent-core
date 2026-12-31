#!/bin/sh
# Fetches the parsers and corpora of agent-core-own-parsers into /opt/parity, at their pinned versions; the Dockerfile beside it
# names the licences. A changed pin is a changed file here, so it raises the tag of the image (TOOL-IMG-7).
set -eu
# package <name> <version> <sha256 of the tarball>
package() {
  # The file of a scoped package is named without its scope.
  wget -q -O /tmp/package.tgz "https://registry.npmjs.org/$1/-/${1##*/}-$2.tgz"
  echo "$3  /tmp/package.tgz" | sha256sum -c -
  mkdir -p "/opt/parity/node_modules/$1"
  tar -xzf /tmp/package.tgz -C "/opt/parity/node_modules/$1" --strip-components=1
}
# corpus <name> <url> <commit> <sha256 of the files> <folder>...
corpus() {
  name="$1"; url="$2"; commit="$3"; want="$4"; shift 4
  git init -q "/tmp/$name"
  cd "/tmp/$name"
  git remote add origin "$url"
  # The cone mode of sparse-checkout keeps the files of the root beside the folders, the licence among them.
  git sparse-checkout set "$@"
  git fetch -q --depth 1 --filter=blob:none origin "$commit"
  git -c advice.detachedHead=false checkout -q FETCH_HEAD
  test "$(git rev-parse HEAD)" = "$commit"
  have="$(find "$@" -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)"
  [ "$have" = "$want" ] || { echo "ERROR: the files of $name have sha256 $have, not $want" >&2; exit 1; }
  mkdir -p "/opt/parity/$name"
  # The folders keep their paths.
  tar -cf - "$@" | tar -xf - -C "/opt/parity/$name"
  for f in LICENSE* ThirdPartyNotice*; do [ ! -f "$f" ] || cp "$f" "/opt/parity/$name/"; done
  cd /
}
package typescript 5.9.3 10e108c9cf7d5f2879053dff18515fb405abf2ccef63eaaf017d9c571687a1d3
package sass 2.3.0 900582d0dad6b9c2e0fa748613020cb116d049ea62ff609c3b2d4699432147e9
package immutable 5.2.1 44be721297099bed852e685941658a3f270830f1fbd3c5f51c33fee1dcd935c9
# The tests of the language service (tests/cases/fourslash) are no input of the comparison: they hold the marks of an editor.
package esbuild 0.28.2 e045f94c235c7adc50e77ba2a579c7bec41b496b6b47c3a7845f7c1e19959a88
package @esbuild/linux-x64 0.28.2 9573bb2233aab0f9ea7647d5cca9726113cc1768de61d66b17267f4db84488f6
corpus typescript https://github.com/microsoft/TypeScript c63de15a992d37f0d6cec03ac7631872838602cb 4a874a2ce9bfd954b98902738929bcb6694e3068be92a75ba3d950824a90ba84 \
  src tests/cases/compiler tests/cases/conformance tests/cases/project tests/cases/projects tests/cases/transpile tests/cases/unittests
corpus esbuild https://github.com/evanw/esbuild 609683d892977362a0f99026cb74b96263d728a9 0a61581ef8e53e640669d672e0612c5839dd419586b8a276d3a5b36b6bed8121 \
  internal/bundler_tests
corpus jest https://github.com/jestjs/jest a383155cd5af4539b3c447cfa7184462ee32f418 33da9b0593817b57b2908d9a829eb24390410cd625aecae1b054e1f3c33d9557 \
  e2e packages
corpus sass-spec https://github.com/sass/sass-spec 281a59e76822af1a79883e060eeebbe56d91afdb 3d182fab011aa25971d0ad5553a5fe15a022ae9499d598a742972f281e35cb92 spec
