#pragma once
#include "index.hpp"
#include "seed.hpp"
#include <sqlite3.h>
#include <cstring>
#include <filesystem>
#include <mutex>

class Statement {
    sqlite3_stmt *handle_ = nullptr;
    void check(int rc) const {
        if (rc != SQLITE_OK)
            throw std::runtime_error(sqlite3_errmsg(sqlite3_db_handle(handle_)));
    }

  public:
    Statement(sqlite3 *db, const std::string &sql) {
        if (sqlite3_prepare_v2(db, sql.c_str(), -1, &handle_, nullptr) != SQLITE_OK)
            throw std::runtime_error(sqlite3_errmsg(db));
    }
    Statement(const Statement &) = delete;
    ~Statement() { sqlite3_finalize(handle_); }
    void bind(int i, int value) { check(sqlite3_bind_int(handle_, i, value)); }
    void bind(int i, const std::string &value) {
        check(sqlite3_bind_text(handle_, i, value.data(), int(value.size()), SQLITE_TRANSIENT));
    }
    void bind(int i, const Embedding &value) {
        check(sqlite3_bind_blob(handle_, i, value.data(), int(value.size() * sizeof(float)),
                                SQLITE_TRANSIENT));
    }
    bool step() {
        int rc = sqlite3_step(handle_);
        if (rc == SQLITE_ROW)
            return true;
        if (rc == SQLITE_DONE)
            return false;
        throw std::runtime_error(sqlite3_errmsg(sqlite3_db_handle(handle_)));
    }
    int integer(int col) const { return sqlite3_column_int(handle_, col); }
    std::string text(int col) const {
        const auto *p = sqlite3_column_text(handle_, col);
        return p ? std::string(reinterpret_cast<const char *>(p), sqlite3_column_bytes(handle_, col))
                 : "";
    }
    Embedding embedding(int col) const {
        int bytes = sqlite3_column_bytes(handle_, col);
        if (bytes <= 0 || bytes % sizeof(float))
            throw std::runtime_error("Invalid embedding in database");
        Embedding vec(bytes / sizeof(float));
        std::memcpy(vec.data(), sqlite3_column_blob(handle_, col), bytes);
        return vec;
    }
};

struct Chunk {
    std::string title, text;
    Embedding embedding;
};
struct Source {
    int id;
    std::string title, text;
    float distance;
    int previewId;
    std::string documentTitle;
};

class Database {
    std::unique_ptr<sqlite3, decltype(&sqlite3_close)> db_{nullptr, &sqlite3_close};
    std::mutex mutex_;
    SearchIndex demo_, docs_;
    void exec(const char *sql) {
        if (sqlite3_exec(db_.get(), sql, nullptr, nullptr, nullptr) != SQLITE_OK)
            throw std::runtime_error(sqlite3_errmsg(db_.get()));
    }
    int scalar(const std::string &sql) {
        Statement s(db_.get(), sql);
        return s.step() ? s.integer(0) : 0;
    }
    int insertRow(const std::string &sql, const std::string &a, const std::string &b,
                  const Embedding &v) {
        Statement s(db_.get(), sql);
        s.bind(1, a);
        s.bind(2, b);
        s.bind(3, v);
        s.step();
        return int(sqlite3_last_insert_rowid(db_.get()));
    }

