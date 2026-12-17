import Foundation
import Security

/// Her latest face for the Dynamic Island: small square JPEGs the app makes from
/// her live video, kept in a keychain group the app shares with its widgets,
/// which draw the one her Live Activity names. iOS draws the island from still
/// pictures, so this is how the island's portrait follows her. A keychain group
/// rather than an app group, because a team's development profiles already
/// allow keychain groups, and an app group needs a capability added to the app
/// ids. Compiled into the app and its widgets.
nonisolated enum IslandPortrait {
    /// The side of each picture in pixels: the opened island's 84-point portrait at 3x.
    static let side = 252
    private static let service = "island-portrait"

    /// The shared group, from the Info.plist; without it the island shows her portrait from the assets.
    private static var group: String? {
        Bundle.main.object(forInfoDictionaryKey: "AssistantKeychainGroup") as? String
    }

    static func name(_ number: Int) -> String { "persona-\(number).jpg" }

    /// Keeps a picture under `name`; false when the keychain refuses it.
    @discardableResult
    static func store(_ data: Data, as name: String) -> Bool {
        guard var query = query(name) else { return false }
        SecItemDelete(query as CFDictionary)
        query[kSecValueData as String] = data
        // The widgets draw while the phone is locked, too.
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
    }

    static func load(_ name: String) -> Data? {
        guard var query = query(name) else { return nil }
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess else { return nil }
        return result as? Data
    }

    static func remove(_ name: String) {
        guard let query = query(name) else { return }
        SecItemDelete(query as CFDictionary)
    }

    /// Removes every picture, for a conversation that has ended or is starting.
    static func clear() {
        guard let query = query(nil) else { return }
        SecItemDelete(query as CFDictionary)
    }

    private static func query(_ name: String?) -> [String: Any]? {
        guard let group else { return nil }
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccessGroup as String: group,
        ]
        if let name { query[kSecAttrAccount as String] = name }
        return query
    }
}
