"use strict";

globalThis.Anchors = (() => {
  const {contextLength, quoteLimit, validAnchor} = globalThis.AnnotationData ??
    require("./annotations.js");
  const excluded = "script,style,noscript,template,textarea,input,select,button,option,iframe,object,embed,canvas,[hidden],[aria-hidden=true],[contenteditable],[data-palimpsest-ui]";
  const block = "address,article,aside,blockquote,dd,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,td,th,tr,ul";

  function makeIndex(root) {
    const document = root.ownerDocument;
    const entries = [];
    const parts = [];
    let length = 0;
    let lastBlock = null;
    let gap = false;
    const walker = document.createTreeWalker(root, 5, { // SHOW_ELEMENT | SHOW_TEXT
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.hasAttribute("data-palimpsest-ui")) return 2;
          if (node.matches(excluded) || node.isContentEditable) {
            gap = true;
            return 2; // FILTER_REJECT prunes the subtree.
          }
          if (node.localName === "br") gap = true;
          return 3;
        }
        return node.data ? 1 : 3;
      }
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      const container = parent.closest(block);
      if (length && (gap || container !== lastBlock)) {
        parts.push("\n");
        length++;
      }
      const start = length;
      parts.push(node.data);
      length += node.length;
      entries.push({node, start, end: length});
      lastBlock = container;
      gap = false;
    }
    return {text: parts.join(""), entries};
  }

  function capture(index, range) {
    if (!range || range.collapsed) return null;
    if ([range.startContainer, range.endContainer].some(node => {
      const element = node.nodeType === 1 ? node : node.parentElement;
      return !element || element.isContentEditable || element.closest(excluded);
    })) return null;

    let start;
    let end;
    for (const entry of index.entries) {
      if (!range.intersectsNode(entry.node)) continue;
      const left = entry.node === range.startContainer ? range.startOffset : 0;
      const right = entry.node === range.endContainer ? range.endOffset : entry.node.length;
      if (left >= right) continue;
      start ??= entry.start + left;
      end = entry.start + right;
    }
    if (start === undefined || end - start > quoteLimit) return null;
    const exact = index.text.slice(start, end);
    if (!exact.trim()) return null;
    return {
      start, end, exact,
      prefix: index.text.slice(Math.max(0, start - contextLength), start),
      suffix: index.text.slice(end, end + contextLength)
    };
  }

  function resolve(text, anchor) {
    if (!validAnchor(anchor)) return null;
    const {exact, prefix, suffix, start} = anchor;
    const atSavedPosition = text.startsWith(exact, start);
    const hits = [];
    for (let found = text.indexOf(exact); found !== -1; found = text.indexOf(exact, found + 1)) {
      hits.push(found);
      if (hits.length > 1000) return null;
    }
    if (hits.length === 0) return null;
    if (hits.length === 1) {
      const found = hits[0];
      const end = found + exact.length;
      // A short moved quote needs adjacent context to distinguish it from a coincidental match.
      if (!atSavedPosition && exact.trim().length < 16 &&
          !(prefix && found >= prefix.length && text.startsWith(prefix, found - prefix.length)) &&
          !(suffix && text.startsWith(suffix, end))) return null;
      return {start: found, end};
    }

    // Position cannot break a tie between copies with the same context.
    let best = null;
    let bestScore = 0;
    let tied = false;
    for (const found of hits) {
      const left = text.slice(Math.max(0, found - prefix.length), found);
      const right = text.slice(found + exact.length, found + exact.length + suffix.length);
      const score = (prefix && left === prefix ? 1 : 0) + (suffix && right === suffix ? 1 : 0);
      if (score > bestScore) {
        best = found;
        bestScore = score;
        tied = false;
      } else if (score === bestScore) {
        tied = true;
      }
    }
    return best === null || tied ? null : {start: best, end: best + exact.length};
  }

  function ranges(index, position) {
    const result = [];
    // Find the first intersecting entry without rescanning the page for each annotation.
    let low = 0;
    let high = index.entries.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (index.entries[mid].end <= position.start) low = mid + 1;
      else high = mid;
    }
    for (let i = low; i < index.entries.length; i++) {
      const {node, start, end} = index.entries[i];
      if (start >= position.end) break;
      const range = node.ownerDocument.createRange();
      range.setStart(node, Math.max(start, position.start) - start);
      range.setEnd(node, Math.min(end, position.end) - start);
      result.push(range);
    }
    return result;
  }

  return {makeIndex, capture, resolve, ranges};
})();

if (typeof module !== "undefined") module.exports = globalThis.Anchors;
