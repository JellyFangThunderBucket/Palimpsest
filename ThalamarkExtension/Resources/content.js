"use strict";

(() => {
  if (window !== window.top || !document.body) return;
  const A = AnnotationData;
  const highlightName = "thalamark-annotations";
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
  let drawerTimer;
  let current;
  let visibilityChosen = false;
  let tabID;

  const host = document.createElement("div");
  host.setAttribute("data-thalamark-ui", "");
  Object.assign(host.style, {all: "initial", position: "fixed", zIndex: "2147483647",
    top: "calc(var(--thalamark-viewport-top, 0px) + env(safe-area-inset-top, 0px))",
    left: "calc(var(--thalamark-viewport-left, 0px) + env(safe-area-inset-left, 0px))",
    height: "calc(var(--thalamark-viewport-height, 100dvh) - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))",
    width: "max-content", pointerEvents: "none"});
  // Closed shadow isolates styling. The extension-origin frame isolates input and data.
  const shadow = host.attachShadow({mode: "closed"});
  Activity.styles(shadow);
  const drawer = document.createElement("section");
  drawer.id = "thalamark-drawer";
  const activity = Activity.create(drawer, {onSelect: selectPanel, onDismiss: dismiss});
  activity.shell.hidden = true;
  activity.shell.style.pointerEvents = "auto";
  const overlays = document.createElement("div");
  shadow.append(overlays, activity.shell);
  Activity.fit(host);

  function mount() {
    if (!host.isConnected) document.documentElement.append(host);
  }

  function showBar() {
    mount();
    activity.shell.hidden = false;
  }

  function dismiss() {
    visibilityChosen = true;
    closeDrawer();
    activity.shell.hidden = true;
  }

  function closeDrawer() {
    clearTimeout(drawerTimer);
    current = undefined;
    drawer.replaceChildren();
    activity.show(null);
  }

  function fallback(panel) {
    const wrapper = document.createElement("p");
    wrapper.className = "thalamark-fallback";
    wrapper.textContent = "This page could not display the drawer. ";
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = "Open " + Activity.panels[panel] + " in Safari";
    open.addEventListener("click", async event => {
      if (!event.isTrusted) return;
      try {
        await send({type: "page.openUI", url: A.pageURL(location.href), panel});
      } catch {
        wrapper.firstChild.textContent = "Open Thalamark from Safari’s extension menu. ";
      }
    });
    wrapper.append(open);
    drawer.replaceChildren(wrapper);
  }

  async function selectPanel(panel) {
    visibilityChosen = true;
    if (current?.panel === panel) {
      closeDrawer();
      return;
    }
    rememberSelection();
    closeDrawer();
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      byte => byte.toString(16).padStart(2, "0")).join("");
    const request = {panel, token, ready: false};
    current = request;
    activity.show(panel);
    drawer.setAttribute("aria-label", Activity.panels[panel]);
    try {
      if (tabID === undefined) tabID = (await send({type: "page.tab", url: A.pageURL(location.href)})).id;
      if (request !== current) return;
      const frame = document.createElement("iframe");
      frame.title = "Thalamark " + Activity.panels[panel];
      frame.referrerPolicy = "no-referrer";
      if (panel === "share") frame.allow = "web-share; clipboard-write";
      frame.src = browser.runtime.getURL("panel.html") + "#" + panel + "/" + token + "/" + tabID;
      drawer.append(frame);
      drawerTimer = setTimeout(() => {
        if (request === current && !request.ready) fallback(panel);
      }, 2500);
    } catch {
      if (request === current) fallback(panel);
    }
  }

  function getSelectionAnchor(index) {
    const currentSelection = document.getSelection();
    if (!currentSelection || currentSelection.rangeCount !== 1 || currentSelection.isCollapsed || !document.body) return null;
    return Anchors.capture(index ?? Anchors.makeIndex(document.body), currentSelection.getRangeAt(0));
  }

  function rememberSelection() {
    if (url !== A.pageURL(location.href)) return;
    const currentSelection = document.getSelection();
    if (!currentSelection || currentSelection.isCollapsed) return;
    const anchor = getSelectionAnchor();
    selection = anchor ? {anchor, url, until: Date.now() + 30_000} : null;
  }

  function readSelection(requireEnabled = true) {
    const sourceURL = A.pageURL(location.href);
    if ((requireEnabled && !enabled) || url !== sourceURL || !document.body) return;
    const index = Anchors.makeIndex(document.body);
    let anchor = getSelectionAnchor(index);
    if (!anchor && selection?.url === sourceURL && selection.until >= Date.now()) {
      const saved = selection.anchor;
      if (index.text.slice(saved.start, saved.end) === saved.exact &&
          index.text.slice(saved.start - saved.prefix.length, saved.start) === saved.prefix &&
          index.text.slice(saved.end, saved.end + saved.suffix.length) === saved.suffix) anchor = saved;
    }
    return anchor && {anchor, title: document.title, url: sourceURL};
  }

  async function send(message) {
    const reply = await browser.runtime.sendMessage(message);
    if (!reply || reply.error) throw new Error(reply?.error ?? "Thalamark is unavailable.");
    return reply;
  }

  function drawFallback() {
    overlays.replaceChildren();
    if (!enabled || !fallbackRanges.length) return;
    for (const range of fallbackRanges) {
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight ||
            rect.right < 0 || rect.left > innerWidth) continue;
        const mark = document.createElement("span");
        Object.assign(mark.style, {position: "fixed", pointerEvents: "none", background: Solstice.tokens.active, opacity: "0.58",
          left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px"});
        overlays.append(mark);
      }
    }
  }

  function render() {
    resolved = {};
    fallbackRanges = [];
    if (!enabled || !records.length || !document.body) {
      if (supportsHighlight) CSS.highlights.delete(highlightName);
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
      CSS.highlights.set(highlightName, highlight);
    } else {
      mount();
      fallbackRanges = ranges;
      drawFallback();
    }
  }

  function setEnabled(value) {
    enabled = value;
    if (enabled) {
      observer.observe(document.documentElement, {subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ["hidden", "aria-hidden", "contenteditable"]});
      if (!visibilityChosen) showBar();
    } else {
      observer.disconnect();
      selection = null;
      records = [];
      if (!visibilityChosen && !current) activity.shell.hidden = true;
      render();
    }
  }

  async function refresh() {
    const currentURL = A.pageURL(location.href);
    if (url !== currentURL) {
      const panel = current?.panel;
      url = currentURL;
      setEnabled(false);
      if (panel) {
        closeDrawer();
        selectPanel(panel);
      }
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
    if (!changes.some(change => [...change.addedNodes, ...change.removedNodes].some(node => node !== host) ||
        change.type !== "childList")) return;
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 140);
  });

  document.addEventListener("selectionchange", rememberSelection);
  document.addEventListener("pointerdown", event => {
    if (event.isTrusted && event.target !== host) selection = null;
  }, true);
  addEventListener("scroll", drawFallback, {capture: true, passive: true});
  addEventListener("resize", drawFallback, {passive: true});
  addEventListener("hashchange", scheduleRefresh);
  addEventListener("popstate", scheduleRefresh);
  addEventListener("pageshow", scheduleRefresh);
  // SPA history mutations do not always dispatch a navigation event.
  setInterval(() => {
    if (url !== A.pageURL(location.href)) refresh();
  }, 400);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || url !== A.pageURL(location.href)) return;
    const changed = changes[A.pagePrefix + url];
    if (changed && enabled) {
      // Apply the committed snapshot to the page immediately and retire older loads.
      revision++;
      try {
        records = changed.newValue === undefined ? [] : A.anchors(A.decodeBucket(changed.newValue, url));
        render();
      } catch {
        scheduleRefresh();
      }
    } else if (changed) {
      scheduleRefresh();
    }
    if (Object.hasOwn(changes, A.sitePrefix + A.origin(url))) scheduleRefresh();
  });
  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id || sender.tab) return;
    if (message?.type === "ui.toggle") {
      visibilityChosen = true;
      if (activity.shell.hidden) {
        rememberSelection();
        showBar();
      } else dismiss();
      return Promise.resolve({available: true});
    }
    if (message?.type === "ui.deleted" && enabled && message.url === url && A.validID(message.id)) {
      revision++;
      records = records.filter(record => record.id !== message.id);
      render();
      return Promise.resolve({});
    }
    if (!["ui.context", "ui.selection", "ui.saved", "ui.page"].includes(message?.type) ||
        (message.token !== undefined && message.token !== current?.token)) return;
    if (message.type === "ui.context") {
      // Context queries can originate from a paired frame or a trusted workspace.
      if (message.token && current) {
        current.ready = true;
        clearTimeout(drawerTimer);
      }
      if (enabled) render();
      return Promise.resolve({url: A.pageURL(location.href), title: document.title, panel: current?.panel, resolved});
    }
    if (message.type === "ui.selection") return Promise.resolve(readSelection());
    if (message.type === "ui.page") {
      const sourceURL = A.pageURL(location.href);
      const page = PageTools.metadata(document, sourceURL);
      if (!page) return;
      if (message.panel === "share") {
        return Promise.resolve({...page, selection: readSelection(false)?.anchor.exact ?? ""});
      }
      if (message.panel === "reading" || message.panel === "info") {
        return Promise.resolve(PageTools.summarize(document, sourceURL, message.panel === "reading"));
      }
      return;
    }
    selection = null;
    document.getSelection()?.removeAllRanges();
    scheduleRefresh();
    return Promise.resolve({});
  });
  refresh();
})();
