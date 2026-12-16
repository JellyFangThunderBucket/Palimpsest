import CommonCrypto
import CryptoKit
import Foundation
import Security
import UniformTypeIdentifiers

enum LegacyTransfer {
    static let magic = Data([0x50, 0x4C, 0x4D, 0x58, 1])
    private static let saltCount = 16
    private static let rounds: UInt32 = 600_000

    private struct Metadata: Encodable {
        let id: String
        let name: String
        let mime: String
        let nativeType: String
        let size: Int
        let importedAt: Date
    }

    static func validPassphrase(_ value: String) -> Bool {
        value.unicodeScalars.count >= 16 && value.utf8.count <= 1024
    }

    static func deriveKey(passphrase: String, salt: Data) throws -> SymmetricKey {
        let pass = Array(passphrase.utf8)
        var key = Data(repeating: 0, count: 32)
        let keyCount = key.count
        let result = pass.withUnsafeBytes { password in
            salt.withUnsafeBytes { saltBuffer in
                key.withUnsafeMutableBytes { output in
                    CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),
                                          password.baseAddress?.assumingMemoryBound(to: CChar.self), password.count,
                                          saltBuffer.baseAddress?.assumingMemoryBound(to: UInt8.self), saltBuffer.count,
                                          CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), rounds,
                                          output.baseAddress?.assumingMemoryBound(to: UInt8.self), keyCount)
                }
            }
        }
        defer { key.resetBytes(in: key.startIndex..<key.endIndex) }
        guard result == kCCSuccess else { throw ArchiveError.fileWrite }
        return SymmetricKey(data: key)
    }

    static func seal(_ item: ArchiveItem, bytes: Data, passphrase: String) throws -> Data {
        guard validPassphrase(passphrase) else { throw ArchiveError.invalidTransferPassphrase }
        guard bytes.count == item.byteCount, bytes.count <= ArchiveImport.limit else { throw ArchiveError.invalidArchive }

        var salt = Data(repeating: 0, count: saltCount)
        let result = salt.withUnsafeMutableBytes {
            guard let buffer = $0.baseAddress else { return errSecParam }
            return SecRandomCopyBytes(kSecRandomDefault, saltCount, buffer)
        }
        guard result == errSecSuccess else { throw ArchiveError.fileWrite }
        let header = magic + salt
        let key = try deriveKey(passphrase: passphrase, salt: salt)

        let mime = UTType(item.type)?.preferredMIMEType ?? "application/octet-stream"
        let metadata = Metadata(id: item.id.uuidString.lowercased(), name: item.name,
                                mime: mime.lowercased(), nativeType: item.type, size: bytes.count, importedAt: item.importedAt)
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            let formatter = ISO8601DateFormatter()
            formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            var value = encoder.singleValueContainer()
            try value.encode(formatter.string(from: date))
        }
        let info = try encoder.encode(metadata)
        guard info.count <= 32 * 1024 else { throw ArchiveError.fileWrite }
        var length = UInt32(info.count).bigEndian
        let plaintext = Data(bytes: &length, count: MemoryLayout<UInt32>.size) + info + bytes
        let box = try AES.GCM.seal(plaintext, using: key, authenticating: header)
        guard let envelope = box.combined else { throw ArchiveError.fileWrite }
        return header + envelope
    }
}
