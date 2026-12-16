"use strict";

(() => {
  if (window !== window.top || !document.body) return;
  const A = AnnotationData;
  const name = "palimpsest-scriptorium";
  const supportsHighlight = typeof Highlight === "function" && !!globalThis.CSS?.highlights;
  let url = A.pageURL(location.href);
  let revision = 0;
  let enabled = false;
  let records = [];
  let resolved = {};
  let fallbackRanges = [];
  let selection = null;
  let refreshTimer;
  let renderTimer;
  let selectionTimer;

  const host = document.createElement("div");
  host.setAttribute("data-palimpsest-ui", "");
  host.style.cssText = "all:initial;position:fixed;z-index:2147483647;bottom:1em;right:1em;pointer-events:none";
  const shadow = host.attachShadow({mode: "closed"});
  const controls = document.createElement("div");
  controls.style.cssText = "background:Canvas;color:CanvasText;border:1px solid GrayText;padding:.4em;pointer-events:auto;font:16px system-ui;max-width:min(80vw,24em)";
  controls.hidden = true;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Highlight selection";
  button.style.fontSize = "inherit";
  const feedback = document.createElement("span");
  feedback.setAttribute("role", "status");
  controls.append(button, feedback);
  const overlays = document.createElement("div");
  shadow.append(overlays, controls);

  function mount() {
    if (!host.isConnected) document.body.append(host);
  }

  function clearSelection() {
    selection = null;
    clearTimeout(selectionTimer);
    controls.hidden = true;
  }

  function announce(text) {
    mount();
    controls.hidden = false;
    feedback.textContent = " " + text;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(clearSelection, 5000);
  }

  function getSelectionAnchor(index) {
    const current = document.getSelection();
    if (!current || current.rangeCount !== 1 || current.isCollapsed) return null;
    return Anchors.capture(index ?? Anchors.makeIndex(document.body), current.getRangeAt(0));
  }

  function rememberSelection() {
    if (!enabled || url !== A.pageURL(location.href)) return;
    const current = document.getSelection();
    if (!current || current.isCollapsed) return;
    const anchor = getSelectionAnchor();
    if (!anchor) {
      clearSelection();
      announce("Select page text outside editable fields (up to 12,000 characters).");
      return;
    }
    selection = {anchor, url};
    mount();
    button.hidden = false;
    controls.hidden = false;
    feedback.textContent = "";
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(clearSelection, 30000);
  }

  async function send(message) {
    const reply = await browser.runtime.sendMessage(message);
    if (!reply || reply.error) throw new Error(reply?.error ?? "Scriptorium is unavailable.");
    return reply;
  }

  async function create(note = "") {
    const currentURL = A.pageURL(location.href);
    if (!enabled || url !== currentURL) throw new Error("Enable Scriptorium for this site and reload the page.");
    const index = Anchors.makeIndex(document.body);
    let anchor = getSelectionAnchor(index);
    if (!anchor && selection?.url === currentURL) {
      const saved = selection.anchor;
      if (index.text.slice(saved.start, saved.end) === saved.exact &&
          index.text.slice(saved.start - saved.prefix.length, saved.start) === saved.prefix &&
          index.text.slice(saved.end, saved.end + saved.suffix.length) === saved.suffix) anchor = saved;
    }
    if (!anchor) throw new Error("Select text on the page first.");
    await send({type: "page.create", url: currentURL, title: document.title, anchor, note});
    if (currentURL === url) {
      clearSelection();
      scheduleRefresh();
    }
  }

  function drawFallback() {
    overlays.replaceChildren();
    if (!enabled) return;
    for (const range of fallbackRanges) {
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight ||
            rect.right < 0 || rect.left > innerWidth) continue;
        const mark = document.createElement("span");
        mark.style.cssText = "position:fixed;pointer-events:none;background:rgba(255,223,55,.33)";
        Object.assign(mark.style, {left: rect.left + "px", top: rect.top + "px",
          width: rect.width + "px", height: rect.height + "px"});
        overlays.append(mark);
      }
    }
  }

  function render() {
    resolved = {};
    fallbackRanges = [];
    if (!enabled || !records.length || !document.body) {
      if (supportsHighlight) CSS.highlights.delete(name);
      drawFallback();
      return;
    }
    const index = Anchors.makeIndex(document.body);
    const ranges = [];
    for (const {id, anchor} of records) {
      const position = Anchors.resolve(index.text, anchor);
      const matched = position ? Anchors.ranges(index, position) : [];
      resolved[id] = matched.length > 0;
      ranges.push(...matched);
    }
    if (supportsHighlight) {
      const highlight = new Highlight();
      for (const range of ranges) highlight.add(range);
      CSS.highlights.set(name, highlight);
    } else {
      mount();
      fallbackRanges = ranges;
      drawFallback();
    }
  }

  function scheduleRender() {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 140);
  }

  function setEnabled(value) {
    enabled = value;
    if (enabled) observer.observe(document.documentElement, {subtree: true, childList: true,
      characterData: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "contenteditable"]});
    else {
      observer.disconnect();
      clearSelection();
      records = [];
      host.remove();
      render();
    }
  }

  async function refresh() {
    const currentURL = A.pageURL(location.href);
    if (url !== currentURL) {
      url = currentURL;
      setEnabled(false);
    }
    const request = ++revision;
    try {
      const result = await send({type: "page.load", url});
      if (request !== revision || url !== A.pageURL(location.href)) return;
      setEnabled(result.enabled === true);
      records = result.records;
      render();
    } catch {
      if (request === revision) setEnabled(false);
    }
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 80);
  }

  const observer = new MutationObserver(changes => {
    if (changes.some(change => [...change.addedNodes, ...change.removedNodes].some(node => node !== host) ||
        change.type !== "childList")) scheduleRender();
  });

  document.addEventListener("selectionchange", rememberSelection);
  document.addEventListener("pointerdown", event => {
    if (event.isTrusted && event.target !== host) clearSelection();
  }, true);
  button.addEventListener("pointerdown", event => {
    if (event.isTrusted && event.pointerType === "mouse") event.preventDefault();
  });
  button.addEventListener("click", async event => {
    if (!event.isTrusted) return;
    button.disabled = true;
    try {
      await create();
      button.hidden = true;
      announce("Highlight saved. Edit its note in the Safari extension popup.");
    } catch (error) {
      announce(error.message);
    } finally {
      button.disabled = false;
    }
  });
  addEventListener("scroll", drawFallback, {capture: true, passive: true});
  addEventListener("resize", drawFallback, {passive: true});
  addEventListener("hashchange", scheduleRefresh);
  addEventListener("popstate", scheduleRefresh);
  addEventListener("pageshow", scheduleRefresh);
  // pushState/replaceState do not dispatch a navigation event in every Safari version.
  setInterval(() => {
    if (url !== A.pageURL(location.href)) refresh();
  }, 400);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (Object.hasOwn(changes, A.pagePrefix + url) ||
        Object.hasOwn(changes, A.sitePrefix + A.origin(url)))) scheduleRefresh();
  });
  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id || sender.tab ||
        (sender.url && sender.url !== browser.runtime.getURL("popup.html"))) return;
    if (message?.type === "tab.status") {
      return refresh().then(() => ({url: A.pageURL(location.href), resolved, enabled}));
    }
    if (message?.type === "tab.create" && A.validNote(message.note)) {
      return create(message.note).then(() => ({}), error => ({error: error.message}));
    }
  });
  refresh();
})();
