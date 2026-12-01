#include "engine/ollama_start.hpp"
#include <charconv>
#include <chrono>
#include <climits>
#include <cstdlib>
#include <fstream>
#include <iostream>

namespace {
constexpr int demoDims = 16;
constexpr int defaultContext = 16384;
constexpr int maxSources = 32;
using Request = httplib::Request;
using Response = httplib::Response;
using Clock = std::chrono::steady_clock;

int number(const std::string &value, int min, int max, const char *name) {
    int out = 0;
    const char *end = value.data() + value.size();
    auto parsed = std::from_chars(value.data(), end, out);
    if (parsed.ec != std::errc() || parsed.ptr != end || out < min || out > max)
        throw std::invalid_argument(std::string(name) + " must be an integer between " +
                                    std::to_string(min) + " and " + std::to_string(max));
    return out;
}
int integer(const Json &j, const char *name, int fallback, int min, int max) {
    if (!j.contains(name))
        return fallback;
    return number(j.at(name).dump(), min, max, name);
}
std::string requiredText(const Json &j, const char *key) {
    auto text = j.at(key).get<std::string>();
    if (text.find_first_not_of(" \t\r\n") == std::string::npos)
        throw std::invalid_argument(std::string(key) + " cannot be empty");
    return text;
}
Json body(const Request &req) {
    auto j = Json::parse(req.body);
    if (!j.is_object())
        throw std::invalid_argument("Expected a JSON object");
    return j;
}
Embedding demoVector(const Json &j) {
    auto v = j.get<Embedding>();
    if (v.size() != demoDims || !validEmbedding(v))
        throw std::invalid_argument("Expected 16 finite vector coordinates");
    return v;
}
struct Query {
    Embedding vector;
    std::string algo, metric;
    int k, ef;
};
Query query(const Request &req) {
    std::string csv = req.get_param_value("v");
    auto values = Json::parse("[" + csv + "]");
    auto get = [&](const char *name, const char *fallback) {
        return req.has_param(name) ? req.get_param_value(name) : std::string(fallback);
    };
    return {demoVector(values), get("algo", "hnsw"), get("metric", "cosine"),
            number(get("k", "5"), 1, 1024, "k"), number(get("ef", "64"), 1, 1024, "ef")};
}
Json record(const VectorItem &item) {
    // Existing databases inserted the seed catalog first, in this order. Check
    // both identity and metadata so a user's copy of a sample remains visible.
    static const auto seeds = [] {
        std::map<int, std::pair<std::string, std::string>> catalog;
        int id = 0;
        loadDemo([&](const auto &name, const auto &category, const auto &) {
            catalog.emplace(++id, std::make_pair(name, category));
        });
        return catalog;
    }();
    auto seed = seeds.find(item.id);
    bool isDemo = seed != seeds.end() && seed->second.first == item.metadata &&
                  seed->second.second == item.category;
    return {{"id", item.id},
            {"isDemo", isDemo},
            {"metadata", item.metadata},
            {"category", item.category},
            {"embedding", item.emb}};
}
void reply(Response &res, const Json &value, int code = 200) {
    res.status = code;
    res.set_content(value.dump(), "application/json; charset=utf-8");
}
template <class Work> auto timed(Work work) {
    auto start = Clock::now();
    auto result = work();
    auto us = std::chrono::duration_cast<std::chrono::microseconds>(Clock::now() - start).count();
    return std::make_pair(std::move(result), us);
}

// Compare identical queries on a single SQLite snapshot. Recall uses the exact
// ID set (distance ties in the baseline are ordered by ID).
template <typename Report>
void compareSearches(SearchIndex &index, const Embedding &query, int k, int ef, DistFn dist,
                     Report report) {
    index.prepareTree();
    std::set<int> truth;
    for (std::string name : {"bruteforce", "kdtree", "hnsw"}) {
        auto [matches, us] = timed([&] { return index.find(query, k, name, dist, ef); });
        size_t common = 0;
        for (auto [distance, id] : matches) {
            if (name == "bruteforce") truth.insert(id);
            common += truth.count(id);
        }
        report(name, matches, us, common, truth.size());
    }
}

void vectorRoutes(httplib::Server &server, Database &db) {
    server.Get("/items", [&](const Request &, Response &res) {
        auto rows = db.transaction(false, [&] {
            Json list = Json::array();
            for (const auto &entry : db.index().rows())
                list.push_back(record(entry.second));
            return list;
        });
        reply(res, rows);
    });
    server.Get("/search", [&](const Request &req, Response &res) {
        auto q = query(req);
        reply(res, db.transaction(false, [&] {
            auto &index = db.index();
            auto dist = distanceFor(q.metric);
            auto [matches, us] = timed([&] { return index.find(q.vector, q.k, q.algo, dist, q.ef); });
            Json hits = Json::array();
            for (auto [d, id] : matches) {
                auto hit = record(index.rows().at(id));
                hit["distance"] = d;
                hits.push_back(std::move(hit));
            }
            return Json{{"results", hits}, {"latencyUs", us}, {"algo", q.algo}, {"metric", q.metric}};
        }));
    });
    auto insert = [&](const Json &row) {
        return db.insertVector(requiredText(row, "metadata"), requiredText(row, "category"),
                               demoVector(row.at("embedding")));
    };
    server.Post("/insert", [&, insert](const Request &req, Response &res) {
        auto row = body(req);
        reply(res, {{"id", db.transaction(true, [&] { return insert(row); })}});
    });
    server.Post("/insert/batch", [&, insert](const Request &req, Response &res) {
        auto rows = body(req).at("items");
        if (!rows.is_array() || rows.empty() || rows.size() > 1024)
            throw std::invalid_argument("Send 1 to 1024 vectors in items");
        auto ids = db.transaction(true, [&] {
            std::vector<int> ids;
            for (auto &row : rows)
                ids.push_back(insert(row));
            return ids;
        });
        reply(res, {{"ids", ids}, {"count", ids.size()}});
    });
    server.Delete(R"(/delete/(\d+))", [&](const Request &req, Response &res) {
        int id = number(req.matches[1].str(), 1, INT_MAX, "id");
        reply(res, {{"ok", db.transaction(true, [&] { return db.erase(id, false); })}});
    });
    server.Get("/benchmark", [&](const Request &req, Response &res) {
        auto q = query(req);
        auto dist = distanceFor(q.metric);
        reply(res, db.transaction(false, [&] {
            auto &index = db.index();
            Json out = {{"itemCount", index.rows().size()}};
            out["ef"] = std::max(q.k, q.ef);
            compareSearches(index, q.vector, q.k, q.ef, dist,
                [&](const std::string &name, const auto &matches, long long us, size_t common, size_t total) {
                    out[name + "Us"] = us;
                    Json ranks = Json::array();
                    for (auto [distance, id] : matches)
                        ranks.push_back({{"id", id}, {"metadata", index.rows().at(id).metadata},
                                         {"distance", distance}});
                    out["runs"][name] = {{"matches", ranks}, {"matched", common},
                                         {"recall", total ? Json(double(common)/total) : Json(nullptr)}};
                });
            return out;
        }));
    });
    server.Post("/benchmark/suite", [&](const Request &req, Response &res) {
        auto input = body(req);
        auto &queries = input.at("queries");
        if (!queries.is_array() || queries.empty() || queries.size() > 32)
            throw std::invalid_argument("Supply 1 to 32 query embeddings");
        std::vector<Embedding> vectors;
        for (auto &entry : queries) vectors.push_back(demoVector(entry));
        int k = integer(input, "k", 5, 1, 1024), ef = integer(input, "ef", 64, 1, 1024);
        reply(res, db.transaction(false, [&] {
            auto &index = db.index();
            Json metrics = Json::object();
            for (std::string metric : {"cosine", "euclidean", "manhattan"}) {
                std::map<std::string, long long> times;
                std::map<std::string, size_t> overlap;
                size_t denominator = 0;
                for (const auto &vector : vectors) {
                    compareSearches(index, vector, k, ef, distanceFor(metric),
                        [&](const std::string &name, const auto &, long long us, size_t common, size_t total) {
                            times[name] += us;
                            overlap[name] += common;
                            if (name == "bruteforce") denominator += total;
                        });
                }
                for (const auto &[name, us] : times)
                    metrics[metric][name] = {{"meanUs", double(us)/vectors.size()},
                        {"recall", denominator ? Json(double(overlap[name])/denominator) : Json(nullptr)}};
            }
            return Json{{"queries", vectors.size()}, {"ef", std::max(k, ef)}, {"k", k}, {"metrics", metrics}};
        }));
    });
    server.Get("/hnsw-info", [&](const Request &, Response &res) {
        auto info = db.transaction(false, [&] { return db.index().graphInfo(); });
        Json nodes = Json::array(), edges = Json::array();
        for (auto &n : info.nodes)
            nodes.push_back({{"id", n.id},
                             {"metadata", n.metadata},
                             {"category", n.category},
                             {"maxLyr", n.maxLyr}});
        for (auto &e : info.edges)
            edges.push_back({{"src", e.src}, {"dst", e.dst}, {"lyr", e.lyr}});
        reply(res, {{"topLayer", info.topLayer},
                    {"nodeCount", info.nodeCount},
                    {"nodesPerLayer", info.nodesPerLayer},
                    {"edgesPerLayer", info.edgesPerLayer},
                    {"nodes", nodes},
                    {"edges", edges}});
    });
}

void documentRoutes(httplib::Server &server, Database &db, Ollama &model, int contextLimit) {
    const std::string importPath = "/doc/import/([a-f0-9]{32})";
    server.Post(importPath + "/begin", [&](const Request &req, Response &res) {
        std::string token = req.matches[1].str();
        auto state = db.transaction(true, [&] {
            db.beginImport(token);
            return db.importState(token);
        });
        reply(res, {{"chunks", state.count}});
    });
    server.Post(importPath + "/batch", [&](const Request &req, Response &res) {
        static std::mutex embeddingSlot;
        std::lock_guard<std::mutex> lock(embeddingSlot);
        auto input = body(req);
        auto &parts = input.at("texts");
        if (!parts.is_array() || parts.empty() || parts.size() > 4)
            throw std::invalid_argument("Send one to four chunks per batch");
        std::vector<std::string> texts;
        for (const auto &part : parts) {
            auto text = part.get<std::string>();
            if (text.size() > 1800 || text.find_first_not_of(" \t\n\r") == std::string::npos)
                throw std::invalid_argument("Each chunk must contain text and fit in 1800 UTF-8 bytes");
            texts.push_back(std::move(text));
        }
        std::string token = req.matches[1].str();
        int offset = integer(input, "offset", 0, 0, INT_MAX - 4);
        auto state = db.transaction(false, [&] { return db.importState(token); });
        if (state.count != offset || state.preview)
            throw std::invalid_argument("Unexpected import offset");
        auto vectors = model.embed(texts);
        int count = db.transaction(true, [&] { return db.appendImport(token, offset, texts, vectors); });
        reply(res, {{"chunks", count}});
    });
    server.Post(importPath + "/finish", [&](const Request &req, Response &res) {
        auto input = body(req);
        auto title = requiredText(input, "title");
        if (title.size() > 1024) throw std::invalid_argument("Title exceeds 1024 UTF-8 bytes");
        auto preview = demoVector(input.at("previewEmbedding"));
        int count = number(input.at("chunks").dump(), 1, INT_MAX, "chunks");
        auto state = db.transaction(true, [&] {
            return db.finishImport(req.matches[1].str(), count, title, preview);
        });
        reply(res, {{"chunks", state.count}, {"dims", state.dims}, {"previewId", state.preview}});
    });
    server.Delete(importPath, [&](const Request &req, Response &res) {
        db.transaction(true, [&] { db.discardImport(req.matches[1].str()); return true; });
        reply(res, {{"ok", true}});
    });
    server.Post("/doc/insert", [&](const Request &req, Response &res) {
        auto input = body(req);
        auto title = requiredText(input, "title");
        auto text = requiredText(input, "text");
        // New clients include the map preview so it commits with every chunk.
        Embedding preview;
        if (input.contains("previewEmbedding"))
            preview = demoVector(input.at("previewEmbedding"));
        auto chunks = model.prepare(title, text);
        auto out = db.transaction(true, [&] {
            int previewId = preview.empty() ? 0 : db.insertVector(title, "doc", preview);
            auto ids = db.insertChunks(chunks, previewId);
            Json result = {
                {"ids", ids}, {"chunks", ids.size()}, {"dims", chunks.front().embedding.size()}};
            if (previewId)
                result["previewId"] = previewId;
            return result;
        });
        reply(res, out);
    });
    server.Get("/doc/list", [&](const Request &req, Response &res) {
        int limit = req.has_param("limit") ? number(req.get_param_value("limit"), 1, 500, "limit") : -1;
        int before = req.has_param("before") ? number(req.get_param_value("before"), 1, INT_MAX, "before") : 0;
        reply(res, db.transaction(false, [&] {
            Json docs = Json::array();
            db.listDocs([&](int id, const auto &title, const auto &preview, int words) {
                docs.push_back({{"id", id}, {"title", title}, {"preview", preview}, {"words", words}});
            }, limit, before);
            return docs;
        }));
    });
    server.Delete(R"(/doc/delete/(\d+))", [&](const Request &req, Response &res) {
        int id = number(req.matches[1].str(), 1, INT_MAX, "id");
        reply(res, {{"ok", db.transaction(true, [&] { return db.erase(id, true); })}});
    });
    auto retrieve = [&](const std::string &question, int k) {
        auto q = model.embed({question}).front();
        return db.transaction(false, [&] { return db.retrieve(q, k); });
    };
    server.Post("/doc/search", [&, retrieve](const Request &req, Response &res) {
        auto input = body(req);
        Json sources = Json::array();
        for (auto &s : retrieve(requiredText(input, "question"), integer(input, "k", 8, 1, maxSources)))
            sources.push_back({{"id", s.id}, {"title", s.title}, {"distance", s.distance},
                               {"previewId", s.previewId}, {"documentTitle", s.documentTitle},
                               {"text", s.text}});
        reply(res, {{"contexts", sources}});
    });
    server.Post("/doc/ask", [&, retrieve, contextLimit](const Request &req, Response &res) {
        auto input = body(req);
        auto question = requiredText(input, "question");
        int window = integer(input, "contextWindow", contextLimit, 2048, contextLimit);
        int k = integer(input, "k", 8, 1, maxSources);
        buildPrompt(question, {}, window); // Validate question size before model work.
        auto hits = retrieve(question, k);
        auto prompt = buildPrompt(question, hits, window);
        auto generated = model.generate(prompt.text, window, prompt.outputTokens);
        reply(res, {{"answer", generated.at("response")},
                    {"model", model.genModel},
                    {"contexts", prompt.sources},
                    {"docCount", db.transaction(false, [&] { return db.chunkCount(); })},
                    {"contextWindow", window},
                    {"promptTokens", generated.value("prompt_eval_count", 0)},
                    {"answerTokens", generated.value("eval_count", 0)}});
    });
}

int run(int argc, char **argv) {
    if (argc > 4)
        throw std::invalid_argument("Usage: db [port] [bind-address] [database-file]");
    int port = argc > 1 ? number(argv[1], 1, 65535, "port") : 8080;
    std::string host = argc > 2 ? argv[2] : "0.0.0.0";
    const char *configured = std::getenv("SINGULARITY_CONTEXT");
    int window = configured ? number(configured, 2048, 131072, "SINGULARITY_CONTEXT") : defaultContext;
    std::string path = argc > 3 ? argv[3] : "data/singularity.sqlite3";
    Database db(path);
    Ollama model;
#ifdef _WIN32
    OllamaStarter ollamaStarter;
    const bool canStartOllama = host == "127.0.0.1" || host == "localhost" || host == "::1";
#else
    const bool canStartOllama = false;
#endif
    httplib::Server server;
    server.set_payload_max_length(8 * 1024 * 1024);
    server.set_default_headers({{"Access-Control-Allow-Origin", "*"},
                                {"Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS"},
                                {"Access-Control-Allow-Headers", "Content-Type"}});
    server.Options(".*", [](const Request &, Response &res) { res.status = 204; });
    server.set_exception_handler([](const Request &, Response &res, std::exception_ptr failure) {
        try {
            std::rethrow_exception(failure);
        } catch (const Json::exception &e) {
            reply(res, {{"error", std::string("Invalid JSON or field: ") + e.what()}}, 400);
        } catch (const std::invalid_argument &e) {
            reply(res, {{"error", e.what()}}, 400);
        } catch (const ModelError &e) {
            reply(res, {{"error", e.what()}}, 502);
        } catch (const std::exception &e) {
            std::cerr << e.what() << '\n';
            reply(res, {{"error", "Database or engine operation failed"}}, 500);
        }
    });
    vectorRoutes(server, db);
    documentRoutes(server, db, model, window);
#ifdef _WIN32
    if (canStartOllama) {
        server.Post("/ollama/start", [&](const Request &req, Response &res) {
            auto origin = req.get_header_value("Origin");
            auto portSuffix = port == 80 ? std::string() : ":" + std::to_string(port);
            if (origin != "http://127.0.0.1" + portSuffix &&
                origin != "http://localhost" + portSuffix && origin != "http://[::1]" + portSuffix) {
                reply(res, {{"error", "Start Ollama from the local Singularity preview."}}, 403);
                return;
            }
            ollamaStarter.start(model);
            reply(res, {{"ok", true}});
        });
    }
#endif
    server.Get("/stats", [&](const Request &, Response &res) {
        reply(res, {{"count", db.transaction(false, [&] { return db.vectorCount(); })},
                    {"dims", demoDims},
                    {"algorithms", {"bruteforce", "kdtree", "hnsw"}},
                    {"metrics", {"euclidean", "cosine", "manhattan"}},
                    {"storage", "sqlite"}});
    });
    server.Get("/status", [&](const Request &, Response &res) {
        bool available = model.online();
        reply(res, db.transaction(false, [&] {
            return Json{{"ollamaAvailable", available}, {"canStartOllama", canStartOllama},
                        {"embedModel", model.embedModel},
                        {"genModel", model.genModel},   {"docCount", db.chunkCount()},
                        {"docDims", db.docDims()},      {"demoCount", db.vectorCount()},
                        {"demoDims", demoDims},         {"contextWindow", window},
                        {"defaultSources", 8},          {"maxSources", maxSources},
                        {"storage", "sqlite"}};
        }));
    });
    server.set_mount_point("/", "./out");
    server.set_file_request_handler([](const Request &req, Response &res) {
        if (req.path == "/" || req.path == "/index.html")
            res.set_header("Cache-Control", "no-cache");
    });
    server.Get("/", [](const Request &, Response &res) {
        std::ifstream f("index.html");
        if (!f) {
            res.status = 404;
            return;
        }
        res.set_content(std::string(std::istreambuf_iterator<char>(f), {}), "text/html");
    });
    std::cout << "Singularity | http://localhost:" << port << " | " << path << " | context " << window
              << std::endl;
    if (!server.listen(host, port))
        throw std::runtime_error("Could not listen on " + host + ":" + std::to_string(port));
    return 0;
}
} // namespace

int main(int argc, char **argv) {
    try {
        return run(argc, argv);
    } catch (const std::exception &e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
