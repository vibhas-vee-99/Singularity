#pragma once
inline void loadDemo(const std::function<void(const std::string &, const std::string &,
                                              const std::vector<float> &)> &add) {

    // Dims 0-3: CS | Dims 4-7: Math | Dims 8-11: Food | Dims 12-15: Sports
    add("Linked List: nodes connected by pointers", "cs",
        {0.90f, 0.85f, 0.72f, 0.68f, 0.12f, 0.08f, 0.15f, 0.10f, 0.05f, 0.08f, 0.06f, 0.09f, 0.07f,
         0.11f, 0.08f, 0.06f});
    add("Binary Search Tree: O(log n) search and insert", "cs",
        {0.88f, 0.82f, 0.78f, 0.74f, 0.15f, 0.10f, 0.08f, 0.12f, 0.06f, 0.07f, 0.08f, 0.05f, 0.09f,
         0.06f, 0.07f, 0.10f});
    add("Dynamic Programming: memoization overlapping subproblems", "cs",
        {0.82f, 0.76f, 0.88f, 0.80f, 0.20f, 0.18f, 0.12f, 0.09f, 0.07f, 0.06f, 0.08f, 0.07f, 0.08f,
         0.09f, 0.06f, 0.07f});
    add("Graph BFS and DFS: breadth and depth first traversal", "cs",
        {0.85f, 0.80f, 0.75f, 0.82f, 0.18f, 0.14f, 0.10f, 0.08f, 0.06f, 0.09f, 0.07f, 0.06f, 0.10f,
         0.08f, 0.09f, 0.07f});
    add("Hash Table: O(1) lookup with collision chaining", "cs",
        {0.87f, 0.78f, 0.70f, 0.76f, 0.13f, 0.11f, 0.09f, 0.14f, 0.08f, 0.07f, 0.06f, 0.08f, 0.07f,
         0.10f, 0.08f, 0.09f});
    add("Calculus: derivatives integrals and limits", "math",
        {0.12f, 0.15f, 0.18f, 0.10f, 0.91f, 0.86f, 0.78f, 0.72f, 0.08f, 0.06f, 0.07f, 0.09f, 0.07f,
         0.08f, 0.06f, 0.10f});
    add("Linear Algebra: matrices eigenvalues eigenvectors", "math",
        {0.20f, 0.18f, 0.15f, 0.12f, 0.88f, 0.90f, 0.82f, 0.76f, 0.09f, 0.07f, 0.08f, 0.06f, 0.10f,
         0.07f, 0.08f, 0.09f});
    add("Probability: distributions random variables Bayes theorem", "math",
        {0.15f, 0.12f, 0.20f, 0.18f, 0.84f, 0.80f, 0.88f, 0.82f, 0.07f, 0.08f, 0.06f, 0.10f, 0.09f,
         0.06f, 0.09f, 0.08f});
    add("Number Theory: primes modular arithmetic RSA cryptography", "math",
        {0.22f, 0.16f, 0.14f, 0.20f, 0.80f, 0.85f, 0.76f, 0.90f, 0.08f, 0.09f, 0.07f, 0.06f, 0.08f,
         0.10f, 0.07f, 0.06f});
    add("Combinatorics: permutations combinations generating functions", "math",
        {0.18f, 0.20f, 0.16f, 0.14f, 0.86f, 0.78f, 0.84f, 0.80f, 0.06f, 0.07f, 0.09f, 0.08f, 0.06f,
         0.09f, 0.10f, 0.07f});
    add("Neapolitan Pizza: wood-fired dough San Marzano tomatoes", "food",
        {0.08f, 0.06f, 0.09f, 0.07f, 0.07f, 0.08f, 0.06f, 0.09f, 0.90f, 0.86f, 0.78f, 0.72f, 0.08f,
         0.06f, 0.09f, 0.07f});
    add("Sushi: vinegared rice raw fish and nori rolls", "food",
        {0.06f, 0.08f, 0.07f, 0.09f, 0.09f, 0.06f, 0.08f, 0.07f, 0.86f, 0.90f, 0.82f, 0.76f, 0.07f,
         0.09f, 0.06f, 0.08f});
    add("Ramen: noodle soup with chashu pork and soft-boiled eggs", "food",
        {0.09f, 0.07f, 0.06f, 0.08f, 0.08f, 0.09f, 0.07f, 0.06f, 0.82f, 0.78f, 0.90f, 0.84f, 0.09f,
         0.07f, 0.08f, 0.06f});
    add("Tacos: corn tortillas with carnitas salsa and cilantro", "food",
        {0.07f, 0.09f, 0.08f, 0.06f, 0.06f, 0.07f, 0.09f, 0.08f, 0.78f, 0.82f, 0.86f, 0.90f, 0.06f,
         0.08f, 0.07f, 0.09f});
    add("Croissant: laminated pastry with buttery flaky layers", "food",
        {0.06f, 0.07f, 0.10f, 0.09f, 0.10f, 0.06f, 0.07f, 0.10f, 0.85f, 0.80f, 0.76f, 0.82f, 0.09f,
         0.07f, 0.10f, 0.06f});
    add("Basketball: fast-paced shooting dribbling slam dunks", "sports",
        {0.09f, 0.07f, 0.08f, 0.10f, 0.08f, 0.09f, 0.07f, 0.06f, 0.08f, 0.07f, 0.09f, 0.06f, 0.91f,
         0.85f, 0.78f, 0.72f});
    add("Football: tackles touchdowns field goals and strategy", "sports",
        {0.07f, 0.09f, 0.06f, 0.08f, 0.09f, 0.07f, 0.10f, 0.08f, 0.07f, 0.09f, 0.08f, 0.07f, 0.87f,
         0.89f, 0.82f, 0.76f});
    add("Tennis: racket volleys groundstrokes and Wimbledon serves", "sports",
        {0.08f, 0.06f, 0.09f, 0.07f, 0.07f, 0.08f, 0.06f, 0.09f, 0.09f, 0.06f, 0.07f, 0.08f, 0.83f,
         0.80f, 0.88f, 0.82f});
    add("Chess: openings endgames tactics strategic board game", "sports",
        {0.25f, 0.20f, 0.22f, 0.18f, 0.22f, 0.18f, 0.20f, 0.15f, 0.06f, 0.08f, 0.07f, 0.09f, 0.80f,
         0.84f, 0.78f, 0.90f});
    add("Swimming: butterfly freestyle backstroke Olympic competition", "sports",
        {0.06f, 0.08f, 0.07f, 0.09f, 0.08f, 0.06f, 0.09f, 0.07f, 0.10f, 0.08f, 0.06f, 0.07f, 0.85f,
         0.82f, 0.86f, 0.80f});
    const char *categories[] = {"cs", "math", "food", "sports"};
    const char *topics[][11] = {
        {"Trie: prefix lookup in a word dictionary", "Heap: priority queue for scheduling",
         "Merge Sort: stable divide-and-conquer sorting",
         "Dijkstra: shortest paths with nonnegative weights", "B-Tree: page-oriented database index",
         "Union Find: disjoint set connectivity", "Bloom Filter: probabilistic set membership",
         "Stack: last-in first-out operations", "Deque: insertion and removal at either end",
         "Topological Sort: ordering dependencies",
         "LRU Cache: evicting the least recently used entry"},
        {"Eigenvalues: scaling along invariant directions",
         "Fourier Series: periodic signals in harmonics", "Gradient: direction of steepest ascent",
         "Bayes Rule: updating probabilities with evidence",
         "Graph Theory: paths cycles and connectivity", "Convexity: line segments and feasible regions",
         "Modular Arithmetic: remainders and congruences",
         "Variance: squared dispersion around the mean", "Factorials: counting ordered arrangements",
         "Integration: accumulation over intervals",
         "Least Squares: fitting by minimizing squared errors"},
        {"Risotto: stirring rice with stock", "Sourdough: naturally fermented bread",
         "Pho: rice noodles in spiced broth", "Falafel: fried chickpea fritters",
         "Kimchi: fermented cabbage and chili", "Paella: saffron rice cooked in a shallow pan",
         "Pesto: basil pine nuts and olive oil", "Gnocchi: small potato dumplings",
         "Dal: simmered lentils with spices", "Dosa: crisp fermented rice and lentil crepe",
         "Hummus: chickpeas blended with tahini"},
        {"Cricket: wickets overs and batting", "Badminton: shuttlecock rallies across a net",
         "Volleyball: sets serves and blocks", "Rowing: synchronized strokes on the water",
         "Cycling: road races and time trials", "Archery: aiming arrows at a target",
         "Gymnastics: balance vault and floor routines", "Hockey: passing and shooting on goal",
         "Marathon: long-distance endurance running", "Table Tennis: spin and fast rallies",
         "Climbing: routes holds and technical footwork"}};
    // Repeatable illustrative vectors, using the four semantic dimension groups above.
    std::mt19937 rng(64016);
    for (int group = 0; group < 4; ++group) {
        for (const auto *topic : topics[group]) {
            std::vector<float> v(16);
            for (int i = 0; i < 16; ++i)
                v[i] = (i / 4 == group ? .70f : .06f) + float(rng() % 130) / 1000;
            add(topic, categories[group], v);
        }
    }
}
