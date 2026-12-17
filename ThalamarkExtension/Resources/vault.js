"use strict";

globalThis.ArchiveVault = (() => {
  const C = globalThis.VaultCrypto ?? require("./vault-crypto.js");
  const {Conflict} = globalThis.VaultDatabase ?? require("./vault-db.js");
  const timeout = 60_000;
  const folderNameLimit = 255;
  const invalid = "The encrypted Archive could not be verified. Its data has been preserved.";

  function validHeader(header) {
    return header?.version === C.version && Number.isSafeInteger(header.revision) && header.revision >= 0 &&
      C.bytes(header.salt).length === C.saltBytes && C.bytes(header.catalog).length >= C.ivBytes + C.tagBytes;
  }

  function validName(name, limit) {
    return typeof name === "string" && name.trim().length > 0 && name.length <= limit &&
      !/[\u0000-\u001f\u007f]/.test(name);
  }

  function decodeCatalog(clear, ids) {
    const value = JSON.parse(C.decoder.decode(clear));
    // Existing Archives store their file list directly in the encrypted catalog.
    const {files, folders} = Array.isArray(value) ? {files: value, folders: []} : value;
    const expected = new Set(ids);
    if (!Array.isArray(files) || files.length !== expected.size || !Array.isArray(folders)) throw new Error();
    const byID = new Map();
    for (const folder of folders) {
      if (!folder || !C.validID(folder.id) || !validName(folder.name, folderNameLimit) ||
          (folder.parentID !== null && !C.validID(folder.parentID)) ||
          byID.has(folder.id) || expected.has(folder.id)) throw new Error();
      byID.set(folder.id, folder);
    }
    const checked = new Set([null]);
    for (const {id} of folders) {
      const path = new Set();
      let current = id;
      while (!checked.has(current)) {
        if (!byID.has(current) || path.has(current)) throw new Error();
        path.add(current);
        current = byID.get(current).parentID ?? null;
      }
      for (const parent of path) checked.add(parent);
    }
    if (!files.every(file => C.validMetadata(file) && expected.delete(file.id) &&
        (file.folderID == null || byID.has(file.folderID)))) throw new Error();
    return {files, folders};
  }

  class Vault {
    #db;
    #key;
    #header;
    #catalog = {files: [], folders: []};
    #epoch = 0;
    #deadline = 0;
    #busy = false;

    constructor(database) { this.#db = database; }
    get unlocked() { return !!this.#key; }
    get items() { return this.#catalog.files.map(file => ({...file})); }
    get folders() { return this.#catalog.folders.map(folder => ({...folder})); }

    async exists() {
      const {header, ids} = await this.#db.snapshot();
      if (header === undefined && ids.length) throw new Error(invalid);
      return header !== undefined;
    }

    lock() {
      this.#epoch++;
      this.#key = undefined;
      this.#header = undefined;
      this.#catalog = {files: [], folders: []};
      this.#deadline = 0;
    }

    touch() {
      if (!this.#key || Date.now() >= this.#deadline) {
        if (this.#key) this.lock();
        return false;
      }
      this.#deadline = Date.now() + timeout;
      return true;
    }

    #active(epoch) {
      if (epoch !== this.#epoch || !this.#key || Date.now() >= this.#deadline) {
        if (epoch === this.#epoch) this.lock();
        throw new Error("The Archive locked. Unlock it and try again.");
      }
    }

    async #run(operation) {
      if (this.#busy) throw new Error("Wait for the current Archive operation to finish.");
      this.#busy = true;
      try {
        return await operation(this.#epoch);
      } finally {
        this.#busy = false;
      }
    }

    async unlock(passphrase, initialize = false) {
      return this.#run(async epoch => {
        if (this.#key) throw new Error("The Archive is already unlocked.");
        const {header, ids} = await this.#db.snapshot();
        let key;
        let head;
        let catalog;
        const current = () => {
          if (epoch !== this.#epoch) throw new Error("The Archive locked. Unlock it and try again.");
        };
        if (initialize && header === undefined && ids.length === 0) {
          if (!C.validPassphrase(passphrase)) {
            throw new Error("Use a strong passphrase of at least 16 characters and at most 1,024 UTF-8 bytes.");
          }
          const salt = C.random(C.saltBytes);
          key = await C.derive(passphrase, salt);
          catalog = {files: [], folders: []};
          head = await this.#sealCatalog(catalog, key, salt, 0);
          current();
          await this.#db.commit(null, head, null, current);
        } else {
          if (initialize) throw new Error("An Archive already exists or its storage is incomplete.");
          if (header === undefined) throw new Error(ids.length ? invalid : "Set up the Archive first.");
          try {
            if (!validHeader(header)) throw new Error();
            key = await C.derive(passphrase, header.salt);
            const clear = await C.unseal(key, header.catalog, C.aad("catalog", header.revision));
            catalog = decodeCatalog(clear, ids);
            head = header;
          } catch {
            throw new Error("The passphrase was incorrect or the encrypted Archive could not be verified.");
          }
        }
        current();
        this.#header = head;
        this.#key = key;
        this.#catalog = catalog;
        this.#deadline = Date.now() + timeout;
      });
    }

    async #sealCatalog(entries, key, salt, revision) {
      const value = entries.folders.length ? entries : entries.files;
      const catalog = await C.seal(key, C.encoder.encode(JSON.stringify(value)), C.aad("catalog", revision));
      return {version: C.version, revision, salt, catalog};
    }

    async #commit(epoch, entries, change) {
      this.#active(epoch);
      const head = this.#header;
      const next = await this.#sealCatalog(entries, this.#key, head.salt, head.revision + 1);
      this.#active(epoch);
      try {
        await this.#db.commit(head, next, change, () => this.#active(epoch));
      } catch (error) {
        if (error instanceof Conflict) this.lock();
        throw error;
      }
      this.#active(epoch);
      this.#header = next;
      this.#catalog = entries;
    }

    #folder(id) {
      const folder = this.#catalog.folders.find(entry => entry.id === id);
      if (!folder) throw new Error("The folder is unavailable.");
      return folder;
    }

    #folderName(name, parentID, id) {
      if (!validName(name, folderNameLimit)) throw new Error("Enter a valid folder name.");
      const clean = name.trim();
      if (this.#catalog.folders.some(folder => folder.parentID === parentID && folder.name === clean && folder.id !== id)) {
        throw new Error("A folder with that name already exists here.");
      }
      return clean;
    }

    async createFolder(name, parentID = null) {
      return this.#run(async epoch => {
        this.#active(epoch);
        if (parentID !== null) this.#folder(parentID);
        const folder = {id: crypto.randomUUID(), name: this.#folderName(name, parentID), parentID};
        await this.#commit(epoch, {...this.#catalog, folders: [...this.#catalog.folders, folder]});
      });
    }

    async renameFolder(id, name) {
      return this.#run(async epoch => {
        this.#active(epoch);
        const folder = this.#folder(id);
        const clean = this.#folderName(name, folder.parentID, id);
        const folders = this.#catalog.folders.map(entry => entry.id === id ? {...entry, name: clean} : entry);
        await this.#commit(epoch, {...this.#catalog, folders});
      });
    }

    async deleteFolder(id) {
      return this.#run(async epoch => {
        this.#active(epoch);
        this.#folder(id);
        if (this.#catalog.folders.some(folder => folder.parentID === id) ||
            this.#catalog.files.some(file => file.folderID === id)) throw new Error("Empty the folder before deleting it.");
        const folders = this.#catalog.folders.filter(folder => folder.id !== id);
        await this.#commit(epoch, {...this.#catalog, folders});
      });
    }

    async updateFile(id, name, folderID) {
      return this.#run(async epoch => {
        this.#active(epoch);
        if (folderID != null) this.#folder(folderID);
        const original = this.#catalog.files.find(file => file.id === id);
        if (!original) throw new Error("The file is unavailable.");
        if (name !== original.name && !validName(name, 4096)) throw new Error("Enter a valid file name.");
        const clean = name === original.name ? name : name.trim();
        if (clean === original.name && (original.folderID ?? null) === (folderID ?? null)) return;
        const files = this.#catalog.files.map(file => file === original ?
          {...file, name: clean, folderID: folderID ?? undefined} : file);
        await this.#commit(epoch, {...this.#catalog, files});
      });
    }

    async importFile(file, transferPassphrase, folderID = null) {
      return this.#run(async epoch => {
        this.#active(epoch);
        if (folderID !== null) this.#folder(folderID);
        const migrating = transferPassphrase !== undefined;
        if (file.size > (migrating ? C.transferLimit : C.fileLimit)) {
          throw new Error(migrating ? "The native transfer exceeds the supported size." : "Files must be 25 MiB or smaller.");
        }
        const buffer = await file.arrayBuffer();
        this.#active(epoch);
        let contents = new Uint8Array(buffer);
        const mime = !file.type && /\.(?:txt|text|md|csv|log)$/i.test(file.name) ? "text/plain" : C.safeMIME(file.type);
        let item = {name: file.name, mime, size: contents.length, importedAt: new Date().toISOString()};
        if (migrating) {
          const transfer = await C.openTransfer(buffer, transferPassphrase);
          this.#active(epoch);
          item = transfer.record;
          contents = transfer.contents;
          if (this.#catalog.files.some(entry => entry.nativeID === item.nativeID)) {
            throw new Error("This native file has already been migrated to this Archive.");
          }
        }
        item.id = crypto.randomUUID();
        if (folderID !== null) item.folderID = folderID;
        if (!C.validMetadata(item)) throw new Error("The selected file information is unsupported or the file is too large.");
        const ciphertext = await C.seal(this.#key, contents, C.aad("file", item.id));
        const files = [item, ...this.#catalog.files];
        await this.#commit(epoch, {...this.#catalog, files}, {id: item.id, ciphertext});
      });
    }

    async read(id) {
      return this.#run(async epoch => {
        this.#active(epoch);
        const item = this.#catalog.files.find(value => value.id === id);
        if (!item) throw new Error("The file is unavailable.");
        let bytes;
        try {
          const ciphertext = await this.#db.read(this.#header, id);
          this.#active(epoch);
          bytes = await C.unseal(this.#key, ciphertext, C.aad("file", id));
          if (bytes.length !== item.size) throw new Error();
        } catch (error) {
          if (epoch !== this.#epoch) throw error;
          this.lock();
          if (error instanceof Conflict) throw error;
          throw new Error(invalid);
        }
        this.#active(epoch);
        return bytes;
      });
    }

    async delete(id) {
      return this.#run(async epoch => {
        this.#active(epoch);
        const files = this.#catalog.files.filter(item => item.id !== id);
        if (files.length === this.#catalog.files.length) throw new Error("The file is unavailable.");
        await this.#commit(epoch, {...this.#catalog, files}, {id});
      });
    }
  }

  return {Vault, timeout};
})();

if (typeof module !== "undefined") module.exports = globalThis.ArchiveVault;
