import Foundation
import Security

/// Secrets the person gave the app (their account keys and sign-ins), in the
/// Keychain: on this device only, readable once it has been unlocked since it
/// started, so she can read their mail when called from the Lock Screen.
nonisolated struct Vault: Sendable {
    let service: String

    static let accounts = Vault(service: "ai.nuancelabs.assistant.accounts")

    func string(_ key: String) -> String? {
        var query = item(key)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// Keeps `value` under `key`; nil or empty removes it.
    @discardableResult
    func set(_ value: String?, for key: String) -> Bool {
        SecItemDelete(item(key) as CFDictionary)
        guard let value, !value.isEmpty else { return true }
        var added = item(key)
        added[kSecValueData as String] = Data(value.utf8)
        added[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(added as CFDictionary, nil) == errSecSuccess
    }

    private func item(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: key]
    }
}
