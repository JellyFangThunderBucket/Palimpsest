import SwiftUI
import UIKit

@main
struct PalimpsestApp: App {
    var body: some Scene {
        WindowGroup { HomeView() }
    }
}

private struct HomeView: View {
    @Environment(\.scenePhase) private var phase
    @StateObject private var archive = ArchiveStore()

    var body: some View {
        NavigationStack {
            Form {
                Section("Scriptorium") {
                    Text("Enable Scriptorium in Settings → Apps → Safari → Extensions, or from Safari’s extension menu. Open an HTTP or HTTPS page, grant Scriptorium persistent website access, then choose Enable on this site in the extension popup.")
                }
                Section("Archive") {
                    NavigationLink("Open Archive") { ArchiveView(store: archive) }
                    if let message = archive.message { Text(message) }
                }
            }
            .navigationTitle("Palimpsest")
        }
        .overlay {
            if phase != .active {
                Rectangle().fill(.background).ignoresSafeArea()
                    .accessibilityHidden(true)
            }
        }
        .onChange(of: phase) { _, newPhase in
            if newPhase == .background {
                archive.lock()
                ArchiveExport.clearAbandonedCopies()
            } else if newPhase == .active {
                archive.refreshInitializationState()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.protectedDataWillBecomeUnavailableNotification)) { _ in
            archive.lock()
            ArchiveExport.clearAbandonedCopies()
        }
        .task { ArchiveExport.clearAbandonedCopies() }
    }
}
