import { describe, it, expect } from 'vitest';
import { bm25Search } from '../src/search/bm25.js';

const docs = [
  { path: '/ru.md', content: 'Москва столица России', title: 'moscow' },
  { path: '/zh.md', content: 'BM25算法用于搜索', title: 'ranking' },
  { path: '/en.md', content: 'gardening tips for growing tomatoes', title: 'garden' },
];

function paths(query: string): string[] {
  return bm25Search(query, docs).map((r) => r.path);
}

describe('bm25 with other scripts', () => {
  it('finds a Russian word', () => {
    expect(paths('Москва')).toEqual(['/ru.md']);
  });

  it('finds a Chinese word inside a sentence', () => {
    expect(paths('算法')).toEqual(['/zh.md']);
  });

  it('still finds a Latin word that touches Chinese text', () => {
    expect(paths('bm25')).toEqual(['/zh.md']);
  });
});
