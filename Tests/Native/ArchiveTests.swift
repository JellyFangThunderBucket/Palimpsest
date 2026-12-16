import CryptoKit
import Foundation
import XCTest

final class ArchiveTests: XCTestCase {
    private var directory: URL!
    private var disk: ArchiveDisk!
    private var key: SymmetricKey!
    private let bytes = Data("Known plaintext fixture 6f973d: Palimpsest".utf8)

    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        disk = ArchiveDisk(root: directory.appendingPathComponent("vault"))
        key = SymmetricKey(size: .bits256)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: directory)
    }

    func testAuthenticatedEnvelopeBindsVersionKindAndID() throws {
        let id = UUID()
        let sealed = try ArchiveCrypto.seal(bytes, key: key, kind: .file, id: id)
        XCTAssertNotEqual(sealed, try ArchiveCrypto.seal(bytes, key: key, kind: .file, id: id))
        XCTAssertEqual(try ArchiveCrypto.open(sealed, key: key, kind: .file, id: id), bytes)
        XCTAssertThrowsError(try ArchiveCrypto.open(sealed, key: key, kind: .file, id: UUID()))
        XCTAssertThrowsError(try ArchiveCrypto.open(sealed, key: key, kind: .catalog))
        for offset in [4, sealed.count - 1] {
            var tampered = sealed
            tampered[offset] ^= 1
            XCTAssertThrowsError(try ArchiveCrypto.open(tampered, key: key, kind: .file, id: id))
        }
    }

    func testPersistedVaultRoundTripAndDeletion() throws {
        try disk.initialize(key: key)
        let input = ArchiveImport(name: "Original test filename.txt", type: "public.plain-text", bytes: bytes)
        let catalog = try disk.insert(input, into: disk.load(key: key), key: key)
        let item = try XCTUnwrap(catalog.items.first)
        XCTAssertEqual(try ArchiveDisk(root: disk.root).load(key: key), catalog)
        XCTAssertEqual(try disk.read(item, key: key), bytes)

        for url in try FileManager.default.contentsOfDirectory(at: disk.root, includingPropertiesForKeys: nil) {
            let contents = try Data(contentsOf: url)
            XCTAssertNil(contents.range(of: bytes))
            XCTAssertNil(contents.range(of: Data(input.name.utf8)))
            XCTAssertFalse(url.path.contains(input.name))
        }
        let deletion = try disk.delete(item, from: catalog, key: key)
        XCTAssertTrue(deletion.cleaned)
        XCTAssertTrue(try disk.load(key: key).items.isEmpty)
        XCTAssertThrowsError(try disk.read(item, key: key))
    }

    func testMissingKeyAndInvalidCatalogFailClosed() throws {
        try disk.initialize(key: key)
        XCTAssertThrowsError(try ArchiveAccess.open(disk: disk, initialize: true, loadKey: { nil }) {
            XCTFail("An existing Archive must never get a replacement key.")
            return self.key
        })
        let index = disk.root.appendingPathComponent("catalog.palm")
        var ciphertext = try Data(contentsOf: index)
        ciphertext[ciphertext.count - 1] ^= 1
        try ciphertext.write(to: index)
        XCTAssertThrowsError(try disk.load(key: key))
        XCTAssertEqual(try Data(contentsOf: index), ciphertext)
    }

    func testInterruptedImportAndCatalogWriteFailure() throws {
        try disk.initialize(key: key)
        let orphan = disk.root.appendingPathComponent(UUID().uuidString.lowercased() + ".palm")
        try ArchiveCrypto.seal(bytes, key: key, kind: .file, id: UUID()).write(to: orphan)
        XCTAssertTrue(try disk.load(key: key).items.isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: orphan.path))

        let index = disk.root.appendingPathComponent("catalog.palm")
        try FileManager.default.removeItem(at: index)
        try FileManager.default.createDirectory(at: index, withIntermediateDirectories: false)
        try bytes.write(to: index.appendingPathComponent("blocked"))
        let input = ArchiveImport(name: "candidate.txt", type: "public.plain-text", bytes: bytes)
        XCTAssertThrowsError(try disk.insert(input, into: ArchiveCatalog(), key: key))
        let names = try FileManager.default.contentsOfDirectory(atPath: disk.root.path)
        XCTAssertEqual(Set(names), Set(["catalog.palm", "initialized"]))
    }

    func testRejectsOversizedFileBeforeReading() throws {
        let large = directory.appendingPathComponent("large.bin")
        XCTAssertTrue(FileManager.default.createFile(atPath: large.path, contents: nil))
        let handle = try FileHandle(forWritingTo: large)
        try handle.truncate(atOffset: UInt64(ArchiveImport.limit + 1))
        try handle.close()
        XCTAssertThrowsError(try ArchiveImport.readBytes(from: large)) { error in
            guard case ArchiveError.tooLarge = error else { return XCTFail("Wrong import error") }
        }
    }
    func testLegacyMigrationReadLeavesOrphansUntouched() throws {
        try disk.initialize(key: key)
        let orphan = disk.root.appendingPathComponent(UUID().uuidString.lowercased() + ".palm")
        try bytes.write(to: orphan)
        XCTAssertTrue(try disk.load(key: key, recoverOrphans: false).items.isEmpty)
        XCTAssertEqual(try Data(contentsOf: orphan), bytes)
    }

    func testEncryptedTransferFormatAndInteroperableKeyDerivation() throws {
        let phrase = "transfer test 🧭 passphrase"
        let key = try LegacyTransfer.deriveKey(passphrase: phrase, salt: Data(0..<16))
        let hex = key.withUnsafeBytes { $0.map { String(format: "%02x", $0) }.joined() }
        XCTAssertEqual(hex, "3b1c720ed77e804821cf3ecdd9b788017a4e5abd6900765e7797f6ca2e6ebfd1")

        let item = ArchiveItem(id: UUID(), name: "Legacy letter.txt", type: "public.plain-text",
                               byteCount: bytes.count, importedAt: Date(timeIntervalSince1970: 0))
        let transfer = try LegacyTransfer.seal(item, bytes: bytes, passphrase: phrase)
        XCTAssertTrue(transfer.starts(with: LegacyTransfer.magic))
        XCTAssertNil(transfer.range(of: bytes))
        XCTAssertNil(transfer.range(of: Data(item.name.utf8)))

        let header = transfer.prefix(21)
        let salt = header.dropFirst(LegacyTransfer.magic.count)
        let storedKey = try LegacyTransfer.deriveKey(passphrase: phrase, salt: Data(salt))
        let box = try AES.GCM.SealedBox(combined: transfer.dropFirst(header.count))
        let clear = try AES.GCM.open(box, using: storedKey, authenticating: header)
        let length = clear.prefix(4).reduce(0) { $0 * 256 + Int($1) }
        let metadata = try XCTUnwrap(JSONSerialization.jsonObject(with: clear.dropFirst(4).prefix(length)) as? [String: Any])
        XCTAssertEqual(metadata["id"] as? String, item.id.uuidString.lowercased())
        XCTAssertEqual(metadata["name"] as? String, item.name)
        XCTAssertEqual(metadata["mime"] as? String, "text/plain")
        XCTAssertEqual(metadata["nativeType"] as? String, "public.plain-text")
        XCTAssertEqual(metadata["importedAt"] as? String, "1970-01-01T00:00:00.000Z")
        XCTAssertEqual(clear.dropFirst(length + 4), bytes)
    }

}
