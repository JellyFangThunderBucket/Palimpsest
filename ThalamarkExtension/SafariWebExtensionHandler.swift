import Foundation
import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        // The extension uses browser storage and exposes no native commands.
        context.cancelRequest(withError: CocoaError(.featureUnsupported))
    }
}
