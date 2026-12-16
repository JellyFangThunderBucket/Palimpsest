import CryptoKit
import Foundation

struct ArchiveDisk: Sendable {
    let root: URL
    private var manager: FileManager { .default }
    private var catalogURL: URL { root.appendingPathComponent("catalog.palm") }
    private var marker: URL { root.appendingPathComponent("initialized") }

    private func contents() throws -> [URL] {
        do {
            return try manager.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)
        } catch let error as CocoaError where error.code == .fileNoSuchFile || error.code == .fileReadNoSuchFile {
            return []
        }
    }

    func isEmpty() throws -> Bool { try contents().isEmpty }

    func initialize(key: SymmetricKey) throws {
        guard try isEmpty() else { throw ArchiveError.invalidArchive }
        try manager.createDirectory(at: root, withIntermediateDirectories: true,
                                    attributes: [.protectionKey: FileProtectionType.complete])
        var directory = root
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        // Preserve evidence of initialization even if the catalog write is interrupted.
        try write(Data([1]), to: marker)
        try save(ArchiveCatalog(), key: key)
    }

    func load(key: SymmetricKey, recoverOrphans: Bool = true) throws -> ArchiveCatalog {
        let envelope = try Data(contentsOf: catalogURL)
        let data = try ArchiveCrypto.open(envelope, key: key, kind: .catalog)
        let catalog = try JSONDecoder().decode(ArchiveCatalog.self, from: data)
        let ids = Set(catalog.items.map(\.id))
        guard ids.count == catalog.items.count,
              catalog.items.allSatisfy({ (0...ArchiveImport.limit).contains($0.byteCount) }) else {
            throw ArchiveError.invalidArchive
        }

        let files = try contents()
        let names = Set(files.map(\.lastPathComponent))
        guard names.contains(marker.lastPathComponent),
              ids.allSatisfy({ names.contains(fileURL($0).lastPathComponent) }) else {
            throw ArchiveError.invalidArchive
        }

        // Only prune UUID envelopes orphaned by an interrupted import or committed deletion.
        for file in files where recoverOrphans && file.pathExtension == "palm" {
            let name = file.deletingPathExtension().lastPathComponent
            if let id = UUID(uuidString: name), name == id.uuidString.lowercased(), !ids.contains(id) {
                try? manager.removeItem(at: file)
            }
        }
        return catalog
    }

    func insert(_ input: ArchiveImport, into catalog: ArchiveCatalog, key: SymmetricKey) throws -> ArchiveCatalog {
        guard input.bytes.count <= ArchiveImport.limit else { throw ArchiveError.tooLarge }
        let item = ArchiveItem(id: UUID(), name: input.name, type: input.type,
                               byteCount: input.bytes.count, importedAt: .now)
        let url = fileURL(item.id)
        let sealed = try ArchiveCrypto.seal(input.bytes, key: key, kind: .file, id: item.id)
        try write(sealed, to: url)
        var updated = catalog
        updated.items.insert(item, at: 0)
        do {
            try save(updated, key: key)
        } catch {
            try? manager.removeItem(at: url)
            throw error
        }
        return updated
    }

    func read(_ item: ArchiveItem, key: SymmetricKey) throws -> Data {
        let data = try Data(contentsOf: fileURL(item.id))
        let bytes = try ArchiveCrypto.open(data, key: key, kind: .file, id: item.id)
        guard bytes.count == item.byteCount else { throw ArchiveError.invalidArchive }
        return bytes
    }

    func delete(_ item: ArchiveItem, from catalog: ArchiveCatalog,
                key: SymmetricKey) throws -> (catalog: ArchiveCatalog, cleaned: Bool) {
        var updated = catalog
        updated.items.removeAll { $0.id == item.id }
        try save(updated, key: key)
        do {
            try manager.removeItem(at: fileURL(item.id))
            return (updated, true)
        } catch {
            return (updated, false)
        }
    }

    private func save(_ catalog: ArchiveCatalog, key: SymmetricKey) throws {
        let data = try JSONEncoder().encode(catalog)
        try write(ArchiveCrypto.seal(data, key: key, kind: .catalog), to: catalogURL)
    }

    private func write(_ data: Data, to url: URL) throws {
        try data.write(to: url, options: [.atomic, .completeFileProtection])
    }

    private func fileURL(_ id: UUID) -> URL {
        root.appendingPathComponent(id.uuidString.lowercased() + ".palm")
    }
}

// Keep the key-creation decision separate from biometric APIs so it can be tested
// without granting a simulator or test key access to the production Keychain.
enum ArchiveAccess {
    static func open(disk: ArchiveDisk, initialize: Bool, loadKey: () throws -> SymmetricKey?,
                     createKey: () throws -> SymmetricKey) throws -> (SymmetricKey, ArchiveCatalog) {
        let empty = try disk.isEmpty()
        let existingKey = try loadKey()
        if initialize && empty {
            let key = try existingKey ?? createKey()
            try disk.initialize(key: key)
            return (key, ArchiveCatalog())
        }
        guard let existingKey else { throw ArchiveError.missingKey }
        return (existingKey, try disk.load(key: existingKey))
    }
}
