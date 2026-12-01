export const categories = {
  cs: { name: 'Computing', color: '#a495ff', ink: '#6551b9' },
  math: { name: 'Mathematics', color: '#72d2de', ink: '#186976' },
  food: { name: 'Food', color: '#ffa16d', ink: '#a84b25' },
  sports: { name: 'Sports', color: '#acd983', ink: '#45712d' },
  doc: { name: 'Documents', color: '#f7a4d4', ink: '#964575' },
};
export const categoryOf = (key) =>
  categories[key] ?? { name: key || 'Other', color: '#becada', ink: '#515d70' };
// SQLite IDs persist across sorting, searching and switching map views.
const vectorPalette = [
  '#b79cff',
  '#ffc476',
  '#72ddac',
  '#ff91b5',
  '#81abff',
  '#efdf78',
  '#f79b79',
  '#90d9ff',
];
export const vectorColor = (id) => vectorPalette[id % vectorPalette.length];
export const algorithms = { hnsw: 'HNSW', kdtree: 'KD-Tree', bruteforce: 'Brute force' };
const vocabulary = [
  'algorithm data tree graph array linked hash stack queue sort binary dynamic programming recursion complexity pointer node search insert bfs dfs heap trie',
  'calculus matrix probability theorem integral derivative linear algebra equation function prime modular combinatorics permutation eigenvalue statistics proof',
  'food pizza sushi ramen pasta recipe cook eat restaurant dish ingredient flavor spice noodle bread croissant taco fish rice soup',
  'sport basketball football tennis chess swim game play score team athlete competition match tournament olympic dribble tackle serve',
].map((group) => group.split(' '));

// Keep the engine's four groups of four demo dimensions. Identical queries
// get identical embeddings so the three algorithm timings can be compared.
export function embed(text) {
  const words = text.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const scores = vocabulary.map(
    (group) =>
      words.filter((word) =>
        group.some((keyword) => word.includes(keyword) || keyword.startsWith(word)),
      ).length,
  );
  const peak = Math.max(1, ...scores);
  return scores.flatMap((score) =>
    [1, 1, 0.92, 0.87].map((weight) => (score ? ((0.88 * score) / peak) * weight : 0.08)),
  );
}

const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const normalize = (a) => {
  const length = Math.sqrt(dot(a, a));
  return length > 1e-12 ? a.map((v) => v / length) : a.map(() => 0);
};

// Fit one centered PCA basis per index snapshot. Both queries and records use it.
export function fitProjection(items) {
  if (!items.length) return () => [0, 0];
  const dims = items[0].embedding.length;
  const mean = Array(dims).fill(0);
  for (const { embedding } of items)
    embedding.forEach((v, i) => {
      mean[i] += v / items.length;
    });
  const centered = items.map(({ embedding }) => embedding.map((v, i) => v - mean[i]));
  const cov = Array.from({ length: dims }, () => Array(dims).fill(0));
  for (const row of centered) {
    for (let i = 0; i < dims; i++) {
      for (let j = 0; j < dims; j++) cov[i][j] += row[i] * row[j];
    }
  }
  function axis(exclude) {
    const orthogonal = (vector) => {
      if (!exclude) return vector;
      const component = dot(vector, exclude);
      return vector.map((v, i) => v - component * exclude[i]);
    };
    let current = normalize(cov.map(orthogonal).reduce((a, b) => (dot(a, a) >= dot(b, b) ? a : b)));
    for (let step = 0; step < 160; step++) {
      const next = normalize(orthogonal(cov.map((row) => dot(row, current))));
      if (Math.abs(dot(current, next)) > 1 - 1e-10) return next;
      current = next;
    }
    return current;
  }
  const first = axis(null),
    second = axis(first);
  return (embedding) => {
    const centeredQuery = embedding.map((v, i) => v - mean[i]);
    return [dot(centeredQuery, first), dot(centeredQuery, second)];
  };
}
