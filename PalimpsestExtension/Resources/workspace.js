"use strict";

(() => {
  if (window !== window.top) return;
  const root = document.getElementById("workspace");
  const [route, rawID] = location.hash.slice(1).split("/");
  const source = /^\d+$/.test(rawID ?? "") ? Number(rawID) : undefined;
  const request = PalimpsestUI.client(source);
  const drawer = document.createElement("main");
  drawer.id = "palimpsest-drawer";
  drawer.className = "drawer-body";
  const activity = Activity.create(drawer, {onSelect: select, onDismiss: dismiss});
  Activity.styles(document);
  Activity.fit(root, false);
  const reopen = PalimpsestUI.button("Show Palimpsest", () => {
    activity.shell.hidden = false;
    reopen.hidden = true;
    activity.focus("search");
  });
  reopen.hidden = true;
  root.append(activity.shell, reopen);
  let current;
  let dispose;

  function show(panel) {
    dispose?.();
    dispose = undefined;
    drawer.replaceChildren();
    current = panel;
    drawer.scrollTop = 0;
    activity.show(panel === "archive" ? "search" : panel);
    if (panel === "archive") dispose = ArchiveUI.mount(drawer);
    else if (panel) dispose = PalimpsestUI.mount(drawer, panel, {request, embedded: false, openArchive: () => show("archive")});
  }

  function select(panel) {
    show(current === panel || (current === "archive" && panel === "search") ? null : panel);
  }

  function dismiss() {
    show(null);
    activity.shell.hidden = true;
    reopen.hidden = false;
    reopen.focus();
  }

  show(route === "archive" || Object.hasOwn(Activity.panels, route) ? route : "search");
})();
