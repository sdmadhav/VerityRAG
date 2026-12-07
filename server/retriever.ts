import type {
  DocumentChunk,
  QueryConfig,
  RetrievedPassage,
} from '../shared/types.ts';

const STOPWORDS = new Set([
  'a', 'about', 'after', 'all', 'also', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'been', 'before', 'being', 'between', 'both', 'by', 'can', 'could',
  'describe', 'did', 'do', 'does', 'during', 'each', 'explain', 'for', 'from',
  'give', 'had', 'has', 'have', 'he', 'her', 'here', 'hers', 'him', 'his',
  'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'just', 'like', 'list',
  'may', 'me', 'might', 'more', 'most', 'my', 'no', 'not', 'of', 'on', 'onto',
  'or', 'our', 'ours', 'out', 'over', 'per', 'she', 'should', 'since', 'so',
  'some', 'such', 'tell', 'than', 'that', 'the', 'their', 'theirs', 'them',
  'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too',
  'under', 'until', 'up', 'upon', 'used', 'using', 'very', 'via', 'was', 'we',
  'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'within', 'without', 'would', 'you', 'your', 'yours',
]);

export function normalizeQueryConfig(input?: Partial<QueryConfig>): QueryConfig {
  const rawK = Number(input?.topK ?? 4);
  const rawThreshold = Number(input?.relevanceThreshold ?? 0.22);

  const topK = Math.min(10, Math.max(1, Math.round(Number.isFinite(rawK) ? rawK : 4)));
  const relevanceThreshold = Math.min(
    0.95,
    Math.max(0.05, Number((Number.isFinite(rawThreshold) ? rawThreshold : 0.22).toFixed(2)))
  );

  return { topK, relevanceThreshold };
}

function normalizeToken(token: string): string {
  let t = token.toLowerCase();
  if (t.length > 4 && t.endsWith('ies')) {
    t = `${t.slice(0, -3)}y`;
  } else if (t.length > 4 && t.endsWith('ing')) {
    t = t.slice(0, -3);
  } else if (t.length > 4 && t.endsWith('ed')) {
    t = t.slice(0, -2);
  } else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) {
    t = t.slice(0, -1);
  }
  return t;
}

export function tokenize(text: string): string[] {
  const rawMatches = text.toLowerCase().match(/[a-z0-9]+(?:[._-][a-z0-9]+)*/g);
  if (!rawMatches) return [];

  const tokens: string[] = [];
  for (const raw of rawMatches) {
    // Also split hyphen/underscore compounds so both compound and parts match
    const parts = raw.split(/[._-]+/).filter(Boolean);
    for (const part of parts) {
      if (part.length < 2 && !/\d/.test(part)) continue;
      if (STOPWORDS.has(part)) continue;
      tokens.push(normalizeToken(part));
    }
  }
  return tokens;
}

