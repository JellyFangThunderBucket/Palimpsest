"use strict";

globalThis.AnnotationData = (() => {
  const version = 1;
  const pagePrefix = "annotations:v1:";
  const sitePrefix = "site:v1:";
  const quoteLimit = 12000;
  const noteLimit = 12000;
  const contextLength = 48;

  function pageURL(value) {
    if (typeof value !== "string" || value.length > 8192) return null;
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) return null;
      url.username = "";
      url.password = "";
      return url.href;
    } catch {
      return null;
    }
  }

  function origin(value) {
    const url = pageURL(value);
    return url ? new URL(url).origin : null;
  }

  function validID(value) {
    return typeof value === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
  }

  function validAnchor(a) {
    return a && typeof a.exact === "string" && a.exact.trim() && a.exact.length <= quoteLimit &&
      typeof a.prefix === "string" && a.prefix.length <= contextLength &&
      typeof a.suffix === "string" && a.suffix.length <= contextLength &&
      Number.isSafeInteger(a.start) && a.start >= 0 && Number.isSafeInteger(a.end) &&
      a.end - a.start === a.exact.length;
  }

  function validNote(value) { return typeof value === "string" && value.length <= noteLimit; }

  function decodeBucket(bucket, url) {
    if (bucket?.version !== version || !Array.isArray(bucket.records) ||
        bucket.records.some(r => r?.version !== version || r.url !== url || !validID(r.id) ||
          typeof r.title !== "string" || !validAnchor(r.anchor) || !validNote(r.note) ||
          typeof r.createdAt !== "string" || typeof r.updatedAt !== "string")) {
      throw new Error("Stored annotations could not be read.");
    }
    return bucket.records;
  }

  function anchors(records) { return records.map(({id, anchor}) => ({id, anchor})); }

  function matches(record, query) {
    const needle = query.trim().toLowerCase();
    return [record.url, record.title, record.anchor.exact, record.note]
      .some(value => value.toLowerCase().includes(needle));
  }

  return {version, pagePrefix, sitePrefix, quoteLimit, noteLimit, contextLength,
    pageURL, origin, validID, validAnchor, validNote, decodeBucket, anchors, matches};
})();

if (typeof module !== "undefined") module.exports = globalThis.AnnotationData;
