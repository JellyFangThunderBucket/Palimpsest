import CryptoKit
import Foundation
import LocalAuthentication
import Security

enum KeychainAccess {
    private static let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "com.jellyfangthunderbucket.palimpsest.archive",
        kSecAttrAccount as String: "master-key-v1",
        kSecAttrSynchronizable as String: false
    ]

    static func configure(_ context: LAContext) throws {
        var error: NSError?
        context.localizedFallbackTitle = ""
        context.touchIDAuthenticationAllowableReuseDuration = 0
        context.localizedReason = "Unlock legacy Palimpsest files for migration."
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error),
              context.biometryType == .faceID else {
            throw ArchiveError.unavailable
        }
    }

    static func load(context: LAContext) throws -> SymmetricKey? {
        var query = item
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecReturnData as String] = true
        query[kSecUseAuthenticationContext as String] = context
        var result: CFTypeRef?
        switch SecItemCopyMatching(query as CFDictionary, &result) {
        case errSecSuccess:
            guard let data = result as? Data, data.count == 32 else { throw ArchiveError.invalidArchive }
            return SymmetricKey(data: data)
        case errSecItemNotFound: return nil
        case errSecUserCanceled: throw ArchiveError.cancelled
        default: throw ArchiveError.authenticationFailed
        }
    }

}
