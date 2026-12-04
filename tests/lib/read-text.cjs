// tests/lib/read-text.cjs — reads a repository text file with LF line ends, whatever the checkout has (Task #1231). A
// Windows autocrlf checkout materialises CRLF, and the tests match literal "\n" in file text (includes, indexOf, regex,
// split), so the normalisation happens once, at read time, here. No side effects: an inline `node` block of a test
// script can require it as well as a case file (tests/lib/ui-assert.cjs re-exports it).

'use strict';

const fs = require('fs');

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

module.exports = { readText };