export function retrieveTopPassages(
  query: string,
  chunks: DocumentChunk[],
  rawConfig?: Partial<QueryConfig>
): RetrievedPassage[] {
  const config = normalizeQueryConfig(rawConfig);
  const queryTokens = tokenize(query);

  if (chunks.length === 0 || queryTokens.length === 0) {
    return [];
  }

  const uniqueQueryTerms = Array.from(new Set(queryTokens));
  const N = chunks.length;

  // Tokenize each chunk and compute document frequencies
  const chunkTokensList: string[][] = [];
  const chunkTermFreqs: Map<string, number>[] = [];
  const docFreq = new Map<string, number>();

  let totalDocLen = 0;
  for (const chunk of chunks) {
    const tokens = tokenize(chunk.text);
    chunkTokensList.push(tokens);
    totalDocLen += tokens.length;

    const tfMap = new Map<string, number>();
    for (const tok of tokens) {
      tfMap.set(tok, (tfMap.get(tok) ?? 0) + 1);
    }
    chunkTermFreqs.push(tfMap);

    for (const term of tfMap.keys()) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const avgDocLen = Math.max(1, totalDocLen / N);
  const k1 = 1.5;
  const b = 0.75;

  const idf = (term: string): number => {
    const df = docFreq.get(term) ?? 0;
    return Math.log((N + 1) / (df + 1)) + 1;
  };

  // Query TF-IDF vector
  const queryTf = new Map<string, number>();
  for (const tok of queryTokens) {
    queryTf.set(tok, (queryTf.get(tok) ?? 0) + 1);
  }
  const queryWeights = new Map<string, number>();
  let queryNormSq = 0;
  for (const [term, tf] of queryTf.entries()) {
    const w = (1 + Math.log(tf)) * idf(term);
    queryWeights.set(term, w);
    queryNormSq += w * w;
  }
  const queryNorm = Math.sqrt(queryNormSq) || 1;

  // Bigram phrase set for mild exact-sequence boost
  const queryBigrams: string[] = [];
  for (let i = 0; i < queryTokens.length - 1; i++) {
    queryBigrams.push(`${queryTokens[i]} ${queryTokens[i + 1]}`);
  }

  const scored: RetrievedPassage[] = chunks.map((chunk, idx) => {
    const tfMap = chunkTermFreqs[idx];
    const docLen = Math.max(1, chunkTokensList[idx].length);

    let dotProduct = 0;
    let docNormSq = 0;
    for (const [term, tf] of tfMap.entries()) {
      const dw = (1 + Math.log(tf)) * idf(term);
      docNormSq += dw * dw;
      const qw = queryWeights.get(term);
      if (qw !== undefined) {
        dotProduct += qw * dw;
      }
    }
    const docNorm = Math.sqrt(docNormSq) || 1;
    const cosineScore = dotProduct / (queryNorm * docNorm);

    // BM25 accumulation over unique query terms
    let bm25Raw = 0;
    const matchedTerms: string[] = [];
    for (const qTerm of uniqueQueryTerms) {
      const tf = tfMap.get(qTerm) ?? 0;
      if (tf > 0) {
        matchedTerms.push(qTerm);
        const termIdf = idf(qTerm);
        const numerator = tf * (k1 + 1);
        const denominator = tf + k1 * (1 - b + b * (docLen / avgDocLen));
        bm25Raw += termIdf * (numerator / denominator);
      }
    }

    if (matchedTerms.length === 0) {
      return {
        chunk,
        score: 0,
        bm25Score: 0,
        cosineScore: 0,
        termCoverage: 0,
        matchedTerms: [],
        aboveThreshold: false,
      };
    }

    const termCoverage = matchedTerms.length / uniqueQueryTerms.length;
    const bm25Score = 1 - Math.exp(-bm25Raw / (Math.max(1, uniqueQueryTerms.length) * 1.45));

    // Check consecutive token bigrams inside chunk
    let bigramHits = 0;
    if (queryBigrams.length > 0) {
      const chunkTokenStream = chunkTokensList[idx].join(' ');
      for (const bg of queryBigrams) {
        if (chunkTokenStream.includes(bg)) bigramHits++;
      }
    }
    const phraseBonus = queryBigrams.length > 0 ? 0.08 * (bigramHits / queryBigrams.length) : 0;

    const composite = Math.min(
      1,
      Math.max(
        0,
        0.45 * Math.pow(termCoverage, 1.3) +
          0.35 * bm25Score * Math.sqrt(termCoverage) +
          0.2 * cosineScore +
          phraseBonus
      )
    );
    const roundedScore = Number(composite.toFixed(3));

    return {
      chunk,
      score: roundedScore,
      bm25Score: Number(bm25Score.toFixed(3)),
      cosineScore: Number(cosineScore.toFixed(3)),
      termCoverage: Number(termCoverage.toFixed(3)),
      matchedTerms,
      aboveThreshold: roundedScore >= config.relevanceThreshold,
    };
  });

  return scored
    .sort((a, b) => b.score - a.score || a.chunk.chunkIndex - b.chunk.chunkIndex)
    .slice(0, config.topK);
}
