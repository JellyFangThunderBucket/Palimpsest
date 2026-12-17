"use strict";

globalThis.BrowsingToolsUI = (() => {
  const P = PageTools;
  const U = ThalamarkUI;

  function link(page, label = page.url) {
    const node = U.element("a", label);
    node.href = AnnotationData.pageURL(page.url);
    node.target = "_blank";
    node.rel = "noopener noreferrer";
    return node;
  }

  function mount(root, panel, {request, embedded}) {
    const report = U.status();
    const view = U.element("div");
    root.replaceChildren(U.element("h1", P.panels[panel]), report, view);
    if (panel === "bookmarks") return mountBookmarks(view, report, request);
    let disposed = false;
    U.run(report, async () => {
      const page = await request("ui.page", {panel});
      if (disposed) return;
      if (panel === "share") showShare(view, report, page, embedded ? request : null);
      if (panel === "reading") showReader(view, report, page, embedded ? request : null);
      if (panel === "info") showInfo(view, page);
    });
    return () => { disposed = true; };
  }

  function showShare(view, report, page, tabRequest) {
    const fallback = U.element("textarea");
    fallback.readOnly = true;
    fallback.rows = 3;
    const copy = U.label("Share text", fallback);
    copy.hidden = true;
    function offerCopy(payload) {
      fallback.value = payload.text ?? payload.url;
      copy.hidden = false;
      fallback.focus();
      fallback.select();
      report.textContent = "Use the selection menu to copy this text.";
    }

    function share(payload) {
      if (!navigator.share) {
        offerCopy(payload);
        return;
      }
      // Call Web Share directly from the trusted click to preserve user activation.
      navigator.share(payload).then(() => {
        report.textContent = "Share complete.";
      }, error => {
        if (error.name !== "AbortError") offerCopy(payload);
      });
    }

    view.append(U.element("p", page.title), link(page),
      U.button("Share page", () => share({title: page.title, url: page.url}), "primary"));
    if (page.selection) {
      view.append(U.button("Share selected text", () => share({text: page.selection})));
    } else {
      view.append(U.element("p", "Select text on the page first to share a selection."));
    }
    if (tabRequest) {
      view.append(U.button("Open sharing in a Safari tab", () => {
        U.run(report, () => tabRequest("ui.openTool", {panel: "share"}).then(() => ""));
      }));
    }
    view.append(copy);
  }

  function showReader(view, report, page, tabRequest) {
    if (!page.blocks.length) {
      view.append(U.element("p", "Thalamark couldn’t find readable text on this page."));
      return;
    }
    const article = U.element("article");
    article.className = "reading-content";
    article.append(U.element("h2", page.title), link(page, page.domain));
    if (tabRequest) {
      view.append(U.button("Open full reader", () => {
        U.run(report, () => tabRequest("ui.openTool", {panel: "reading"}).then(() => ""));
      }));
    }
    const picked = tabRequest ? page.blocks.slice(0, 6) : page.blocks;
    let list;
    for (const {kind, text} of picked) {
      if (kind === "li") {
        if (!list) {
          list = U.element("ul");
          article.append(list);
        }
        list.append(U.element("li", text));
      } else {
        list = undefined;
        article.append(U.element(/^h[1-6]$/.test(kind) ? "h3" : kind, text));
      }
    }
    if (!tabRequest && page.truncated) article.append(U.element("p", "This long page was shortened."));
    view.append(article);
  }

  function showInfo(view, page) {
    const details = U.element("dl");
    for (const [title, value] of [["Title", page.title], ["Domain", page.domain], ["URL", null],
      ["Word count", new Intl.NumberFormat().format(page.count) + (page.truncated ? "+" : "")],
      ["Estimated reading time", page.minutes + (page.truncated ? "+" : "") + " min"]]) {
      const entry = U.element("dd", value ?? "");
      if (value === null) entry.append(link(page));
      details.append(U.element("dt", title), entry);
    }
    view.append(details);
  }

  function mountBookmarks(view, report, request) {
    const save = U.element("div");
    const list = U.element("div");
    const folder = U.input("text", P.folderLimit);
    let disposed = false;
    let loading = false;
    let refreshAgain = false;

    function act(action, success) {
      return U.run(report, async () => {
        await action();
        return success;
      });
    }

    function draw(items) {
      list.replaceChildren();
      if (!items.length) {
        list.append(U.element("p", "No bookmarks yet."));
        return;
      }
      const groups = new Map();
      for (const item of items) {
        if (!groups.has(item.folder)) groups.set(item.folder, U.element("ul"));
        const entry = U.element("li");
        const details = U.element("details");
        const title = U.input("text", P.titleLimit);
        title.value = item.title;
        const collection = U.input("text", P.folderLimit);
        collection.value = item.folder;
        const remove = U.element("details");
        remove.append(U.element("summary", "Delete bookmark"), U.button("Confirm deletion", () => {
          act(() => mutate("ui.bookmarkDelete", {id: item.id}), "Bookmark deleted.");
        }, "important"));
        details.append(U.element("summary", "Organize"),
          U.label("Title", title), U.label("Folder", collection),
          U.button("Save changes", () => {
            act(() => mutate("ui.bookmarkEdit", {id: item.id, title: title.value, folder: collection.value}),
              "Bookmark updated.");
          }), remove);
        entry.append(U.button(item.title || item.url, () => act(() => request("ui.bookmarkOpen", {id: item.id}), "")),
          U.element("p", new URL(item.url).hostname), details);
        groups.get(item.folder).append(entry);
      }
      for (const [name, entries] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
        list.append(U.element("h2", name || "Unfiled"), entries);
      }
    }

    async function mutate(type, details) {
      const {items} = await request(type, details);
      if (!disposed) draw(items);
    }

    async function refresh() {
      if (loading) {
        refreshAgain = true;
        return;
      }
      loading = true;
      try {
        const {items, current} = await request("ui.bookmarks");
        if (disposed) return;
        if (!save.childNodes.length && current) {
          save.append(U.label("Folder (optional)", folder),
            U.button("Save this page", () => act(async () => {
              await mutate("ui.bookmarkSave", {title: current.title, folder: folder.value});
              folder.value = "";
            }, "Page bookmarked."), "primary"));
        }
        draw(items);
      } finally {
        loading = false;
        if (refreshAgain && !disposed) {
          refreshAgain = false;
          refresh().catch(() => {});
        }
      }
    }

    function changed(changes, area) {
      if (area === "local" && Object.hasOwn(changes, P.bookmarkKey)) {
        // Observe committed data from every tab without clearing in-progress save fields.
        refresh().catch(() => {});
      }
    }
    view.append(save, list);
    browser.storage.onChanged.addListener(changed);
    U.run(report, refresh);
    return () => {
      disposed = true;
      browser.storage.onChanged.removeListener(changed);
    };
  }

  return {mount};
})();
