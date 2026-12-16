const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const base = "../../PalimpsestExtension/Resources";
const A = require(base + "/annotations.js");
const { capture, resolve, ranges } = require(base + "/anchors.js");
const fixture = readFileSync(path.join(__dirname, "../Fixtures/anchor-page.txt"), "utf8");

function anchor(text, quote, start = text.indexOf(quote)) {
  const end = start + quote.length;
  return {exact: quote, start, end, prefix: text.slice(Math.max(0, start - 48), start),
    suffix: text.slice(end, end + 48)};
}

test("retains query and fragment while rejecting internal URLs and stripping credentials", () => {
  assert.equal(A.pageURL("HTTPS://Almanac.example:443/story?edition=2#/part"), "https://almanac.example/story?edition=2#/part");
  assert.equal(A.pageURL("http://user:pass@almanac.example/a"), "http://almanac.example/a");
  assert.equal(A.pageURL("about:blank"), null);
  assert.equal(A.pageURL("file:///notes"), null);
});

test("restores the original quote and reattaches the moved passage with context", () => {
  const saved = anchor(fixture, "emoji 🧭 and combining marks é.");
  assert.deepEqual(resolve(fixture, saved), {start: saved.start, end: saved.end});
  const moved = "Prologue: emoji 🧭 and combining marks é.\n" + fixture;
  assert.deepEqual(resolve(moved, saved), {
    start: moved.lastIndexOf(saved.exact), end: moved.lastIndexOf(saved.exact) + saved.exact.length
  });
});

test("does not guess across identical contexts, even when one is at the saved offset", () => {
  const saved = anchor(fixture, "selected passage");
  assert.equal(resolve(fixture + "\n" + fixture, saved), null);
  assert.equal(resolve(fixture.replace(saved.exact, ""), saved), null);
  assert.equal(resolve("This browser cannot find the phrase anymore.", saved), null);
});

test("a short moved quote requires adjacent context", () => {
  const old = "An introduction. The map belongs here.";
  const saved = anchor(old, "map");
  assert.equal(resolve("A different map is shown.", saved), null);
  const moved = "A new foreword. " + old;
  const start = moved.lastIndexOf("map");
  assert.deepEqual(resolve(moved, saved), {start, end: start + 3});
});

test("DOM Range offsets round-trip across text nodes using UTF-16 code units", () => {
  const document = {createRange() {
    return {setStart(node, start) { this.start = [node.data, start]; },
      setEnd(node, end) { this.end = [node.data, end]; }};
  }};
  const parentElement = {closest: () => null};
  const first = {data: "a🧭", length: 3, ownerDocument: document, parentElement};
  const second = {data: "éb", length: 3, ownerDocument: document, parentElement};
  const index = {text: first.data + second.data, entries: [
    {node: first, start: 0, end: 3}, {node: second, start: 3, end: 6}
  ]};
  const saved = capture(index, {startContainer: first, startOffset: 1, endContainer: second,
    endOffset: 2, intersectsNode: () => true});
  assert.deepEqual(saved, {start: 1, end: 5, exact: "🧭é", prefix: "a", suffix: "b"});
  const actual = ranges(index, resolve(index.text, saved)).map(range => [range.start, range.end]);
  assert.deepEqual(actual, [[["a🧭", 1], ["a🧭", 3]], [["éb", 0], ["éb", 2]]]);
});

test("search checks URL, title, quote and note as literal strings", () => {
  const record = {url: "https://example.com/chapter", title: "L’Édition", anchor: {exact: "A passage"}, note: "<script>nothing</script>"};
  for (const query of ["chapter", "édition", "PASSAGE", "<script>"]) assert.equal(A.matches(record, query), true);
  assert.equal(A.matches(record, "absent"), false);
});

test("background authorizes callers, persists mutations and reports failed writes", async () => {
  const storage = {};
  let fail = false;
  function launch() {
    let dispatch;
    const browser = {
      runtime: {id: "extension", getURL: path => "safari-web-extension://test/" + path,
        onMessage: {addListener: handler => {dispatch = handler;}}},
      storage: {local: {
        async get(key) { return key ? Object.hasOwn(storage, key) ? {[key]: structuredClone(storage[key])} : {} : structuredClone(storage); },
        async set(update) {
          if (fail) throw new Error("Quota");
          Object.assign(storage, structuredClone(update));
        }
      }}
    };
    const context = vm.createContext({browser, URL, crypto: {randomUUID}});
    for (const file of ["annotations.js", "background.js"]) {
      vm.runInContext(readFileSync(path.join(__dirname, base, file), "utf8"), context);
    }
    return dispatch;
  }

  let dispatch = launch();
  const page = {id: "extension", url: "https://site.example/from", tab: {id: 1}, frameId: 0};
  const popup = {id: "extension", url: "safari-web-extension://test/popup.html"};
  const url = "https://site.example/chapter?q=1#/scene";
  const literal = "<img src=x onerror=alert(1)>";
  const make = {type: "page.create", url, anchor: anchor("before 🧭 after", "🧭"), title: literal, note: ""};
  assert.ok((await dispatch(make, page)).error);
  await dispatch({type: "popup.site", url, enabled: true}, popup);
  assert.ok((await dispatch(make, {...page, frameId: 1})).error);
  assert.ok((await dispatch(make, {...page, url: "https://different.example/"})).error);
  assert.ok((await dispatch({type: "popup.list", url}, page)).error);

  const {record} = await dispatch(make, page);
  assert.ok(A.validID(record.id));
  assert.equal(record.title, literal);
  dispatch = launch();
  assert.equal((await dispatch({type: "page.load", url}, page)).records[0].id, record.id);
  assert.equal((await dispatch({type: "page.load", url: "https://site.example/other"}, page)).records.length, 0);

  const edit = {type: "popup.note", url, id: record.id, note: literal};
  fail = true;
  assert.ok((await dispatch(edit, popup)).error);
  assert.equal((await dispatch({type: "popup.list", url}, popup)).records[0].note, "");
  fail = false;
  await dispatch(edit, popup);
  assert.equal((await dispatch({type: "popup.list", url}, popup)).records[0].note, literal);
  await dispatch({type: "popup.site", url, enabled: false}, popup);
  assert.equal((await dispatch({type: "page.load", url}, page)).records.length, 0);
  assert.equal((await dispatch({type: "popup.list", url}, popup)).records.length, 1);
  await dispatch({type: "popup.delete", url, id: record.id}, popup);
  assert.equal((await dispatch({type: "popup.list", url}, popup)).records.length, 0);
});
