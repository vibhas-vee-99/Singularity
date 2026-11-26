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
        auto matches = index(true).find(q, k, "hnsw", cosine);
        std::vector<Source> out;
        for (auto [distance, id] : matches) {
            if (distance > .7f)
                break;
            Statement s(db_.get(), "SELECT title,text FROM chunks WHERE id=?");
            s.bind(1, id);
            if (s.step())
                out.push_back({id, s.text(0), s.text(1), distance});
        }
        return out;
    }
    template <class Fn> void listDocs(Fn emit) {
        Statement s(db_.get(),
                    "SELECT id,title,substr(text,1,121),length(trim(text))-length(replace(trim(text),' "
                    "',''))+1 FROM chunks ORDER BY id DESC");
        while (s.step())
            emit(s.integer(0), s.text(1), s.text(2), s.integer(3));
    }
};
