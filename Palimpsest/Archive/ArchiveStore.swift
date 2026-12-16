import CryptoKit
@preconcurrency import LocalAuthentication
import SwiftUI
import UIKit

@MainActor
final class ArchiveStore: ObservableObject {
    @Published private(set) var unlocked = false
    @Published private(set) var authenticating = false
    @Published private(set) var canInitialize = false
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
        refreshInitializationState()
    }

    func refreshInitializationState() {
        canInitialize = (try? disk.isEmpty()) == true
    }

    func unlock(initialize: Bool) async {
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
                refreshInitializationState()
            }
        }

        do {
            try KeychainAccess.configure(context)
            // Gate intentional setup with Face ID before adding any key to the Keychain.
            if initialize {
                do {
                    guard try await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics,
                                                           localizedReason: "Set up the encrypted Archive.") else {
                        throw ArchiveError.authenticationFailed
                    }
                } catch let error as LAError {
                    switch error.code {
                    case .userCancel, .appCancel, .systemCancel: throw ArchiveError.cancelled
                    case .biometryNotAvailable, .biometryNotEnrolled, .passcodeNotSet: throw ArchiveError.unavailable
                    default: throw ArchiveError.authenticationFailed
                    }
                }
            }
            guard currentSession == session else { return }

            let disk = self.disk
            let result = try await withCheckedThrowingContinuation { continuation in
                DispatchQueue.global(qos: .userInitiated).async {
                    continuation.resume(with: Result {
                        try ArchiveAccess.open(disk: disk, initialize: initialize,
                                               loadKey: { try KeychainAccess.load(context: context) },
                                               createKey: { try KeychainAccess.create(context: context) })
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

    func insert(_ input: ArchiveImport, session expected: UUID) throws {
        guard expected == session else { throw ArchiveError.locked }
        let key = try activeKey()
        do {
            items = try disk.insert(input, into: ArchiveCatalog(items: items), key: key).items
        } catch let error as ArchiveError {
            throw error
        } catch {
            throw ArchiveError.fileWrite
        }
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

    func delete(_ item: ArchiveItem) throws {
        let key = try activeKey()
        guard items.contains(item) else { return }
        let result: (catalog: ArchiveCatalog, cleaned: Bool)
        do {
            result = try disk.delete(item, from: ArchiveCatalog(items: items), key: key)
        } catch {
            throw ArchiveError.fileWrite
        }
        items = result.catalog.items
        if !result.cleaned { message = ArchiveError.cleanupPending.localizedDescription }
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
