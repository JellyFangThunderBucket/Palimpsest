"use strict";

(() => {
  const root = document.getElementById("panel");
  if (window === window.top) {
    root.textContent = "Open Palimpsest from Safari’s extension menu.";
    return;
  }
  const [panel, token, rawSource] = location.hash.slice(1).split("/");
  if (!["annotations", "search", "settings"].includes(panel) || !/^[0-9a-f]{32}$/.test(token ?? "") ||
      !/^\d+$/.test(rawSource ?? "") || !globalThis.browser?.runtime?.sendMessage) return;
  PalimpsestUI.mount(root, panel, {embedded: true, request: PalimpsestUI.client(Number(rawSource), token)});
})();
