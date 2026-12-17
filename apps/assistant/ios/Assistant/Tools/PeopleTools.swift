import Contacts
import MessageUI
import UIKit

/// `find_contacts`, `send_message` and `call`: the people in the person's
/// contacts, and the system's own sheets for texting and calling them. No phone
/// number goes back to her (`PhoneNumbers`): she names a contact or a place,
/// and its number is looked up here, on the phone.
enum PeopleTools {
    static func find(_ arguments: JSON) async -> ToolOutput {
        guard let name = arguments.text("name") else { return .failure("find_contacts needs a name.") }
        let store = CNContactStore()
        do {
            guard try await store.requestAccess(for: .contacts) else { return .failure(noAccess) }
            let matches = try store.unifiedContacts(matching: CNContact.predicateForContacts(matchingName: name), keysToFetch: keys)
            let found = matches.prefix(6).enumerated().map { index, contact in
                var item = pick(contact).json
                if case .object(var fields) = item {
                    fields["number"] = .number(Double(index + 1))
                    item = .object(fields)
                }
                return item
            }
            return .json(["matches": .array(found)])
        } catch {
            return .failure("Contacts couldn't be read: \(error.localizedDescription)")
        }
    }

    static let keys: [CNKeyDescriptor] = [
        CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
        CNContactNicknameKey as CNKeyDescriptor,
        CNContactOrganizationNameKey as CNKeyDescriptor,
        CNContactPhoneNumbersKey as CNKeyDescriptor,
        CNContactEmailAddressesKey as CNKeyDescriptor,
    ]

    private static let noAccess = "The person hasn't given Mira access to Contacts. They can allow it in Settings, under Mira."

    /// A contact as a tool result gives it: the kinds of phone they have, not the numbers.
    static func pick(_ contact: CNContact) -> ContactPick {
        let full = CNContactFormatter.string(from: contact, style: .fullName)
        let name = [full, contact.nickname, contact.organizationName].compactMap { $0 }.first { !$0.isEmpty } ?? "No name"
        return ContactPick(
            name: name,
            phones: contact.phoneNumbers.prefix(4).map { label($0.label) },
            emails: contact.emailAddresses.prefix(3).map { $0.value as String }
        )
    }

    private static func label(_ raw: String?) -> String {
        raw.map { CNLabeledValue<NSString>.localizedString(forLabel: $0) } ?? "phone"
    }

    static func send(_ arguments: JSON, surface: ToolSurface) async -> ToolOutput {
        guard let to = arguments.text("to"), let body = arguments.text("body") else {
            return .failure("send_message needs to (who it's for) and body.")
        }
        let address: Address
        switch await resolve(to, phone: arguments.text("phone"), message: true) {
        case .success(let found): address = found
        case .failure(let refusal): return .failure(refusal.message)
        }
        let draft = MessageDraft(to: address.value, name: address.name, body: InputRequest.clip(body, 1_000))
        switch await surface.compose(draft) {
        case .sent:
            surface.show(Receipt(style: .message, title: "Message to \(address.name ?? address.value)", detail: "Sent"))
            return .json(["sent": true])
        case .cancelled:
            return .json(["sent": false, "cancelled": true])
        case .failed:
            return .failure("Messages couldn't send it.")
        case .unavailable:
            return .failure("This phone can't send texts from Mira, so nothing was sent.")
        }
    }

    static func call(_ arguments: JSON, surface: ToolSurface, places: PlaceTools?) async -> ToolOutput {
        guard let to = arguments.text("to") ?? arguments.text("number") else { return .failure("call needs to: who to call.") }
        let address: Address
        switch await resolve(to, phone: arguments.text("phone"), message: false, places: places) {
        case .success(let found): address = found
        case .failure(let refusal): return .failure(refusal.message)
        }
        let dialable = address.value.filter { "0123456789+*#".contains($0) }
        guard dialable.count >= 3, let url = URL(string: "tel://\(dialable)") else {
            return .failure("That isn't a phone number.")
        }
        guard await UIApplication.shared.open(url) else { return .failure("This phone can't place calls.") }
        surface.show(Receipt(style: .call, title: "Calling \(address.name ?? address.value)", detail: "Confirm the call on your phone"))
        return .json(address.name.map { ["calling": true, "who": .string($0)] } ?? ["calling": true])
    }

    // MARK: Who a message or a call is for

