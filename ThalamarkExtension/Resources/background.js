"use strict";

(() => {
  const A = AnnotationData;
  const panelURL = browser.runtime.getURL("panel.html");
  const workspaceURL = browser.runtime.getURL("workspace.html");
  const nameKey = "archive-discovery:v1";
  const defaultName = "Private Archive";
  const launchPrefix = "archive-launch:v1:";
  const panels = new Set(["annotations", "search", "settings"]);
  let pending = Promise.resolve();

  function pageKey(url) { return A.pagePrefix + url; }
  function siteKey(url) { return A.sitePrefix + A.origin(url); }
  function tabID(value) { return Number.isSafeInteger(value) && value >= 0 ? value : null; }
  function error(message) { return {error: message}; }
  function validToken(token) { return typeof token === "string" && /^[0-9a-f]{32}$/.test(token); }
  function validName(name) { return typeof name === "string" && name === name.trim() && name.length > 0 && name.length <= 120; }

  async function enabled(url) {
    const key = siteKey(url);
    return (await browser.storage.local.get(key))[key] === true;
  }

  function decode(bucket, url) {
    if (bucket?.version !== A.version || !Array.isArray(bucket.records) ||
        bucket.records.some(r => r?.version !== A.version || r.url !== url || !A.validID(r.id) ||
          typeof r.title !== "string" || !A.validAnchor(r.anchor) || !A.validNote(r.note) ||
          typeof r.createdAt !== "string" || typeof r.updatedAt !== "string")) {
      throw new Error("Stored annotations could not be read.");
    }
    return bucket.records;
  }

  async function recordsFor(url) {
    const key = pageKey(url);
    const items = await browser.storage.local.get(key);
    return Object.hasOwn(items, key) ? decode(items[key], url) : [];
  }

  async function save(url, records) {
    await browser.storage.local.set({[pageKey(url)]: {version: A.version, records}});
  }

  function sendTab(id, message) {
    return browser.tabs.sendMessage(id, message, {frameId: 0});
  }

  async function siteContext(id, token) {
    if (id === null) return null;
    try {
      const info = await sendTab(id, {type: "ui.context", token});
      const url = A.pageURL(info?.url);
      return url && (!token || panels.has(info.panel)) ? {...info, url} : null;
    } catch {
      return null;
    }
  }

  function openWorkspace(route, source = null) {
    const suffix = source === null ? "" : "/" + source;
    return browser.tabs.create({url: workspaceURL + "#" + route + suffix});
  }

  function archiveName(stored) {
    return validName(stored[nameKey]) ? stored[nameKey] : defaultName;
  }

  async function openArchiveTab() {
    const launch = crypto.randomUUID().replaceAll("-", "");
    const key = launchPrefix + launch;
    const now = Date.now();
    const issued = await browser.storage.session.get(null);
    const expired = Object.keys(issued).filter(id => id.startsWith(launchPrefix) && issued[id] <= now);
    if (expired.length) await browser.storage.session.remove(expired);
    await browser.storage.session.set({[key]: now + 60_000});
    try {
      await openWorkspace("open", launch);
    } catch (error) {
      await browser.storage.session.remove(key);
      throw error;
    }
  }

  async function handlePage(message, sender) {
    const url = A.pageURL(message.url);
    if (!url || A.origin(sender.url) !== A.origin(url)) return;
    const id = tabID(sender.tab.id);
    if (message.type === "page.tab" && id !== null) return {id};
    if (message.type === "page.openUI" && panels.has(message.panel) && id !== null) {
      await openWorkspace(message.panel, id);
      return {};
    }
    if (message.type !== "page.load") return;
    const isEnabled = await enabled(url);
    const records = isEnabled ? await recordsFor(url) : [];
    return {enabled: isEnabled, records: records.map(({id, anchor}) => ({id, anchor}))};
  }

  async function resolveUI(message, sender, path) {
    if (path === workspaceURL && (sender.frameId === 0 || sender.frameId === undefined)) {
      const source = tabID(message.source);
      return {top: true, source, site: await siteContext(source)};
    }
    if (path !== panelURL || sender.frameId === 0 || !validToken(message.token)) return null;
    // A frame's tab ID may be omitted. The active content script still verifies
    // the random panel token against the tab identified by the routing hint.
    const source = tabID(sender.tab?.id) ?? tabID(message.source);
    const site = await siteContext(source, message.token);
    return site ? {top: false, source, site} : null;
  }

  async function handleUI(message, ui) {
    const url = ui.site?.url;
    switch (message.type) {
      case "ui.data": {
        const stored = await browser.storage.local.get(null);
        const records = Object.entries(stored)
          .filter(([key]) => key.startsWith(A.pagePrefix))
          .flatMap(([key, bucket]) => decode(bucket, key.slice(A.pagePrefix.length)));
        return {
          enabled: url ? stored[siteKey(url)] === true : false,
          url, resolved: ui.site?.resolved ?? {},
          name: ui.top || ui.site.panel === "search"
            ? archiveName(stored) : undefined,
          records: records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        };
      }
      case "ui.site":
        if (!url || typeof message.enabled !== "boolean") return;
        await browser.storage.local.set({[siteKey(url)]: message.enabled});
        return {};
      case "ui.create": {
        if (!url || (!ui.top && ui.site.panel !== "annotations") || !A.validNote(message.note)) return;
        if (!(await enabled(url))) return error("Enable annotations for this site in Settings.");
        const selection = await sendTab(ui.source, {type: "ui.selection", token: message.token});
        if (!selection || selection.url !== url || !A.validAnchor(selection.anchor) ||
            typeof selection.title !== "string") return error("Select page text before opening Annotations.");
        const now = new Date().toISOString();
        const record = {
          version: A.version, id: crypto.randomUUID(), url, title: selection.title.slice(0, 512),
          anchor: selection.anchor, note: message.note, createdAt: now, updatedAt: now
        };
        await save(url, [...await recordsFor(url), record]);
        // Clear the capture only after its record is stored.
        sendTab(ui.source, {type: "ui.saved", token: message.token}).catch(() => {});
        return {record};
      }
      case "ui.note":
      case "ui.delete": {
        const target = A.pageURL(message.url);
        if (!target || !A.validID(message.id)) return;
        if (message.type === "ui.note" && !A.validNote(message.note)) return;
        const records = await recordsFor(target);
        const index = records.findIndex(record => record.id === message.id);
        if (index < 0) return error("This annotation no longer exists.");
        if (message.type === "ui.delete") records.splice(index, 1);
        else records[index] = {...records[index], note: message.note, updatedAt: new Date().toISOString()};
        await save(target, records);
        return {};
      }
      case "ui.rename":
        if (!ui.top || !validName(message.name)) return error("Use an Archive name of 1–120 characters.");
        await browser.storage.local.set({[nameKey]: message.name});
        return {};
      case "ui.openArchive": {
        if (!ui.top && ui.site.panel !== "search") return;
        const stored = await browser.storage.local.get(nameKey);
        if (message.name !== archiveName(stored)) return error("Enter the exact Archive name in Search.");
        if (!ui.top) await openArchiveTab();
        return {opened: !ui.top};
      }
      case "ui.consumeArchive": {
        if (!ui.top || !validToken(message.launch)) return;
        const key = launchPrefix + message.launch;
        const grants = await browser.storage.session.get(key);
        if (!Object.hasOwn(grants, key)) return;
        await browser.storage.session.remove(key);
        if (grants[key] > Date.now()) return {};
        return;
      }
      case "ui.openSettings":
        if (ui.top || ui.site.panel !== "settings") return;
        await openWorkspace("settings", ui.source);
        return {};
    }
  }

  async function handle(message, sender) {
    if (!message || typeof message !== "object" || sender.id !== browser.runtime.id ||
        typeof sender.url !== "string" || typeof message.type !== "string") return;
    if (message.type.startsWith("page.") && sender.tab && sender.frameId === 0) {
      return handlePage(message, sender);
    }
    if (!message.type.startsWith("ui.")) return;
    const ui = await resolveUI(message, sender, sender.url.split(/[?#]/, 1)[0]);
    return ui ? handleUI(message, ui) : undefined;
  }

  browser.runtime.onMessage.addListener((message, sender) => {
    const response = pending.then(() => handle(message, sender));
    pending = response.catch(() => {});
    return response.then(result => result ?? error("This Thalamark control is unavailable."),
      () => error("Thalamark could not complete this action. Check website access or storage and try again."));
  });

  browser.action.onClicked.addListener(async tab => {
    const id = tabID(tab?.id);
    if (id !== null) {
      try {
        if ((await sendTab(id, {type: "ui.toggle"}))?.available) return;
      } catch {
        // Pages without Safari's site permission have no content-script receiver.
      }
    }
    await openWorkspace("settings", id);
  });
})();
