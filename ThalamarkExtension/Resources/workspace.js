"use strict";

(() => {
  if (window !== window.top) return;
  const root = document.getElementById("workspace");
  const [route, value] = location.hash.slice(1).split("/");
  const source = Object.hasOwn(Activity.panels, route) && /^\d+$/.test(value ?? "") ? Number(value) : undefined;
  const request = ThalamarkUI.client(source);
  const drawer = document.createElement("main");
  drawer.id = "thalamark-drawer";
  drawer.className = "drawer-body";
  const activity = Activity.create(drawer, {onSelect: select, onDismiss: dismiss});
  Activity.styles(document);
  Activity.fit(root, false);
  const reopen = ThalamarkUI.button("Show Thalamark", () => {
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
    else if (panel) dispose = ThalamarkUI.mount(drawer, panel, {request, embedded: false, openArchive: () => show("archive")});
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

  if (route === "open") {
    // The address is a one-time navigation receipt. Archive authentication is separate.
    request("ui.consumeArchive", {launch: value}).then(() => {
      if (!current && !activity.shell.hidden) show("archive");
    }, () => {
      if (!current && !activity.shell.hidden) show("search");
    }).finally(() => {
      history.replaceState(null, "", "#search");
    });
  } else {
    show(Object.hasOwn(Activity.panels, route) ? route : "search");
  }
})();
