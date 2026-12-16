import CryptoKit
@preconcurrency import LocalAuthentication
import SwiftUI
import UIKit

@MainActor
final class ArchiveStore: ObservableObject {
    @Published private(set) var unlocked = false
    @Published private(set) var authenticating = false
    @Published private(set) var hasLegacyData = false
    @Published private(set) var items: [ArchiveItem] = []
    @Published private(set) var session = UUID()
    @Published var message: String?

    private let disk: ArchiveDisk
    private var key: SymmetricKey?
    private var context: LAContext?
    private var timer: Task<Void, Never>?
    private var deadline: ContinuousClock.Instant?
    private let clock = ContinuousClock()
    private let timeout: Duration = .seconds(60)

    init() {
        let base = URL.applicationSupportDirectory
        disk = ArchiveDisk(root: base.appendingPathComponent("Archive-v1", isDirectory: true))
        refreshLegacyStatus()
    }

    func refreshLegacyStatus() {
        hasLegacyData = (try? disk.isEmpty()) != true
    }

    func unlockLegacy() async {
        guard !unlocked, !authenticating, UIApplication.shared.isProtectedDataAvailable else { return }
        let currentSession = session
        let context = LAContext()
        self.context = context
        authenticating = true
        message = nil
        defer {
            context.invalidate()
            if self.context === context {
                self.context = nil
                authenticating = false
                refreshLegacyStatus()
            }
        }

        do {
            try KeychainAccess.configure(context)
            guard currentSession == session else { return }

            let disk = self.disk
            let result: (SymmetricKey, ArchiveCatalog) = try await withCheckedThrowingContinuation { continuation in
                DispatchQueue.global(qos: .userInitiated).async {
                    continuation.resume(with: Result {
                        guard let key = try KeychainAccess.load(context: context) else {
                            throw ArchiveError.missingKey
                        }
                        return (key, try disk.load(key: key, recoverOrphans: false))
                    })
                }
            }
            guard currentSession == session, UIApplication.shared.isProtectedDataAvailable else { return }
            key = result.0
            items = result.1.items
            unlocked = true
            touch()
        } catch {
            guard currentSession == session else { return }
            message = (error as? ArchiveError ?? .invalidArchive).localizedDescription
        }
    }

    func lock() {
        session = UUID()
        context?.invalidate()
        // Keep the in-flight operation serialized until its continuation completes.
        timer?.cancel()
        timer = nil
        deadline = nil
        unlocked = false
        key = nil
        items = []
        message = nil
    }

    func touch() {
        guard unlocked else { return }
        if let deadline, clock.now >= deadline {
            lock()
            return
        }
        timer?.cancel()
        let expiry = clock.now + timeout
        deadline = expiry
        timer = Task { [weak self, clock] in
            do {
                try await clock.sleep(until: expiry)
                self?.lock()
            } catch is CancellationError {
                return
            } catch {
                self?.lock()
            }
        }
    }

    func makeTransfer(_ item: ArchiveItem, passphrase: String) async throws -> ArchiveExport {
        guard LegacyTransfer.validPassphrase(passphrase) else { throw ArchiveError.invalidTransferPassphrase }
        let currentSession = session
        let bytes = try read(item)
        let encrypted = try await Task.detached(priority: .userInitiated) {
            try LegacyTransfer.seal(item, bytes: bytes, passphrase: passphrase)
        }.value
        try Task.checkCancellation()
        guard currentSession == session else { throw ArchiveError.locked }
        _ = try activeKey()
        return try ArchiveExport.prepareTransfer(bytes: encrypted)
    }

    func read(_ item: ArchiveItem) throws -> Data {
        let key = try activeKey()
        guard items.contains(item) else { throw ArchiveError.fileRead }
        do {
            return try disk.read(item, key: key)
        } catch {
            lock()
            message = ArchiveError.invalidArchive.localizedDescription
            throw ArchiveError.invalidArchive
        }
    }

    private func activeKey() throws -> SymmetricKey {
        guard UIApplication.shared.isProtectedDataAvailable else {
            lock()
            throw ArchiveError.locked
        }
        touch()
        guard let key else { throw ArchiveError.locked }
        return key
    }
}
