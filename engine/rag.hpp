#pragma once
#include "../httplib.h"
#include "../vendor/json.hpp"
#include "storage.hpp"
#include <sstream>

using Json = nlohmann::json;

class ModelError : public std::runtime_error {
    using std::runtime_error::runtime_error;
};
inline bool validEmbedding(const Embedding &v) {
    return !v.empty() && v.size() <= 65536 && std::all_of(v.begin(), v.end(), [](float n) {
        return std::isfinite(n) && std::abs(n) <= 1e20f;
    });
}
inline std::vector<std::string> splitChunks(const std::string &text) {
    std::istringstream input(text);
    std::vector<std::string> words, chunks;
    for (std::string word; input >> word;)
        words.push_back(std::move(word));
    if (words.empty())
        throw std::invalid_argument("Document text is empty");
    for (size_t start = 0; start < words.size(); start += 220) {
        size_t end = std::min(words.size(), start + 250);
        std::string chunk;
        for (size_t i = start; i < end; ++i) {
            if (i != start)
                chunk.push_back(' ');
            chunk += words[i];
        }
        chunks.push_back(std::move(chunk));
        if (end == words.size())
            break;
    }
    return chunks;
}

class Ollama {
    const std::string host_ = "127.0.0.1";
    Json call(const char *path, const Json &body) const {
        httplib::Client client(host_, 11434);
        client.set_connection_timeout(3);
        client.set_read_timeout(240);
        auto response = client.Post(path, body.dump(), "application/json");
        if (!response)
            throw ModelError("Cannot reach Ollama or the model request timed out");
        auto data = Json::parse(response->body, nullptr, false);
        if (data.is_discarded() || !data.is_object())
            throw ModelError("Invalid response from Ollama");
        if (response->status != 200 || data.contains("error"))
            throw ModelError(data.value("error", std::string("Ollama request failed")));
        return data;
    }

  public:
    const std::string embedModel = "nomic-embed-text", genModel = "llama3.2";
    bool online() const {
        httplib::Client client(host_, 11434);
        client.set_connection_timeout(2);
        client.set_read_timeout(3);
        auto res = client.Get("/api/tags");
        return res && res->status == 200;
    }
    std::vector<Embedding> embed(const std::vector<std::string> &texts) const {
        auto data = call("/api/embed", {{"model", embedModel}, {"input", texts}, {"truncate", false}});
        if (!data.contains("embeddings") || !data["embeddings"].is_array() ||
            data["embeddings"].size() != texts.size())
            throw ModelError("Incomplete embedding batch from Ollama");
        auto vectors = data.at("embeddings").get<std::vector<Embedding>>();
        for (const auto &v : vectors)
            if (!validEmbedding(v))
                throw ModelError("Invalid embedding from Ollama");
        return vectors;
    }
    std::vector<Chunk> prepare(const std::string &title, const std::string &text) const {
        auto chunks = splitChunks(text);
        std::vector<Chunk> prepared;
        for (size_t start = 0; start < chunks.size(); start += 4) {
            size_t end = std::min(start + 4, chunks.size());
            auto embeddings = embed({chunks.begin() + start, chunks.begin() + end});
            for (size_t i = start; i < end; ++i) {
                std::string name = title;
                if (chunks.size() > 1)
                    name += " [" + std::to_string(i + 1) + "/" + std::to_string(chunks.size()) + "]";
                prepared.push_back(
                    {std::move(name), std::move(chunks[i]), std::move(embeddings[i - start])});
            }
        }
        return prepared;
    }
    Json generate(const std::string &prompt, int window, int outputTokens) const {
        return call("/api/generate",
                    {{"model", genModel},
                     {"prompt", prompt},
                     {"stream", false},
                     {"options", {{"num_ctx", window}, {"num_predict", outputTokens}}}});
    }
};

inline std::string utf8Prefix(const std::string &text, size_t bytes) {
    if (text.size() <= bytes)
        return text;
    while (bytes && (static_cast<unsigned char>(text[bytes]) & 0xc0) == 0x80)
        --bytes;
    return text.substr(0, bytes);
}
struct Prompt {
    std::string text;
    Json sources = Json::array();
    int outputTokens;
};
inline Prompt buildPrompt(const std::string &question, const std::vector<Source> &hits, int window) {
    Prompt prompt;
    prompt.outputTokens = std::min(1024, window / 8);
    // One UTF-8 byte per token is a conservative bound for the bundled model's
    // byte-level tokenizer. Leave extra room for Ollama's model template.
    const size_t budget = window - prompt.outputTokens - 256;
    const std::string suffix = "\nQuestion: " + question + "\nAnswer:";
    prompt.text = "Answer the question directly. Use relevant excerpts and cite their [numbers]. "
                  "If the excerpts do not support an answer, make that clear.\n\nExcerpts:\n";
    if (prompt.text.size() + suffix.size() > budget)
        throw std::invalid_argument(
            "Question exceeds this context window. Shorten it or select a larger window.");
    for (const auto &source : hits) {
        auto label = "[" + std::to_string(prompt.sources.size() + 1) + "] " + source.title + "\n";
        const size_t remaining = budget - prompt.text.size() - suffix.size();
        if (remaining <= label.size() + 2)
            continue;
        auto excerpt = utf8Prefix(source.text, remaining - label.size() - 2);
        if (excerpt.empty())
            continue;
        prompt.text += label + excerpt + "\n\n";
        prompt.sources.push_back({{"id", source.id},
                                  {"previewId", source.previewId}, {"documentTitle", source.documentTitle},
                                  {"title", source.title},
                                  {"distance", source.distance},
                                  {"text", excerpt},
                                  {"truncated", excerpt.size() != source.text.size()}});
        if (excerpt.size() != source.text.size())
            break;
    }
    if (prompt.sources.empty())
        prompt.text = "Answer the question directly using general knowledge. No document excerpts were "
                      "retrieved. Omit citations and references.";
    prompt.text += suffix;
    return prompt;
}
