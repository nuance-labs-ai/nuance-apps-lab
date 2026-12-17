import UIKit

/// The Home Screen, as the home gesture shows it.
enum HomeScreen {
    /// Steps the app aside to the Home Screen. The app keeps running behind it,
    /// and her Live Activity keeps her in the Dynamic Island. UIKit has no public
    /// call for this, so it sends UIApplication's private `suspend`: fine for a
    /// prototype on the person's own phone, and grounds for App Review to refuse it.
    static func show() {
        let suspend = NSSelectorFromString("suspend")
        guard UIApplication.shared.responds(to: suspend) else { return }
        UIApplication.shared.perform(suspend)
    }
}
