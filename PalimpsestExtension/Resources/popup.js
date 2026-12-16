"use strict";

(() => {
  const A = AnnotationData;
  const element = id => document.getElementById(id);
  const status = element("status");
  const search = element("search");
  const scope = element("scope");
  const siteButton = element("site");
  let tabID;
  let url;
  let enabled = false;
  let available = false;
  let resolved = {};
  let records = [];
  const edits = new Map();

  function text(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }

  function button(label, action) {
    const node = text("button", label);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
  }

  async function request(type, details = {}) {
    const result = await browser.runtime.sendMessage({type, url, ...details});
    if (!result || result.error) throw new Error(result?.error ?? "Scriptorium is unavailable.");
    return result;
  }

  async function tabRequest(type, details = {}) {
    if (tabID === undefined) throw new Error("Open an ordinary HTTP or HTTPS page in Safari.");
    const result = await browser.tabs.sendMessage(tabID, {type, ...details}, {frameId: 0});
    if (!result || result.error) throw new Error(result?.error ?? "Reload this page after granting website access.");
    return result;
  }

  async function pageStatus() {
    try {
      const result = await tabRequest("tab.status");
      available = true;
      url = A.pageURL(result.url);
      resolved = result.resolved ?? {};
      return result;
    } catch {
      available = false;
      resolved = {};
      return null;
    }
  }

  async function refresh() {
    await pageStatus();
    const result = await request("popup.list");
    records = result.records;
    enabled = result.enabled;
    siteButton.disabled = !url;
    siteButton.textContent = enabled ? "Disable on this site" : "Enable on this site";
    element("highlight").disabled = !enabled || !available;
    element("add").disabled = !enabled || !available;
    render();
    if (element("export").open) prepareJSON();
  }

  function render() {
    const list = element("annotations");
    list.replaceChildren();
    const shown = records.filter(record => (scope.value === "all" || record.url === url) &&
      A.matches(record, search.value));
    if (!shown.length) list.append(text("li", "No matching annotations."));
    for (const record of shown) {
      const item = document.createElement("li");
      item.append(text("strong", record.title || record.url), text("div", record.url),
        text("blockquote", record.anchor.exact));
      if (record.url === url && enabled && available && Object.hasOwn(resolved, record.id)) {
        item.append(text("p", resolved[record.id] ? "Attached on this page" : "Unresolved on this page"));
      }
      const label = text("label", "Note");
      const note = document.createElement("textarea");
      note.maxLength = A.noteLimit;
      note.rows = 2;
      note.value = edits.get(record.id) ?? record.note;
      note.addEventListener("input", () => edits.set(record.id, note.value));
      label.append(note);
      item.append(label, button("Save note", () => run(async () => {
        await request("popup.note", {url: record.url, id: record.id, note: note.value});
        edits.delete(record.id);
        await refresh();
        return "Note saved.";
      })));

      const confirm = document.createElement("details");
      confirm.append(text("summary", "Delete annotation…"),
        text("p", "Delete this highlight and its note?"),
        button("Confirm deletion", () => run(async () => {
          await request("popup.delete", {url: record.url, id: record.id});
          edits.delete(record.id);
          await refresh();
          return "Annotation deleted.";
        })), button("Cancel", () => { confirm.open = false; }));
      item.append(confirm);
      list.append(item);
    }
  }

  async function run(task) {
    try { status.textContent = (await task()) ?? ""; }
    catch (error) { status.textContent = error.message || "Scriptorium could not complete this action."; }
  }

  siteButton.addEventListener("click", () => run(async () => {
    if (!url) throw new Error("Open an ordinary HTTP or HTTPS page in Safari.");
    siteButton.disabled = true;
    try {
      if (!enabled && !available) {
        const parsed = new URL(url);
        let granted = false;
        try {
          granted = await browser.permissions.request({origins: [parsed.protocol + "//" + parsed.hostname + "/*"]});
        } catch {
          // Some Safari configurations grant website access only through Safari UI.
        }
        if (!granted && !(await pageStatus())) {
          throw new Error("Grant persistent website access in Safari’s extension menu, then reload this page.");
        }
      }
      const desired = !enabled;
      await request("popup.site", {enabled: desired});
      await refresh();
      return desired
        ? available ? "Annotations enabled. Select text on the page to make a highlight." : "Reload this page to start annotating."
        : "Annotations disabled for this site.";
    } finally {
      siteButton.disabled = !url;
    }
  }));

  function create(note) {
    return run(async () => {
      try { await tabRequest("tab.create", {note}); }
      catch (error) {
        if (error.message === "Select text on the page first.") {
          throw new Error("Select text on the page. If Safari clears the selection, use the in-page Highlight selection button.");
        }
        throw error;
      }
      element("selection-note").value = "";
      await refresh();
      return "Highlight saved.";
    });
  }

  element("highlight").addEventListener("click", () => create(""));
  element("add").addEventListener("click", () => create(element("selection-note").value));
  scope.addEventListener("change", render);
  search.addEventListener("input", render);

  function prepareJSON() {
    element("json").value = JSON.stringify({schemaVersion: A.version, annotations: records}, null, 2);
  }

  element("export").addEventListener("toggle", prepareJSON);
  element("copy").addEventListener("click", () => run(async () => {
    const output = element("json");
    output.focus();
    output.select();
    try {
      await navigator.clipboard.writeText(output.value);
      return "Plaintext JSON copied.";
    } catch {
      return "Use Safari’s text selection menu to copy the selected JSON.";
    }
  }));

  run(async () => {
    const [tab] = await browser.tabs.query({active: true, currentWindow: true});
    tabID = tab?.id;
    url = A.pageURL(tab?.url);
    await refresh();
    if (!url) {
      scope.value = "all";
      render();
      return "For a webpage, grant persistent website access in Safari’s extension menu and reopen Scriptorium.";
    }
    if (!available) return "Grant persistent website access in Safari’s extension menu and reload the page.";
    if (!enabled) return "Enable annotations for this site to highlight text.";
  });
})();
