"use strict";

globalThis.ThalamarkUI = (() => {
  const A = AnnotationData;
  const names = PageTools.panels;

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, action) {
    const node = element("button", label);
    node.type = "button";
    node.addEventListener("click", event => { if (event.isTrusted) action(event, node); });
    return node;
  }

  function status() {
    const node = element("p");
    node.className = "status";
    node.setAttribute("role", "status");
    return node;
  }

  function label(text, field) {
    const node = element("label", text);
    node.append(field);
    return node;
  }

  function input(type, length) {
    const node = element("input");
    node.type = type;
    if (length) node.maxLength = length;
    return node;
  }

  function run(report, task) {
    return Promise.resolve().then(task).then(message => { report.textContent = message ?? ""; },
      error => { report.textContent = error?.message || "Thalamark could not complete this action."; });
  }

  function client(source, token) {
    return async (type, details = {}) => {
      const response = await browser.runtime.sendMessage({type, source, token, ...details});
      if (!response || response.error) throw new Error(response?.error ?? "Thalamark is unavailable.");
      return response;
    };
  }

  function mount(root, panel, options) {
    if (PageTools.pagePanels.has(panel) || panel === "bookmarks") return BrowsingToolsUI.mount(root, panel, options);
    const {request, embedded, openArchive, onDiscovery, notice} = options;
    const report = status();
    report.textContent = notice ?? "";
    root.replaceChildren(element("h1", names[panel]), report);
    const controls = element("div");
    root.append(controls);
    const list = element("ul");
    const edits = new Map();
    let data;
    let query;
    let scope;
    let archiveMatch;
    let exportField;
    let captureControls;
    let siteControls;
    let busy = false;
    let disposed = false;
    let refreshTimer;
    let revision = 0;

    function act(task) {
      if (busy || disposed) return;
      busy = true;
      return run(report, task).finally(() => { busy = false; });
    }

    async function refresh() {
      const requested = ++revision;
      const latest = await request("ui.data");
      if (disposed || requested !== revision) return;
      data = latest;
      if (panel === "settings") drawSite();
      else drawList();
    }

    function openProtected(value) {
      return act(async () => {
        const result = await request("ui.openArchive", {name: value});
        if (result.opened) return "Archive opened in a Thalamark tab.";
        if (!embedded && !disposed && query.value === value) openArchive();
      });
    }

    function drawList() {
      if (exportField) exportField.value = JSON.stringify({schemaVersion: A.version, annotations: data.records}, null, 2);
      if (captureControls) captureControls.hidden = !data.enabled || !data.url;
      if (scope) {
        scope.options[0].disabled = !data.url;
        if (!data.url) scope.value = "all";
      }
      list.replaceChildren();
      const value = query?.value ?? "";
      if (archiveMatch) {
        archiveMatch.replaceChildren();
        const found = value.length > 0 && value === data.name;
        archiveMatch.hidden = !found;
        onDiscovery?.(found ? () => openProtected(value) : null);
        if (found) {
          const protectedFile = button(value + " · Protected file", () => openProtected(value));
          protectedFile.className = "private-entry";
          archiveMatch.append(protectedFile);
        }
      }
      const records = data.records.filter(record => (panel === "search" || scope?.value === "all" || record.url === data.url) &&
        A.matches(record, value));
      if (!records.length && (!archiveMatch || archiveMatch.hidden)) list.append(element("li", "No matching annotations."));
      for (const record of records) {
        const item = element("li");
        item.append(element("strong", record.title || record.url), element("div", record.url),
          element("blockquote", record.anchor.exact));
        if (record.url === data.url && data.enabled && Object.hasOwn(data.resolved, record.id)) {
          item.append(element("p", data.resolved[record.id] ? "Attached on this page" : "Unresolved on this page"));
        }
        const note = element("textarea");
        note.maxLength = A.noteLimit;
        note.rows = 2;
        note.value = edits.get(record.id) ?? record.note;
        note.addEventListener("input", () => edits.set(record.id, note.value));
        item.append(label("Note", note), button("Save note", () => act(async () => {
          await request("ui.note", {url: record.url, id: record.id, note: note.value});
          edits.delete(record.id);
          await refresh();
          return "Note saved.";
        })));
        const confirm = element("details");
        confirm.append(element("summary", "Delete annotation"),
          button("Confirm deletion", () => act(async () => {
            await request("ui.delete", {url: record.url, id: record.id});
            edits.delete(record.id);
            if (!disposed) {
              revision++;
              data.records = data.records.filter(entry => entry.id !== record.id);
              drawList();
            }
            return "Annotation deleted.";
          })), button("Cancel", () => { confirm.open = false; }));
        item.append(confirm);
        list.append(item);
      }
    }

    function drawSite() {
      siteControls.replaceChildren();
      if (data.url) {
        siteControls.append(button(data.enabled ? "Disable annotations on this site" : "Enable annotations on this site",
          () => act(async () => {
            const desired = !data.enabled;
            await request("ui.site", {enabled: desired});
            await refresh();
            return desired ? "Annotations enabled." : "Annotations disabled for this site.";
          })));
      } else {
        siteControls.append(element("p", "On an HTTP or HTTPS page, grant Thalamark persistent website access from Safari’s extension menu and reload the page."));
      }
    }

    if (panel === "annotations") {
      captureControls = element("div");
      captureControls.hidden = true;
      const note = element("textarea");
      note.maxLength = A.noteLimit;
      note.rows = 2;
      function create(text) {
        return act(async () => {
          await request("ui.create", {note: text});
          note.value = "";
          await refresh();
          return "Highlight saved.";
        });
      }
      captureControls.append(button("Highlight selection", () => create("")),
        label("New note", note), button("Save highlight and note", () => create(note.value)));
      controls.append(captureControls);
      scope = element("select");
      for (const [value, text] of [["page", "Page annotations"], ["all", "All annotations"]]) {
        const option = element("option", text);
        option.value = value;
        scope.append(option);
      }
      scope.addEventListener("change", () => { if (data) drawList(); });
      controls.append(label("Show", scope), list);
      const exportBox = element("details");
      exportField = element("textarea");
      exportField.readOnly = true;
      exportField.rows = 5;
      exportBox.append(element("summary", "Export JSON"),
        element("p", "This plaintext export includes URLs, highlights, and notes."),
        label("Copyable JSON", exportField), button("Copy JSON", () => {
          exportField.focus();
          exportField.select();
          // Keep the clipboard call in the user gesture for Safari.
          if (!navigator.clipboard?.writeText) {
            report.textContent = "Use Safari’s selection menu to copy the JSON.";
            return;
          }
          navigator.clipboard.writeText(exportField.value).then(
            () => { report.textContent = "Plaintext JSON copied."; },
            () => { report.textContent = "Use Safari’s selection menu to copy the JSON."; });
        }));
      controls.append(exportBox);
    } else if (panel === "search") {
      query = input("search", 1024);
      query.autocomplete = "off";
      query.spellcheck = false;
      query.addEventListener("input", () => { if (data) drawList(); });
      query.addEventListener("keydown", event => {
        if (event.isTrusted && event.key === "Enter" && !event.isComposing && query.value === data?.name) {
          event.preventDefault();
          openProtected(query.value);
        }
      });
      archiveMatch = element("div");
      archiveMatch.hidden = true;
      controls.append(label("Search annotations", query), archiveMatch, list);
    } else {
      siteControls = element("div");
      controls.append(siteControls);
      if (embedded) {
        controls.append(button("Open Archive settings in Safari", () => act(async () => {
          await request("ui.openSettings");
        })));
      } else {
        controls.append(element("h2", "Archive discovery"),
          element("p", "Type the exact name in Search to find the protected Archive. The name is a local search preference. Access requires the Archive passphrase."));
        const name = input("text", 120);
        name.autocomplete = "off";
        name.spellcheck = false;
        controls.append(label("Archive name", name), button("Save Archive name", () => act(async () => {
          const configured = name.value.trim();
          await request("ui.rename", {name: configured});
          await refresh();
          if (data) name.value = data.name;
          return "Archive name saved.";
        })));
        act(async () => {
          await refresh();
          if (data) name.value = data.name;
        });
        return () => { disposed = true; };
      }
    }

    function watch(changes, area) {
      if (area !== "local") return;
      const updates = Object.entries(changes).filter(([key]) => key.startsWith(A.pagePrefix));
      if (data && updates.length) {
        try {
          const pages = new Map(updates.map(([key, change]) => {
            const url = key.slice(A.pagePrefix.length);
            return [url, change.newValue === undefined ? [] : A.decodeBucket(change.newValue, url)];
          }));
          revision++;
          data.records = data.records.filter(record => !pages.has(record.url)).concat(...pages.values())
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          drawList();
        } catch {
          // Re-read the source of truth if a change was malformed.
        }
      }
      if (updates.length || Object.hasOwn(changes, "archive-discovery:v1")) {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => refresh().catch(() => {}), 120);
      }
    }
    if (panel === "annotations" || panel === "search") browser.storage.onChanged.addListener(watch);
    // Loading stays quiet so a lock or dismissal notice remains visible.
    refresh().catch(error => { if (!disposed) report.textContent = error.message; });
    return () => {
      disposed = true;
      clearTimeout(refreshTimer);
      if (panel === "annotations" || panel === "search") browser.storage.onChanged.removeListener(watch);
    };
  }

  return {element, button, status, label, input, run, client, mount};
})();