  public:
    explicit Database(const std::string &path) {
        auto dir = std::filesystem::path(path).parent_path();
        if (!dir.empty())
            std::filesystem::create_directories(dir);
        sqlite3 *raw = nullptr;
        int rc = sqlite3_open(path.c_str(), &raw);
        db_.reset(raw);
        if (rc != SQLITE_OK)
            throw std::runtime_error("Cannot open database: " + path);
        sqlite3_busy_timeout(raw, 10000);
        exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;");
        // Temporary tables belong to this engine connection and disappear on exit.
        exec(R"sql(
            PRAGMA temp_store=FILE;
            CREATE TEMP TABLE imports(token TEXT PRIMARY KEY, count INTEGER DEFAULT 0,
                dims INTEGER DEFAULT 0, preview INTEGER DEFAULT 0, touched INTEGER NOT NULL);
            CREATE TEMP TABLE import_parts(token TEXT REFERENCES imports ON DELETE CASCADE,
                pos INTEGER, text TEXT NOT NULL, embedding BLOB NOT NULL, PRIMARY KEY(token,pos))
                WITHOUT ROWID;
        )sql");
        exec("BEGIN IMMEDIATE");
        try {
            exec(R"sql(
                CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY, value INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS vectors(id INTEGER PRIMARY KEY AUTOINCREMENT,
                    metadata TEXT NOT NULL, category TEXT NOT NULL, embedding BLOB NOT NULL CHECK(length(embedding)=64));
                CREATE TABLE IF NOT EXISTS chunks(id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL, text TEXT NOT NULL, embedding BLOB NOT NULL CHECK(length(embedding)>0 AND length(embedding)%4=0),
                    preview_id INTEGER REFERENCES vectors(id) ON DELETE SET NULL);
                CREATE INDEX IF NOT EXISTS chunks_by_preview ON chunks(preview_id);
                INSERT OR IGNORE INTO state VALUES ('vector_deletes',0),('chunk_deletes',0);
                CREATE TRIGGER IF NOT EXISTS vector_deleted AFTER DELETE ON vectors BEGIN
                    UPDATE state SET value=value+1 WHERE key='vector_deletes'; END;
                CREATE TRIGGER IF NOT EXISTS chunk_deleted AFTER DELETE ON chunks BEGIN
                    UPDATE state SET value=value+1 WHERE key='chunk_deletes';
                    DELETE FROM vectors WHERE id=OLD.preview_id AND NOT EXISTS
                      (SELECT 1 FROM chunks WHERE preview_id=OLD.preview_id); END;
            )sql");
            if (!scalar("SELECT value FROM state WHERE key='seeded'")) {
                loadDemo(
                    [this](const auto &a, const auto &b, const auto &v) { insertVector(a, b, v); });
                exec("INSERT INTO state VALUES ('seeded',1)");
            }
            exec("COMMIT");
        } catch (...) {
            exec("ROLLBACK");
            throw;
        }
    }
    // Serializes use of this connection. A read transaction gives the index,
    // epoch and records the same snapshot even when another engine writes.
    template <class Fn> auto transaction(bool write, Fn fn) {
        std::lock_guard<std::mutex> lock(mutex_);
        exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
        try {
            auto result = fn();
            exec("COMMIT");
            return result;
        } catch (...) {
            exec("ROLLBACK");
            throw;
        }
    }
    int insertVector(const std::string &meta, const std::string &category, const Embedding &embedding) {
        return insertRow("INSERT INTO vectors(metadata,category,embedding) VALUES (?,?,?)", meta,
                         category, embedding);
    }
    int vectorCount() { return scalar("SELECT count(*) FROM vectors"); }
    int chunkCount() { return scalar("SELECT count(*) FROM chunks"); }
    int docDims() { return scalar("SELECT length(embedding)/4 FROM chunks LIMIT 1"); }
    void beginImport(const std::string &token) {
        exec("DELETE FROM imports WHERE touched < unixepoch()-86400");
        Statement s(db_.get(), "INSERT OR IGNORE INTO imports(token,touched) VALUES(?,unixepoch())");
        s.bind(1, token);
        s.step();
    }
    void discardImport(const std::string &token) {
        Statement s(db_.get(), "DELETE FROM imports WHERE token=? AND preview=0");
        s.bind(1, token);
        s.step();
    }
    struct ImportState { int count, dims, preview; };
    ImportState importState(const std::string &token) {
        Statement s(db_.get(), "SELECT count,dims,preview FROM imports WHERE token=?");
        s.bind(1, token);
        if (!s.step()) throw std::invalid_argument("Import expired. Start the document again.");
        return {s.integer(0), s.integer(1), s.integer(2)};
    }
    int appendImport(const std::string &token, int offset, const std::vector<std::string> &texts,
                     const std::vector<Embedding> &embeddings) {
        auto state = importState(token);
        if (state.preview || state.count != offset)
            throw std::invalid_argument("Unexpected import offset");
        int dims = state.dims ? state.dims : int(embeddings.front().size());
        for (size_t i = 0; i < texts.size(); ++i) {
            if (int(embeddings[i].size()) != dims)
                throw std::invalid_argument("Document embedding dimensions changed");
            Statement row(db_.get(), "INSERT INTO import_parts VALUES(?,?,?,?)");
            row.bind(1, token);
            row.bind(2, ++state.count);
            row.bind(3, texts[i]);
            row.bind(4, embeddings[i]);
            row.step();
        }
        Statement s(db_.get(), "UPDATE imports SET count=?,dims=?,touched=unixepoch() WHERE token=?");
        s.bind(1, state.count);
        s.bind(2, dims);
        s.bind(3, token);
        s.step();
        return state.count;
    }
    ImportState finishImport(const std::string &token, int expected, const std::string &title,
                             const Embedding &preview) {
        auto state = importState(token);
        if (expected != state.count) throw std::invalid_argument("Incomplete document");
        if (state.preview) return state;
        int dims = docDims();
        if (dims && dims != state.dims)
            throw std::invalid_argument("Document embedding dimensions changed");
        state.preview = insertVector(title, "doc", preview);
        Statement copy(db_.get(), R"sql(INSERT INTO chunks(title,text,embedding,preview_id)
            SELECT ? || CASE WHEN ?=1 THEN '' ELSE printf(' [%d/%d]',pos,?) END,text,embedding,?
            FROM import_parts WHERE token=? ORDER BY pos)sql");
        copy.bind(1, title);
        copy.bind(2, expected);
        copy.bind(3, expected);
        copy.bind(4, state.preview);
        copy.bind(5, token);
        copy.step();
        Statement clear(db_.get(), "DELETE FROM import_parts WHERE token=?");
        clear.bind(1, token);
        clear.step();
        Statement done(db_.get(), "UPDATE imports SET preview=?,touched=unixepoch() WHERE token=?");
        done.bind(1, state.preview);
        done.bind(2, token);
        done.step();
        return state;
    }
    std::vector<int> insertChunks(const std::vector<Chunk> &chunks, int previewId) {
        int dims = docDims();
        if (!dims)
            dims = int(chunks.front().embedding.size());
        std::vector<int> ids;
        for (const auto &c : chunks) {
            if (int(c.embedding.size()) != dims)
                throw std::invalid_argument("Document embedding dimensions changed");
            Statement insert(
                db_.get(),
                "INSERT INTO chunks(title,text,embedding,preview_id) VALUES(?,?,?,NULLIF(?,0))");
            insert.bind(1, c.title);
            insert.bind(2, c.text);
            insert.bind(3, c.embedding);
            insert.bind(4, previewId);
            insert.step();
            ids.push_back(int(sqlite3_last_insert_rowid(db_.get())));
        }
        return ids;
    }
    bool erase(int id, bool doc) {
        Statement s(db_.get(),
                    doc ? "DELETE FROM chunks WHERE id=?" : "DELETE FROM vectors WHERE id=?");
        s.bind(1, id);
        s.step();
        return sqlite3_changes(db_.get()) != 0;
    }
    SearchIndex &index(bool doc = false) {
        auto &index = doc ? docs_ : demo_;
        int epoch = scalar(doc ? "SELECT value FROM state WHERE key='chunk_deletes'"
                               : "SELECT value FROM state WHERE key='vector_deletes'");
        if (epoch != index.deletionEpoch) {
            index = SearchIndex{};
            index.deletionEpoch = epoch;
        }
        Statement s(db_.get(),
                    doc ? "SELECT id,'','',embedding FROM chunks WHERE id>? ORDER BY id"
                        : "SELECT id,metadata,category,embedding FROM vectors WHERE id>? ORDER BY id");
        s.bind(1, index.lastId());
        try {
            while (s.step())
                index.add({s.integer(0), s.text(1), s.text(2), s.embedding(3)});
        } catch (...) {
            index.deletionEpoch = -1;
            throw;
        }
        return index;
    }
    std::vector<Source> retrieve(const Embedding &q, int k) {
        std::vector<Match> matches;
        if (chunkCount() <= 4096) {
            matches = index(true).find(q, k, "hnsw", cosine);
        } else {
            // Keep RAM bounded for large libraries by scanning SQLite for the nearest k.
            if (docs_.lastId()) docs_ = SearchIndex{};
            Statement rows(db_.get(), "SELECT id,embedding FROM chunks");
            std::priority_queue<Match> best;
            while (rows.step()) {
                auto v = rows.embedding(1);
                if (v.size() != q.size())
                    throw std::invalid_argument("Embedding dimensions differ from the stored index");
                best.emplace(cosine(q, v), rows.integer(0));
                if (int(best.size()) > k) best.pop();
            }
            while (!best.empty()) {
                matches.push_back(best.top());
                best.pop();
            }
            std::reverse(matches.begin(), matches.end());
        }
        std::vector<Source> out;
        for (auto [distance, id] : matches) {
            if (distance > .7f)
                break;
            Statement s(db_.get(), "SELECT c.title,c.text,c.preview_id,COALESCE(v.metadata,c.title) "
                                   "FROM chunks c LEFT JOIN vectors v ON v.id=c.preview_id WHERE c.id=?");
            s.bind(1, id);
            if (s.step())
                out.push_back({id, s.text(0), s.text(1), distance, s.integer(2), s.text(3)});
        }
        return out;
    }
    template <class Fn> void listDocs(Fn emit, int limit = -1, int before = 0) {
        Statement s(db_.get(),
                    "SELECT id,title,substr(text,1,121),length(trim(text))-length(replace(trim(text),' "
                    "',''))+1 FROM chunks WHERE id <= ? ORDER BY id DESC LIMIT ?");
        s.bind(1, before ? before - 1 : std::numeric_limits<int>::max());
        s.bind(2, limit);
        while (s.step())
            emit(s.integer(0), s.text(1), s.text(2), s.integer(3));
    }
};
