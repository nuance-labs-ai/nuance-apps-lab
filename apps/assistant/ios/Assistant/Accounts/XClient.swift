import Foundation

/// X's API (v2) for one account, signed with its four keys: who it is, the
/// posts that mention it, the posts it follows, one post, and posting.
nonisolated struct XClient: Sendable {
    let keys: OAuth1
    var base = URL(string: "https://api.x.com")!

    struct User: Equatable, Sendable {
        let id, handle, name: String
    }

    struct Post: Equatable, Sendable {
        let id: String
        let text: String
        let name: String
        let handle: String
        let when: Date?

        /// "Alex Rivera (@alex)", or the handle alone.
        var author: String { name.isEmpty ? "@\(handle)" : "\(name) (@\(handle))" }
    }

    func me() async throws -> User {
        let data = try await get("2/users/me")["data"]
        guard let id = data?["id"]?.string, let handle = data?["username"]?.string else {
            throw AccountError.invalid("X didn't say whose keys these are.")
        }
        return User(id: id, handle: handle, name: data?["name"]?.string ?? handle)
    }

    func mentions(of user: String, max: Int = 10) async throws -> [Post] {
        Self.posts(try await get("2/users/\(user)/mentions", Self.fields(max: max)))
    }

    /// The newest posts from the accounts it follows.
    func feed(of user: String, max: Int = 10) async throws -> [Post] {
        Self.posts(try await get("2/users/\(user)/timelines/reverse_chronological", Self.fields(max: max)))
    }

    /// Posts from the last week that a search finds.
    func search(_ query: String, max: Int = 10) async throws -> [Post] {
        var fields = Self.fields(max: max)
        fields["query"] = query
        return Self.posts(try await get("2/tweets/search/recent", fields))
    }

    func post(_ id: String) async throws -> Post {
        let body = try await get("2/tweets/\(id)", Self.fields(max: nil))
        guard let post = Self.posts(["data": [body["data"] ?? .null], "includes": body["includes"] ?? .null]).first else {
            throw AccountError.invalid("That post couldn't be read.")
        }
        return post
    }

    /// Posts `text`, as a reply when `replyingTo` names a post; gives the new post's id.
    func publish(_ text: String, replyingTo: String?) async throws -> String {
        let url = base.appending(path: "2/tweets")
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.httpMethod = "POST"
        request.setValue(keys.header(method: "POST", url: url), forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: [String: JSON] = ["text": .string(text)]
        if let replyingTo { body["reply"] = ["in_reply_to_tweet_id": .string(replyingTo)] }
        request.httpBody = Data(JSON.object(body).text.utf8)
        return try await API.json(request, service: "X")["data"]?["id"]?.string ?? ""
    }

    /// What every read asks for besides the text: when, and who wrote it.
    static func fields(max: Int?) -> [String: String] {
        var fields = ["tweet.fields": "created_at,author_id", "expansions": "author_id", "user.fields": "username,name"]
        if let max { fields["max_results"] = String(max) }
        return fields
    }

    /// Posts with their authors, as v2 gives them: posts in data, people in includes.
    static func posts(_ body: JSON) -> [Post] {
        var people: [String: (name: String, handle: String)] = [:]
        for user in body["includes"]?["users"]?.array ?? [] {
            if let id = user["id"]?.string { people[id] = (user["name"]?.string ?? "", user["username"]?.string ?? "") }
        }
        return (body["data"]?.array ?? []).compactMap { post in
            guard let id = post["id"]?.string, let text = post["text"]?.string else { return nil }
            let author = post["author_id"]?.string.flatMap { people[$0] }
            return Post(id: id, text: WebPage.decode(text), name: author?.name ?? "", handle: author?.handle ?? "",
                        when: post["created_at"]?.string.flatMap(ISODates.parse))
        }
    }

    private func get(_ path: String, _ query: [String: String] = [:]) async throws -> JSON {
        let url = base.appending(path: path)
        var components = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            components.percentEncodedQuery = query.sorted { $0.key < $1.key }
                .map { "\(OAuth1.encode($0.key))=\(OAuth1.encode($0.value))" }.joined(separator: "&")
        }
        var request = URLRequest(url: components.url!, timeoutInterval: 15)
        request.setValue(keys.header(method: "GET", url: url, parameters: query), forHTTPHeaderField: "Authorization")
        return try await API.json(request, service: "X")
    }
}
