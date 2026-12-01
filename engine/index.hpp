#pragma once
#include <algorithm>
#include <cmath>
#include <functional>
#include <limits>
#include <map>
#include <memory>
#include <queue>
#include <random>
#include <set>
#include <stdexcept>
#include <string>
#include <tuple>
#include <unordered_map>
#include <vector>

using Embedding = std::vector<float>;
using Match = std::pair<float, int>;
struct VectorItem {
    int id;
    std::string metadata, category;
    Embedding emb;
};
using DistFn = float (*)(const Embedding &, const Embedding &);

inline float cosine(const Embedding &a, const Embedding &b) {
    double ab = 0, aa = 0, bb = 0;
    for (size_t i = 0; i < a.size(); ++i) {
        const double x = a[i], y = b[i];
        ab += x * y;
        aa += x * x;
        bb += y * y;
    }
    return aa && bb ? float(1 - std::clamp(ab / std::sqrt(aa * bb), -1.0, 1.0)) : 1.0f;
}
inline float euclidean(const Embedding &a, const Embedding &b) {
    double total = 0;
    for (size_t i = 0; i < a.size(); ++i) {
        double d = double(a[i]) - b[i];
        total += d * d;
    }
    return float(std::sqrt(total));
}
inline float manhattan(const Embedding &a, const Embedding &b) {
    double total = 0;
    for (size_t i = 0; i < a.size(); ++i)
        total += std::abs(double(a[i]) - b[i]);
    return float(total);
}
inline DistFn distanceFor(const std::string &name) {
    if (name == "cosine")
        return cosine;
    if (name == "euclidean")
        return euclidean;
    if (name == "manhattan")
        return manhattan;
    throw std::invalid_argument("Unknown distance metric");
}

#include "hnsw.hpp"

// Map nodes own each embedding exactly once. Both graph and tree reference
// their stable addresses. A balanced tree is built only when a KD query needs it.
class SearchIndex {
    std::map<int, VectorItem> rows_;
    HNSW graph_;
    std::vector<const VectorItem *> tree_;
    bool treeDirty_ = true;
    using Heap = std::priority_queue<Match>;

    static void consider(Heap &best, const VectorItem &row, const Embedding &q, int k, DistFn dist) {
        Match candidate{dist(q, row.emb), row.id};
        if (int(best.size()) < k)
            best.push(candidate);
        else if (candidate < best.top()) {
            best.pop();
            best.push(candidate);
        }
    }

    void balance(int lo, int hi, int depth) {
        if (lo >= hi)
            return;
        int mid = lo + (hi - lo) / 2;
        size_t axis = depth % tree_[lo]->emb.size();
        std::nth_element(tree_.begin() + lo, tree_.begin() + mid, tree_.begin() + hi,
                         [axis](auto a, auto b) { return a->emb[axis] < b->emb[axis]; });
        balance(lo, mid, depth + 1);
        balance(mid + 1, hi, depth + 1);
    }
    void visit(int lo, int hi, int depth, const Embedding &q, int k, DistFn dist, Heap &best) const {
        if (lo >= hi)
            return;
        int mid = lo + (hi - lo) / 2;
        const auto &row = *tree_[mid];
        consider(best, row, q, k, dist);
        size_t axis = depth % q.size();
        float delta = q[axis] - row.emb[axis];
        bool left = delta < 0;
        visit(left ? lo : mid + 1, left ? mid : hi, depth + 1, q, k, dist, best);
        // Axis distance only bounds L1 and L2 on raw coordinates.
        if (dist == cosine || int(best.size()) < k || std::abs(delta) <= best.top().first)
            visit(left ? mid + 1 : lo, left ? hi : mid, depth + 1, q, k, dist, best);
    }

  public:
    int deletionEpoch = -1;
    int lastId() const { return rows_.empty() ? 0 : rows_.rbegin()->first; }
    const auto &rows() const { return rows_; }
    auto graphInfo() { return graph_.getInfo(); }
    void add(VectorItem row) {
        int id = row.id;
        auto it = rows_.emplace(id, std::move(row)).first;
        graph_.insert(it->second, cosine);
        treeDirty_ = true;
    }
    void prepareTree() {
        if (!treeDirty_) return;
        tree_.clear();
        for (auto &entry : rows_) tree_.push_back(&entry.second);
        balance(0, int(tree_.size()), 0);
        treeDirty_ = false;
    }
    std::vector<Match> find(const Embedding &q, int k, const std::string &algorithm, DistFn dist,
                            int efSearch = 64) {
        if (!rows_.empty() && rows_.begin()->second.emb.size() != q.size())
            throw std::invalid_argument("Embedding dimensions differ from the stored index");
        if (algorithm == "hnsw")
            return graph_.knn(q, k, std::max(efSearch, k), dist);
        Heap best;
        if (algorithm == "kdtree") {
            prepareTree();
            visit(0, int(tree_.size()), 0, q, k, dist, best);
        } else if (algorithm == "bruteforce") {
            for (const auto &entry : rows_)
                consider(best, entry.second, q, k, dist);
        } else
            throw std::invalid_argument("Unknown search algorithm");
        std::vector<Match> result(best.size());
        for (size_t i = result.size(); i; --i) {
            result[i - 1] = best.top();
            best.pop();
        }
        return result;
    }
};
