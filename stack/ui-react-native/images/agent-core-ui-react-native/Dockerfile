# agent-core-ui-react-native — the image of every job of stack/ui-react-native (docs/tooling/ci-images.md, TOOL-IMG-4).
#
# Built by the pipeline of the project that runs it, with the template `.container-image-build` of core (this
# repository: job `build-image-ui-react-native`), and
# pushed to that project's Container Registry. The tag is `v<Playwright version>-<N>` and is raised, together
# with every reference, by any change to this file (TOOL-IMG-7); a pushed tag is never pushed again with other
# content.
#
# Every version below repeats the table of stack/ui-react-native/README.md, the one place a version is stated; a
# test keeps them equal. The base is the official Playwright image of the same Playwright version, so the browser
# build that version needs is already in it; that image ships Node of the table's version, git and curl.
# Storybook and react-native-web are NOT here: they are dependencies of the consumer's project (UI-RN-50).
FROM mcr.microsoft.com/playwright:v1.64.1-noble

# The pinned tools, installed globally. NODE_PATH lets the CommonJS scripts of the layer find them when the
# consumer's own dependency tree has no copy.
RUN npm install --global --no-audit --no-fund \
      playwright@1.64.1 \
      @axe-core/playwright@4.14.0 \
      axe-core@4.14.0 \
      eslint@10.13.0 \
      @typescript-eslint/parser@8.72.1 \
      typescript@6.0.3 \
      prettier@3.10.1 \
      pnpm@12.16.1 \
      yarn@1.22.22 \
 && npm cache clean --force
ENV NODE_PATH=/usr/lib/node_modules
