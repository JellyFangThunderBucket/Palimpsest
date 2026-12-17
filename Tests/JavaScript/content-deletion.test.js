const {test} = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const vm = require("node:vm");

test("a committed deletion removes only its highlight and an older load cannot restore it", async () => {
  const url = "https://thalamark.example/article";
  const records = ["00000000-0000-4000-8000-000000000000", "11111111-1111-4111-8111-111111111111"]
    .map((id, start) => ({
      id, url, title: "Article", version: 1, note: "", createdAt: "", updatedAt: "",
      anchor: {start, end: start + 1, exact: "ab"[start], prefix: "", suffix: ""}
    }));
  const events = new Map();
  const timers = [];
  const highlights = new Map();
  const hooks = {};
  function node() {
    return {style: {}, setAttribute() {}, attachShadow: node, append() {}, replaceChildren() {}};
  }
  const document = {
    body: node(), documentElement: node(), createElement: node,
    addEventListener() {}, getSelection: () => null
  };
  const window = {};
  window.top = window;
  let load = () => Promise.resolve({enabled: true, records});
  const context = vm.createContext({
    document, window, location: {href: url}, URL,
    CSS: {highlights}, Highlight: Set,
    setTimeout(callback) { timers.push(callback); }, clearTimeout() {}, setInterval() {},
    addEventListener(type, callback) { events.set(type, callback); },
    MutationObserver: class { observe() {} disconnect() {} },
    Activity: {fit() {}, styles() {}, create: () => ({shell: node(), show() {}})},
    Anchors: {makeIndex: () => ({text: "ab"}), resolve: (_, anchor) => ({start: anchor.start}), ranges: (_, position) => [position.start]},
    browser: {
      runtime: {id: "thalamark", sendMessage: () => load(), onMessage: {addListener: handler => { hooks.message = handler; }}},
      storage: {onChanged: {addListener: handler => { hooks.changed = handler; }}}
    }
  });
  for (const filename of ["annotations.js", "content.js"]) {
    const source = readFileSync(join(__dirname, "../../ThalamarkExtension/Resources", filename), "utf8");
    vm.runInContext(source, context);
  }
  await new Promise(setImmediate);
  const ranges = () => [...(highlights.get("thalamark-annotations") ?? [])];
  assert.deepEqual(ranges(), [0, 1]);

  let finishOldLoad;
  load = () => new Promise(resolve => { finishOldLoad = resolve; });
  events.get("pageshow")();
  timers.shift()();
  const key = "annotations:v1:" + url;
  hooks.changed({[key]: {newValue: {version: 1, records: [records[1]]}}}, "local");
  assert.deepEqual(ranges(), [1]);
  finishOldLoad({enabled: true, records});
  await new Promise(setImmediate);
  assert.deepEqual(ranges(), [1]);

  const removed = {type: "ui.deleted", url, id: records[1].id};
  hooks.message(removed, {id: "not-thalamark"});
  assert.deepEqual(ranges(), [1]);
  await hooks.message(removed, {id: "thalamark"});
  assert.deepEqual(ranges(), []);
  assert.equal(highlights.has("thalamark-annotations"), false);
});
