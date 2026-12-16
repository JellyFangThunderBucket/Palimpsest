import SwiftUI

struct LegacyArchiveView: View {
    @ObservedObject var store: ArchiveStore

    var body: some View {
        Group {
            if store.unlocked {
                MigrationFilesView(store: store).id(store.session)
            } else {
                Form {
                    Text("Use this utility for files imported into the v0.1 native Archive. Your current Archive opens from Search in Safari.")
                    if store.authenticating {
                        ProgressView("Authenticating")
                    } else if store.hasLegacyData {
                        Button("Unlock Legacy Archive with Face ID") {
                            Task { await store.unlockLegacy() }
                        }
                    } else {
                        Text("There is no legacy Archive on this installation.")
                    }
                    if let message = store.message { Text(message) }
                }
            }
        }
        .navigationTitle("Legacy Migration")
        .onAppear { store.refreshLegacyStatus() }
        .onDisappear { store.lock() }
    }
}

private struct MigrationFilesView: View {
    @ObservedObject var store: ArchiveStore
    @State private var selected: ArchiveItem?
    @State private var passphrase = ""
    @State private var confirmation = ""
    @State private var export: ArchiveExport?
    @State private var exportTask: Task<Void, Never>?

    var body: some View {
        Form {
            if let message = store.message { Text(message) }
            if let selected {
                Button("Back to Files") {
                    store.touch()
                    self.selected = nil
                    passphrase = ""
                    confirmation = ""
                }
                Text(verbatim: selected.name)
                Text("Choose a strong transfer passphrase of at least 16 characters. You’ll enter it in Safari after selecting the encrypted transfer. Save each transfer in Files and compare the migrated file in Safari. The original stays in the native Archive.")
                SecureField("Transfer passphrase", text: $passphrase)
                    .textContentType(.newPassword)
                    .onChange(of: passphrase) { store.touch() }
                SecureField("Confirm transfer passphrase", text: $confirmation)
                    .textContentType(.newPassword)
                    .onChange(of: confirmation) { store.touch() }
                Button("Save Encrypted Transfer") { prepare(selected) }
                    .disabled(exportTask != nil)
                if exportTask != nil { ProgressView("Encrypting") }
            } else {
                Section("Files to migrate") {
                    if store.items.isEmpty { Text("No files to migrate.") }
                    ForEach(store.items) { item in
                        Button {
                            store.touch()
                            selected = item
                        } label: { Text(verbatim: item.name) }
                    }
                }
            }
        }
        .simultaneousGesture(DragGesture(minimumDistance: 12).onChanged { _ in store.touch() })
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button("Lock") { store.lock() }
            }
        }
        .sheet(item: $export, onDismiss: ArchiveExport.clearAbandonedCopies) { copy in
            ExportPicker(url: copy.url) {
                copy.cleanup()
                export = nil
            }
        }
        .onDisappear {
            exportTask?.cancel()
            export?.cleanup()
            passphrase = ""
            confirmation = ""
        }
    }

    private func prepare(_ item: ArchiveItem) {
        guard passphrase == confirmation else {
            store.message = "The transfer passphrases do not match."
            return
        }
        let phrase = passphrase
        passphrase = ""
        confirmation = ""
        store.message = nil
        exportTask = Task {
            defer { exportTask = nil }
            do {
                export = try await store.makeTransfer(item, passphrase: phrase)
            } catch {
                if !Task.isCancelled {
                    store.message = (error as? ArchiveError ?? .fileWrite).localizedDescription
                }
            }
        }
    }
}
