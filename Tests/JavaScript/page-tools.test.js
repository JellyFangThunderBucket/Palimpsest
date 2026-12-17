const {test} = require("node:test");
const assert = require("node:assert/strict");
const {metadata, words, bookmarkFields, bookmarkList} = require("../../ThalamarkExtension/Resources/page-tools.js");

test("page facts and sharing use the sanitized full URL", () => {
  assert.deepEqual(metadata({title: "  An essay "}, "https://user:password@Example.com/page?q=1#quote"),
    {title: "An essay", domain: "example.com", url: "https://example.com/page?q=1#quote"});
  assert.equal(metadata({title: "Private browser page"}, "about:blank"), null);
  assert.equal(words("One small café has three tables."), 6);
  assert.equal(words("   "), 0);
});

test("bookmark folders are bounded and stored links must be HTTP or HTTPS", () => {
  assert.deepEqual(bookmarkFields({title: "  Article ", folder: " Read later "}),
    {title: "Article", folder: "Read later"});
  assert.equal(bookmarkFields({title: "A", folder: "A".repeat(81)}), null);
  assert.throws(() => bookmarkList({version: 1, items: [{id: "00000000-0000-4000-8000-000000000000",
    url: "javascript:alert(1)", title: "Invalid", folder: "", createdAt: ""}]}), /could not be read/);
});
