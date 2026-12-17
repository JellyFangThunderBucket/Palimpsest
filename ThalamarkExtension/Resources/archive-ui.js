"use strict";

globalThis.ArchiveUI = (() => {
  const U = ThalamarkUI;
  const C = VaultCrypto;
  const row = PrivateNavigation.row;
  const images = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic", "image/heif"]);

  function filename(name) {
    const clean = name.replace(/[\/\\:\u0000-\u001f\u007f]/g, "_").trim();
    return clean && !clean.startsWith(".") ? clean : "Archive file";
  }

  function mount(root, {surface, navigation, onPrompt, onClose}) {
    const title = U.element("h1", "Archive");
    root.replaceChildren(title);
    if (window !== window.top || !globalThis.crypto?.subtle || !globalThis.indexedDB) {
      root.append(U.element("p", "Open the Archive in its own Thalamark tab in Safari."));
      return () => {};
    }
    if (browser.extension?.inIncognitoContext) {
      root.append(U.element("p", "Open the Archive in a regular Safari tab for persistent storage."));
      return () => {};
    }
    const vault = new ArchiveVault.Vault(new VaultDatabase.Database());
    const report = U.status();
    const view = U.element("div");
    const pickerHost = U.element("div");
    pickerHost.hidden = true;
    surface.append(pickerHost);
    root.append(report, view);
    const listeners = new AbortController();
    const pickers = new Map();
    let exists;
    let picking = false;
    let pending;
    let generation = 0;
    let timer;
    let running = false;
    let disposed = false;
    let cancelRename;

    for (const kind of ["file", "photo", "transfer"]) {
      const picker = U.input("file");
      if (kind === "photo") picker.accept = "image/*,video/*";
      // A Safari system picker may temporarily hide the tab and lock the Archive.
      picker.addEventListener("cancel", () => {
        picking = false;
        if (!vault.unlocked) lock();
      });
      picker.addEventListener("change", () => {
        picking = false;
        const file = picker.files?.[0];
        picker.value = "";
        if (!file || disposed) return;
        pending = {file, kind, until: Date.now() + 120_000};
        if (vault.unlocked) {
          if (kind === "transfer") showImport();
          else importPending(undefined, showImport());
        } else {
          renderLocked();
        }
      });
      pickers.set(kind, picker);
      pickerHost.append(picker);
    }

    function lock(message = "Archive locked.", keepPicker = false) {
      generation++;
      vault.lock();
      cancelRename?.();
      if (!keepPicker) pending = undefined;
      clearTimeout(timer);
      navigation.remove();
      if (!disposed && keepPicker) {
        renderLocked();
        report.textContent = message;
      } else if (!disposed) {
        onClose(message);
      }
    }

    function activity(event) {
      if (!event.isTrusted || !vault.unlocked) return;
      if (!vault.touch()) lock();
      else resetTimer();
    }

    function resetTimer() {
      clearTimeout(timer);
      timer = setTimeout(() => lock("Archive locked after inactivity."), ArchiveVault.timeout);
    }

    function act(task, notes = report) {
      if (running || disposed) return;
      running = true;
      const start = generation;
      const wasUnlocked = vault.unlocked;
      notes.textContent = "";
      return Promise.resolve().then(() => task(start)).then(message => {
        if (!disposed && start === generation) notes.textContent = message ?? "";
      }, error => {
        if (!disposed && start === generation) {
          const message = error?.message || "The Archive could not complete this action.";
          if (!vault.unlocked && wasUnlocked) lock(message);
          else notes.textContent = message;
        }
      }).finally(() => { running = false; });
    }

    function password(mode = "current-password") {
      const input = U.input("password", 1024);
      input.autocomplete = mode;
      input.spellcheck = false;
      input.required = true;
      input.enterKeyHint = "go";
      return input;
    }

    function form(buttonLabel, fields, action) {
      const node = U.element("form");
      const submit = U.element("button", buttonLabel);
      submit.type = "submit";
      node.append(...fields, submit);
      node.addEventListener("submit", event => {
        event.preventDefault();
        if (event.isTrusted) action();
      });
      return node;
    }

    function renderLocked() {
      navigation.remove();
      onPrompt(true);
      if (!view.isConnected) root.replaceChildren(title, report, view);
      view.replaceChildren();
      if (exists === undefined) return;
      const pass = password(exists ? "current-password" : "new-password");
      const confirm = exists ? null : password("new-password");
      const fields = [U.label("Passphrase", pass)];
      if (confirm) fields.push(U.label("Confirm passphrase", confirm));
      view.append(U.element("p", exists ? "Archive locked." :
        "Choose a strong, unique passphrase of at least 16 characters. A forgotten passphrase cannot be reset."));
      if (pending && pending.until >= Date.now()) view.append(U.element("p", "Unlock to finish the file import."));
      view.append(form(exists ? "Unlock" : "Create Archive", fields, () => {
        const phrase = pass.value;
        const repeated = confirm?.value;
        pass.value = "";
        if (confirm) confirm.value = "";
        if (confirm && phrase !== repeated) {
          report.textContent = "The passphrases do not match.";
          return;
        }
        act(async start => {
          await vault.unlock(phrase, !exists);
          exists = true;
          if (start !== generation || document.visibilityState === "hidden") {
            lock();
            return;
          }
          resetTimer();
          view.replaceChildren();
          root.replaceChildren();
          onPrompt(false);
          navigation.show([
            {name: "Files", icon: "folder", menu: true, action: () => showFiles()},
            {name: "Import", icon: "import", menu: true, action: () => showImport()},
            {name: "Settings", icon: "settings", menu: true, action: () => showSettings()},
            {name: "Lock", icon: "lock", action: () => lock()},
            {name: "Close", icon: "close", action: () => lock("Archive closed.")}
          ]);
          if (pending) showImport();
          else showFiles();
        });
      }));
    }

    function showFiles(message) {
      const list = U.element("div");
      const items = vault.items;
      if (message) {
        const status = U.status();
        status.textContent = message;
        list.append(status);
      }
      if (!items.length) list.append(U.element("p", "No files imported."));
      for (const item of items) {
        list.append(row(item.name, "file", (_, control) => fileActions(item, control), {submenu: true}));
      }
      navigation.open("Files", "Files", list);
    }

    function fileActions(item, trigger) {
      const menu = U.element("div");
      menu.append(U.element("p", new Intl.NumberFormat().format(item.size) + " bytes"));
      if (images.has(item.mime) || item.mime.startsWith("text/")) {
        menu.append(row("Preview", "preview", (_, control) => showPreview(item, control), {submenu: true}));
      }
      menu.append(row("Export file", "share", (_, control) => showExport(item, control), {submenu: true}),
        U.element("hr"), row("Delete file", "delete", (_, control) => showDelete(item, control),
          {submenu: true, important: true}));
      navigation.push(item.name, menu, {trigger});
    }

    function showPreview(item, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      let imageURL;
      panel.append(notes);
      navigation.push("Preview", panel, {wide: true, trigger, cleanup: () => {
        if (imageURL) URL.revokeObjectURL(imageURL);
      }});
      act(async start => {
        const bytes = await vault.read(item.id);
        if (generation !== start || !panel.isConnected) return;
        if (images.has(item.mime)) {
          const image = U.element("img");
          image.className = "file-preview";
          image.alt = item.name;
          imageURL = URL.createObjectURL(new Blob([bytes], {type: item.mime}));
          image.src = imageURL;
          panel.append(image);
        } else {
          const end = Math.min(bytes.length, 128 * 1024);
          const preview = U.element("pre", new TextDecoder().decode(bytes.subarray(0, end)));
          preview.className = "file-preview";
          panel.append(preview);
          if (end < bytes.length) panel.append(U.element("p", "Preview truncated."));
        }
      }, notes);
    }

    function warning(message) {
      const text = U.element("p", message);
      text.className = "warning";
      return text;
    }

    function showExport(item, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const download = U.element("div");
      let downloadURL;
      function revoke() {
        if (downloadURL) URL.revokeObjectURL(downloadURL);
        downloadURL = undefined;
      }
      const prepare = U.button("Prepare download", () => act(async start => {
        revoke();
        download.replaceChildren();
        const bytes = await vault.read(item.id);
        if (generation !== start || !download.isConnected) return;
        const link = U.element("a", "Download file");
        link.className = "download";
        link.download = filename(item.name);
        downloadURL = URL.createObjectURL(new Blob([bytes], {type: "application/octet-stream"}));
        link.href = downloadURL;
        download.append(link);
      }, notes));
      prepare.className = "primary";
      panel.append(warning("Export creates an unencrypted copy. Choose a destination you trust."), prepare, notes, download);
      navigation.push("Export file", panel, {wide: true, trigger, cleanup: revoke});
    }

    function showDelete(item, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const confirm = U.button("Confirm deletion", () => act(async start => {
        await vault.delete(item.id);
        if (start === generation) showFiles("File deleted.");
      }, notes));
      confirm.className = "important";
      panel.append(warning("Delete " + item.name + "?"), confirm, U.button("Cancel", () => navigation.back()), notes);
      navigation.push("Delete file", panel, {wide: true, trigger});
    }

    function choose(kind) {
      if (running) return;
      picking = true;
      pickers.get(kind).click();
    }

    function showImport() {
      const menu = U.element("div");
      const notes = U.status();
      menu.append(row("Import from Files", "file", () => choose("file")),
        row("Import from Photos", "photo", () => choose("photo")), U.element("hr"),
        row("Import native transfer", "import", () => choose("transfer")),
        U.element("p", "25 MiB per file. Safari may supply a different representation of a Photos asset."),
        notes);
      navigation.open("Import", "Import", menu);
      if (pending?.until < Date.now()) pending = undefined;
      if (pending) {
        const transfer = U.element("div");
        const status = U.status();
        if (pending.kind === "transfer") {
          const pass = password("off");
          transfer.append(form("Import encrypted transfer", [U.label("Native transfer passphrase", pass)], () => {
            const phrase = pass.value;
            pass.value = "";
            importPending(phrase, status);
          }));
        } else transfer.append(U.button("Finish import", () => importPending(undefined, status)));
        transfer.append(U.button("Cancel import", () => { pending = undefined; navigation.back(); }), status);
        navigation.push("Finish import", transfer, {wide: true});
      }
      return notes;
    }

    function importPending(passphrase, notes) {
      const input = pending;
      if (!input || input.until < Date.now()) {
        pending = undefined;
        showImport().textContent = "Choose the file again.";
        return;
      }
      act(async start => {
        await vault.importFile(input.file, passphrase);
        if (start !== generation) return;
        pending = undefined;
        showFiles(input.kind === "transfer" ? "File migrated." : "File imported.");
      }, notes);
    }

    function saveDiscoveryName(name) {
      if (!vault.touch()) return Promise.reject(new Error("The Archive locked. Unlock it and try again."));
      resetTimer();
      // This port is opened only by the authenticated settings form. It carries no key or passphrase.
      return new Promise((resolve, reject) => {
        const port = browser.runtime.connect({name: "archive-settings"});
        let settled = false;
        const finish = (error, disconnected = false) => {
          if (settled) return;
          settled = true;
          cancelRename = undefined;
          clearTimeout(deadline);
          if (!disconnected) port.disconnect();
          if (error) reject(new Error(error));
          else resolve();
        };
        const deadline = setTimeout(() => finish("The new name could not be saved."), 5000);
        cancelRename = () => finish("The Archive is locked.");
        port.onDisconnect.addListener(() => finish("The Archive settings connection closed.", true));
        port.onMessage.addListener(reply => finish(reply?.saved ? undefined : reply?.error || "The new name could not be saved."));
        try {
          port.postMessage({name});
        } catch {
          finish("The new name could not be saved.");
        }
      });
    }

    function showSettings() {
      const menu = U.element("div");
      menu.append(row("Discovery name", "search", (_, trigger) => {
        const panel = U.element("div");
        const notes = U.status();
        const name = U.input("text", 120);
        name.required = true;
        name.autocomplete = "off";
        name.autocapitalize = "none";
        name.spellcheck = false;
        name.enterKeyHint = "done";
        panel.append(form("Save name", [U.label("New discovery name", name)], () => act(async () => {
          await saveDiscoveryName(name.value.trim());
          name.value = "";
          return "Discovery name updated.";
        }, notes)), notes);
        navigation.push("Discovery name", panel, {wide: true, trigger});
      }, {submenu: true}));
      navigation.open("Settings", "Archive settings", menu);
    }

    for (const event of ["pointerdown", "keydown", "scroll"]) {
      document.addEventListener(event, activity, {capture: true, passive: true, signal: listeners.signal});
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") lock("Archive locked.", picking || !!pending);
    }, {signal: listeners.signal});
    window.addEventListener("pagehide", () => lock(), {signal: listeners.signal});
    act(async () => {
      exists = await vault.exists();
      if (!disposed) renderLocked();
    });
    return () => {
      disposed = true;
      listeners.abort();
      lock();
      pickerHost.remove();
      root.replaceChildren();
    };
  }

  return {mount};
})();
