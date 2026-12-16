import CryptoKit
import Foundation

enum ArchiveCrypto {
    enum Kind: UInt8 {
        case catalog = 1
        case file = 2
    }

    // PALM + version + kind, followed by CryptoKit's nonce, ciphertext and tag.
    // AAD authenticates the header and the file UUID (catalogs use no UUID).
    private static func header(_ kind: Kind) -> Data {
        Data([0x50, 0x41, 0x4C, 0x4D, 1, kind.rawValue])
    }

    private static func aad(_ header: Data, id: UUID?) -> Data {
        header + Data((id?.uuidString.lowercased() ?? "").utf8)
    }

    static func seal(_ plaintext: Data, key: SymmetricKey, kind: Kind, id: UUID? = nil) throws -> Data {
        let header = header(kind)
        let box = try AES.GCM.seal(plaintext, using: key, authenticating: aad(header, id: id))
        guard let combined = box.combined else { throw ArchiveError.fileWrite }
        return header + combined
    }

    static func open(_ envelope: Data, key: SymmetricKey, kind: Kind, id: UUID? = nil) throws -> Data {
        let header = header(kind)
        guard envelope.starts(with: header) else { throw ArchiveError.invalidArchive }
        let box = try AES.GCM.SealedBox(combined: envelope.dropFirst(header.count))
        return try AES.GCM.open(box, using: key, authenticating: aad(header, id: id))
    }
}
