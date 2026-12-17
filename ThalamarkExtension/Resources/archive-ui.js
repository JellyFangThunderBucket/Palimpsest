"use strict";

globalThis.ArchiveUI = (() => {
  const U = ThalamarkUI;
  const row = PrivateNavigation.row;
  const sizes = ["B", "KB", "MB", "GB"];
  const sizeFormat = new Intl.NumberFormat(undefined, {maximumFractionDigits: 1});

  function fileSize(bytes) {
    let unit = 0;
    while (bytes >= 1000 && unit < sizes.length - 1) {
      bytes /= 1000;
      unit++;
    }
    return sizeFormat.format(bytes) + " " + sizes[unit];
  }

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
    let pickerFolder = null;
    let pending;
    let generation = 0;
    let timer;
    let running;
    let thumbnailRead;
    let disposed = false;
    let cancelRename;
    let closePreview;
    let folderID = null;
    let thumbnailView = false;

    for (const kind of ["file", "photo", "transfer"]) {
      const picker = U.input("file");
      if (kind === "photo") picker.accept = "image/*,video/*";
      // A Safari system picker may temporarily hide the tab and lock the Archive.
      picker.addEventListener("cancel", () => {
        picking = false;
        pickerFolder = null;
        if (!vault.unlocked) lock();
      });
      picker.addEventListener("change", () => {
        picking = false;
        const file = picker.files?.[0];
        picker.value = "";
        if (file && !disposed) pending = {file, kind, folderID: pickerFolder, until: Date.now() + 120_000};
        pickerFolder = null;
        if (!file || disposed) return;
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
      closePreview?.();
      cancelRename?.();
      if (!keepPicker) {
        pending = undefined;
        pickerFolder = null;
      }
      folderID = null;
      thumbnailView = false;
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
      const start = generation;
      const wasUnlocked = vault.unlocked;
      notes.textContent = "";
      running = Promise.resolve(thumbnailRead).then(() => {
        if (!disposed && start === generation) return task(start);
      }).then(message => {
        if (!disposed && start === generation) notes.textContent = message ?? "";
      }, error => {
        if (!disposed && start === generation) {
          const message = error?.message || "The Archive could not complete this action.";
          if (!vault.unlocked && wasUnlocked) lock(message);
          else notes.textContent = message;
        }
      }).finally(() => { running = undefined; });
      return running;
    }

    async function readThumbnail(id, signal) {
      // Give file actions priority and serialize vault reads with catalog changes.
      while (running || thumbnailRead) await (running ?? thumbnailRead);
      if (signal.aborted || !vault.unlocked) return;
      const start = generation;
      const read = vault.read(id);
      thumbnailRead = read.then(() => {}, () => {});
      try {
        return await read;
      } catch (error) {
        if (!disposed && start === generation && !vault.unlocked) lock(error.message);
      } finally {
        thumbnailRead = undefined;
      }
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

    function tool(label, icon, action) {
      const button = U.button(label, action);
      button.replaceChildren(Activity.icon(icon));
      button.setAttribute("aria-label", label);
      button.title = label;
      return button;
    }

    function showFiles(message, focusView = false) {
      const list = U.element("div");
      const folders = vault.folders;
      const folder = folders.find(entry => entry.id === folderID);
      const subfolders = folders.filter(entry => entry.parentID === folderID);
      const files = vault.items.filter(file => (file.folderID ?? null) === folderID);
      const controls = U.element("div");
      controls.className = "archive-file-tools";
      const views = U.element("div");
      views.setAttribute("role", "group");
      views.setAttribute("aria-label", "File view");
      function setView(value) {
        if (thumbnailView === value) return;
        thumbnailView = value;
        showFiles(undefined, true);
      }
      const textView = tool("List view", "list", () => setView(false));
      const gridView = tool("Thumbnail view", "grid", () => setView(true));
      textView.setAttribute("aria-pressed", String(!thumbnailView));
      gridView.setAttribute("aria-pressed", String(thumbnailView));
      views.append(textView, gridView);
      const add = tool("New folder", "new-folder", (_, trigger) => editFolder(null, trigger));
      add.setAttribute("aria-expanded", "false");
      controls.append(add, views);
      list.append(controls);
      if (message) {
        const status = U.status();
        status.textContent = message;
        list.append(status);
      }
      if (folder) {
        list.append(row("Parent folder", "dismiss", () => {
          folderID = folder.parentID;
          showFiles();
        }), row("Folder settings", "settings", (_, trigger) => folderSettings(folder, trigger), {submenu: true}));
      }
      if (!subfolders.length && !files.length) list.append(U.element("p", folder ? "Folder is empty." : "No files imported."));
      const entries = U.element("div");
      const targets = new Map();
      if (thumbnailView) entries.className = "archive-grid";

      function entry(name, icon, action, file) {
        const control = row(name, icon, action, {submenu: true});
        const label = control.children[1];
        const title = U.element("span", name);
        title.className = "archive-file-name";
        label.replaceChildren(title);
        control.setAttribute("aria-label", name);
        control.title = name;
        if (file) {
          const size = fileSize(file.size);
          label.append(U.element("small", size));
          control.setAttribute("aria-description", size);
        }
        if (thumbnailView) {
          const placeholder = control.firstElementChild;
          const media = U.element("span");
          media.className = "archive-thumbnail";
          media.append(placeholder);
          if (file && ArchiveImages.supports(file.mime)) {
            const image = U.element("img");
            image.alt = "";
            image.hidden = true;
            media.append(image);
            targets.set(media, {image, file, placeholder});
          }
          control.prepend(media);
        }
        entries.append(control);
      }

      for (const subfolder of subfolders) {
        entry(subfolder.name, "folder", () => {
          folderID = subfolder.id;
          showFiles();
        });
      }
      for (const file of files) entry(file.name, "file", (_, trigger) => fileActions(file, trigger), file);
      list.append(entries);
      const cleanup = ArchiveImages.loadThumbnails(targets, readThumbnail);
      navigation.open("Files", folder?.name ?? "Files", list,
        {wide: thumbnailView, menu: true, cleanup, focus: !focusView});
      if (focusView) (thumbnailView ? gridView : textView).focus({preventScroll: true});
    }

    function nameField(value, limit) {
      const name = U.input("text", limit);
      name.value = value;
      name.required = true;
      name.autocomplete = "off";
      name.spellcheck = false;
      name.enterKeyHint = "done";
      return name;
    }

    function editFolder(folder, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const name = nameField(folder?.name ?? "", 255);
      panel.append(form(folder ? "Save name" : "Create folder", [U.label("Folder name", name)], () => act(async start => {
        if (folder) await vault.renameFolder(folder.id, name.value);
        else await vault.createFolder(name.value, folderID);
        if (start === generation) showFiles(folder ? "Folder renamed." : "Folder created.");
      }, notes)), notes);
      navigation.push(folder ? "Rename folder" : "New folder", panel, {wide: true, trigger});
    }

    function folderSettings(folder, trigger) {
      const menu = U.element("div");
      menu.append(row("Rename folder", "folder", (_, control) => editFolder(folder, control), {submenu: true}),
        row("Delete empty folder", "delete", (_, control) => confirmDelete(folder, control, true),
          {submenu: true, important: true}));
      navigation.push("Folder settings", menu, {trigger});
    }

    function fileActions(item, trigger) {
      const menu = U.element("div");
      const image = ArchiveImages.supports(item.mime);
      menu.append(U.element("p", fileSize(item.size)));
      if (image || item.mime.startsWith("text/")) {
        const preview = row("Preview", "preview", (_, control) => showPreview(item, control), {submenu: !image});
        if (image) preview.setAttribute("aria-haspopup", "dialog");
        menu.append(preview);
      }
      menu.append(row("Rename or move", "folder", (_, control) => editFile(item, control), {submenu: true}),
        row("Export file", "share", (_, control) => showExport(item, control), {submenu: true}),
        U.element("hr"), row("Delete file", "delete", (_, control) => confirmDelete(item, control),
          {submenu: true, important: true}));
      navigation.push(item.name, menu, {trigger});
    }

    function editFile(item, trigger) {
      const panel = U.element("div");
      const notes = U.status();
      const name = nameField(item.name, 4096);
      const destination = U.element("select");
      destination.setAttribute("aria-label", "Folder");
      const folders = new Map(vault.folders.map(folder => [folder.id, folder]));
      function option(name, id) {
        const choice = U.element("option", name);
        choice.value = id;
        destination.append(choice);
      }
      option("Files (top level)", "");
      for (const folder of folders.values()) {
        const path = [folder.name];
        for (let parent = folders.get(folder.parentID); parent; parent = folders.get(parent.parentID)) path.push(parent.name);
        option(path.reverse().join(" / "), folder.id);
      }
      destination.value = item.folderID ?? "";
      const fields = [U.label("File name", name), U.label("Folder", destination)];
      panel.append(form("Save changes", fields, () => act(async start => {
        await vault.updateFile(item.id, name.value, destination.value || null);
        if (start === generation) showFiles("File updated.");
      }, notes)), notes);
      navigation.push("Rename or move", panel, {wide: true, trigger});
    }

    function showPreview(item, trigger) {
      if (running) return;
      if (ArchiveImages.supports(item.mime)) {
        const start = generation;
        const preview = ArchiveImages.preview(surface, item.name, () => {
          closePreview = undefined;
          if (start === generation) trigger.focus({preventScroll: true});
        });
        closePreview = preview.close;
        act(async revision => {
          const bytes = await vault.read(item.id);
          if (revision === generation) preview.show(bytes, item.mime);
        }, preview.notes);
        return;
      }
      const panel = U.element("div");
      const notes = U.status();
      panel.append(notes);
      navigation.push("Preview", panel, {wide: true, trigger});
      act(async start => {
        const bytes = await vault.read(item.id);
        if (generation !== start || !panel.isConnected) return;
        const end = Math.min(bytes.length, 128 * 1024);
        const preview = U.element("pre", new TextDecoder().decode(bytes.subarray(0, end)));
        preview.className = "file-preview";
        panel.append(preview);
        if (end < bytes.length) panel.append(U.element("p", "Preview truncated."));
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

    function confirmDelete(item, trigger, folder = false) {
      const panel = U.element("div");
      const notes = U.status();
      const confirm = U.button("Confirm deletion", () => act(async start => {
        if (folder) await vault.deleteFolder(item.id);
        else await vault.delete(item.id);
        if (start !== generation) return;
        if (folder) folderID = item.parentID;
        showFiles(folder ? "Folder deleted." : "File deleted.");
      }, notes));
      confirm.className = "important";
      panel.append(warning("Delete " + item.name + "?"), confirm, U.button("Cancel", () => navigation.back()), notes);
      navigation.push(folder ? "Delete folder" : "Delete file", panel, {wide: true, trigger});
    }

    function choose(kind) {
      if (running) return;
      picking = true;
      pickerFolder = folderID;
      pickers.get(kind).click();
    }

    function showImport() {
      const menu = U.element("div");
      const notes = U.status();
      if (pending?.until < Date.now()) pending = undefined;
      const destination = vault.folders.find(folder => folder.id === (pending ? pending.folderID : folderID));
      if (destination) menu.append(U.element("p", "Import into " + destination.name));
      menu.append(row("Import from Files", "file", () => choose("file")),
        row("Import from Photos", "photo", () => choose("photo")), U.element("hr"),
        row("Import native transfer", "import", () => choose("transfer")),
        U.element("p", "25 MiB per file. Safari may supply a different representation of a Photos asset."),
        notes);
      navigation.open("Import", "Import", menu);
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
        await vault.importFile(input.file, passphrase, input.folderID);
        if (start !== generation) return;
        pending = undefined;
        folderID = input.folderID;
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