    /// Where a message or a call goes, and who that is when a contact or a place was named.
    struct Address: Equatable {
        let value: String
        let name: String?
    }

    /// Why `to` can't be reached, in words with no number in them.
    struct Refusal: Error, Equatable {
        let message: String
    }

    /// What `to` names: an email address, a number the person said, or someone to look up.
    enum Recipient: Equatable {
        case email(String)
        case number(String)
        case name(String)
    }

    static func recipient(_ to: String) -> Recipient {
        let words = to.trimmingCharacters(in: .whitespacesAndNewlines)
        if words.contains("@"), !words.contains(" ") { return .email(words) }
        let dialable = words.filter { "0123456789+*#".contains($0) }
        if !words.contains(where: \.isLetter), dialable.filter(\.isNumber).count >= 3 { return .number(dialable) }
        return .name(words)
    }

    /// Which of a lookup's matches `query` means: the only one, or the one it names whole.
    static func chosen(_ names: [String], for query: String) -> Int? {
        if names.count == 1 { return 0 }
        let whole = names.indices.filter { names[$0].caseInsensitiveCompare(query.trimmingCharacters(in: .whitespaces)) == .orderedSame }
        return whole.count == 1 ? whole[0] : nil
    }

    /// The number among a contact's phones: the one labelled `wanted` when it is
    /// given (nil when none is), else a mobile, else the first.
    static func number(_ phones: [(label: String, number: String)], wanted: String?) -> String? {
        if let wanted = wanted?.lowercased().trimmingCharacters(in: .whitespaces), !wanted.isEmpty {
            return phones.first { phone in
                let label = phone.label.lowercased()
                return label.contains(wanted) || wanted.contains(label)
            }?.number
        }
        let mobile = phones.first { phone in ["mobile", "iphone", "cell"].contains { phone.label.lowercased().contains($0) } }
        return (mobile ?? phones.first)?.number
    }

    /// Where `to` goes: the number or email address it is, a place `places` found
    /// (by its whole name), or the contact it names, by `phone`'s label or else
    /// their mobile; for a message, their email when they have no phone.
    static func resolve(_ to: String, phone: String?, message: Bool, places: PlaceTools? = nil) async -> Result<Address, Refusal> {
        switch recipient(to) {
        case .email(let address):
            guard message else { return .failure(Refusal(message: "call needs a person, a place or a number, not an email address.")) }
            return .success(Address(value: address, name: nil))
        case .number(let digits):
            return .success(Address(value: digits, name: nil))
        case .name(let name):
            if let place = places?.place(named: name) {
                guard let number = place.number else { return .failure(Refusal(message: "\(place.name) has no phone number in Maps.")) }
                return .success(Address(value: number, name: place.name))
            }
            return await contact(named: name, phone: phone, message: message)
        }
    }

    private static func contact(named name: String, phone: String?, message: Bool) async -> Result<Address, Refusal> {
        let store = CNContactStore()
        guard (try? await store.requestAccess(for: .contacts)) == true else { return .failure(Refusal(message: noAccess)) }
        let matches = (try? store.unifiedContacts(matching: CNContact.predicateForContacts(matchingName: name), keysToFetch: keys)) ?? []
        let names = matches.map { pick($0).name }
        guard let index = chosen(names, for: name) else {
            if matches.isEmpty { return .failure(Refusal(message: "No contact called \(name) was found.")) }
            return .failure(Refusal(message: "Several contacts match \(name): \(names.prefix(4).joined(separator: ", ")). Ask which, then give their full name."))
        }
        let phones = matches[index].phoneNumbers.map { (label: label($0.label), number: $0.value.stringValue) }
        if let number = number(phones, wanted: phone) { return .success(Address(value: number, name: names[index])) }
        if let phone, !phones.isEmpty {
            return .failure(Refusal(message: "\(names[index]) has no \(phone) phone; theirs are \(phones.map(\.label).joined(separator: ", "))."))
        }
        if message, let email = matches[index].emailAddresses.first.map({ $0.value as String }) {
            return .success(Address(value: email, name: names[index]))
        }
        return .failure(Refusal(message: "\(names[index]) has no phone number in Contacts."))
    }
}

/// Whether this phone can hand a text to Messages from an app.
enum MessageAbility {
    static var canSend: Bool { MFMessageComposeViewController.canSendText() }
}
