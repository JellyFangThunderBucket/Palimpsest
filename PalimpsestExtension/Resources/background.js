"use strict";

(() => {
  const A = AnnotationData;
  const popup = browser.runtime.getURL("popup.html");
  let pending = Promise.resolve();

  function pageKey(url) { return A.pagePrefix + url; }
  function siteKey(url) { return A.sitePrefix + A.origin(url); }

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

  function uuid() {
    // getRandomValues also works for content originating on ordinary HTTP sites.
    return crypto.randomUUID();
  }

  async function handle(message, sender) {
    if (!message || typeof message !== "object" || sender.id !== browser.runtime.id) return;
    const url = A.pageURL(message.url);
    const fromPopup = sender.url === popup && !sender.tab;
    const fromPage = url && sender.tab && sender.frameId === 0 &&
      A.origin(sender.url) === A.origin(url);
    if (fromPage) {
      const isEnabled = await enabled(url);
      if (message.type === "page.load") {
        return {enabled: isEnabled, records: isEnabled ? await recordsFor(url) : []};
      }
      if (message.type !== "page.create" || !isEnabled || !A.validAnchor(message.anchor) ||
          !A.validNote(message.note) || typeof message.title !== "string") return;
      const records = await recordsFor(url);
      const now = new Date().toISOString();
      const record = {
        version: A.version, id: uuid(), url, title: message.title.slice(0, 512),
        anchor: message.anchor, note: message.note, createdAt: now, updatedAt: now
      };
      await save(url, [...records, record]);
      return {record};
    }
    if (!fromPopup) return;

    if (message.type === "popup.list") {
      const items = await browser.storage.local.get(null);
      const records = Object.entries(items)
        .filter(([key]) => key.startsWith(A.pagePrefix))
        .flatMap(([key, bucket]) => decode(bucket, key.slice(A.pagePrefix.length)));
      return {enabled: url ? items[siteKey(url)] === true : false,
        records: records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))};
    }
    if (!url) return;
    if (message.type === "popup.site" && typeof message.enabled === "boolean") {
      await browser.storage.local.set({[siteKey(url)]: message.enabled});
      return {};
    }
    if (!["popup.note", "popup.delete"].includes(message.type) || !A.validID(message.id)) return;
    if (message.type === "popup.note" && !A.validNote(message.note)) return;
    const records = await recordsFor(url);
    const index = records.findIndex(record => record.id === message.id);
    if (index < 0) throw new Error("This annotation no longer exists.");
    if (message.type === "popup.delete") records.splice(index, 1);
    else records[index] = {...records[index], note: message.note, updatedAt: new Date().toISOString()};
    await save(url, records);
    return {};
  }

  browser.runtime.onMessage.addListener((message, sender) => {
    // Serialize the read/modify/write operations in this extension process.
    const response = pending.then(() => handle(message, sender));
    pending = response.catch(() => {});
    return response.then(result => result ?? {error: "Invalid or unavailable annotation action."},
      () => ({error: "Annotation storage could not complete this action."}));
  });
})();
