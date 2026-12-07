import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import multer, { MulterError } from 'multer';
import {
  MAX_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
  type ChunkConfig,
  type CorpusSnapshot,
  type DocumentChunk,
  type IngestedDocument,
  type QueryResponse,
} from './shared/types.ts';
import { chunkDocuments, normalizeChunkConfig } from './server/chunker.ts';
import { detectInjectionSignals, synthesizeGroundedAnswer } from './server/gemini.ts';
import { IngestionError, parseUploadedFile } from './server/ingestion.ts';
import { normalizeQueryConfig, retrieveTopPassages } from './server/retriever.ts';
import { BUILT_IN_SAMPLE_BRIEFS } from './server/samples.ts';

interface SessionCorpus {
  documents: IngestedDocument[];
  chunks: DocumentChunk[];
  config: ChunkConfig;
}

const sessionStore = new Map<string, SessionCorpus>();

function getSessionId(req: Request): string {
  const headerId = req.header('x-session-id');
  if (headerId && /^[a-zA-Z0-9_-]{1,64}$/.test(headerId)) {
    return headerId;
  }
  return 'default';
}

function getOrCreateSession(sessionId: string): SessionCorpus {
  let entry = sessionStore.get(sessionId);
  if (!entry) {
    const defaultConfig = normalizeChunkConfig();
    entry = {
      documents: [],
      chunks: [],
      config: defaultConfig,
    };
    sessionStore.set(sessionId, entry);
  }
  return entry;
}

function rebuildChunks(session: SessionCorpus): CorpusSnapshot {
  session.chunks = chunkDocuments(session.documents, session.config);
  return {
    documents: session.documents,
    chunks: session.chunks,
    config: session.config,
  };
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 10,
  },
});

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
    supportedExtensions: SUPPORTED_EXTENSIONS,
  });
});

app.get('/api/corpus', (req: Request, res: Response) => {
  const session = getOrCreateSession(getSessionId(req));
  res.json({
    documents: session.documents,
    chunks: session.chunks,
    config: session.config,
  } satisfies CorpusSnapshot);
});

app.post('/api/documents/upload', (req: Request, res: Response, next: NextFunction) => {
  upload.array('files', 10)(req, res, async (uploadErr: unknown) => {
    if (uploadErr instanceof MulterError) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: `File exceeds the ${(MAX_FILE_SIZE_BYTES / (1024 * 1024)).toFixed(0)} MB per-file upload cap.`,
        });
        return;
      }
      res.status(400).json({ error: uploadErr.message });
      return;
    }
    if (uploadErr) {
      next(uploadErr);
      return;
    }

    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (files.length === 0) {
      res.status(400).json({ error: 'No files were attached in the upload request.' });
      return;
    }

    const session = getOrCreateSession(getSessionId(req));
    const added: IngestedDocument[] = [];
    const errors: Array<{ fileName: string; message: string }> = [];

    for (const file of files) {
      try {
        const parsed = await parseUploadedFile({
          originalname: file.originalname,
          mimetype: file.mimetype,
          buffer: file.buffer,
          isSample: false,
        });
        // Replace existing document if same name is re-uploaded in this session
        session.documents = session.documents.filter((d) => d.docName !== parsed.docName);
        session.documents.push(parsed);
        added.push(parsed);
      } catch (err) {
        const message =
          err instanceof IngestionError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Failed to parse uploaded file.';
        errors.push({ fileName: file.originalname, message });
      }
    }

    const corpus = rebuildChunks(session);
    if (added.length === 0 && errors.length > 0) {
      res.status(400).json({
        error: errors.map((e) => `${e.fileName}: ${e.message}`).join(' '),
        errors,
        corpus,
      });
      return;
    }

    res.json({ added, errors, corpus });
  });
});

app.post('/api/documents/samples', async (req: Request, res: Response) => {
  const session = getOrCreateSession(getSessionId(req));
  const replace = Boolean((req.body as { replace?: boolean } | undefined)?.replace);

  if (replace) {
    session.documents = [];
  }

  const added: IngestedDocument[] = [];
  for (const sample of BUILT_IN_SAMPLE_BRIEFS) {
    const parsed = await parseUploadedFile({
      originalname: sample.filename,
      mimetype: sample.mimetype,
      buffer: Buffer.from(sample.content, 'utf8'),
      isSample: true,
    });
    session.documents = session.documents.filter((d) => d.docName !== parsed.docName);
    session.documents.push(parsed);
    added.push(parsed);
  }

  const corpus = rebuildChunks(session);
  res.json({ added, corpus });
});

app.delete('/api/documents/:docId', (req: Request, res: Response) => {
  const session = getOrCreateSession(getSessionId(req));
  const targetId = String(req.params.docId ?? '');
  const prevLen = session.documents.length;
  session.documents = session.documents.filter((d) => d.docId !== targetId);

  if (session.documents.length === prevLen) {
    res.status(404).json({ error: 'Document not found in active session corpus.' });
    return;
  }

  const corpus = rebuildChunks(session);
  res.json({ corpus });
});

app.delete('/api/documents', (req: Request, res: Response) => {
  const session = getOrCreateSession(getSessionId(req));
  session.documents = [];
  const corpus = rebuildChunks(session);
  res.json({ corpus });
});

app.post('/api/chunks/preview', (req: Request, res: Response) => {
  const session = getOrCreateSession(getSessionId(req));
  const body = (req.body ?? {}) as Partial<ChunkConfig>;
  session.config = normalizeChunkConfig({
    chunkSize: body.chunkSize ?? session.config.chunkSize,
    chunkOverlap: body.chunkOverlap ?? session.config.chunkOverlap,
  });

  const corpus = rebuildChunks(session);
  res.json(corpus);
});

app.post('/api/chat', async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const session = getOrCreateSession(getSessionId(req));
  const body = (req.body ?? {}) as {
    query?: string;
    topK?: number;
    relevanceThreshold?: number;
    chunkSize?: number;
    chunkOverlap?: number;
  };

  const query = String(body.query ?? '').trim();
  if (!query) {
    res.status(400).json({ error: 'Please enter a non-empty question.' });
    return;
  }

  if (body.chunkSize !== undefined || body.chunkOverlap !== undefined) {
    session.config = normalizeChunkConfig({
      chunkSize: body.chunkSize ?? session.config.chunkSize,
      chunkOverlap: body.chunkOverlap ?? session.config.chunkOverlap,
    });
    rebuildChunks(session);
  }

  const queryConfig = normalizeQueryConfig({
    topK: body.topK,
    relevanceThreshold: body.relevanceThreshold,
  });

  // Deterministic abstention if no documents are loaded
  if (session.chunks.length === 0) {
    const emptyResponse: QueryResponse = {
      query,
      abstained: true,
      abstentionReason: 'No documents are currently loaded in the corpus.',
      answer:
        'Abstained: No documents are loaded in your active workspace. Upload TXT, MD, CSV, or text-based PDF files (or load the built-in research briefs) before querying.',
      citedChunkIds: [],
      citations: [],
      retrievedPassages: [],
      topScore: 0,
      thresholdUsed: queryConfig.relevanceThreshold,
      promptIsolationApplied: false,
      injectionSignalsDetected: [],
      modelUsed: null,
      latencyMs: Date.now() - startedAt,
    };
    res.json(emptyResponse);
    return;
  }

  const retrievedPassages = retrieveTopPassages(query, session.chunks, queryConfig);
  const topScore = retrievedPassages.length > 0 ? retrievedPassages[0].score : 0;
  const passingPassages = retrievedPassages.filter((p) => p.aboveThreshold);
  const injectionSignalsDetected = detectInjectionSignals(retrievedPassages);

  // Explicit abstention gate when top passage falls below relevance threshold
  if (passingPassages.length === 0) {
    const abstainReason =
      topScore === 0
        ? 'Zero lexical or semantic overlap found between your query and any indexed chunk.'
        : `Top retrieved passage scored ${topScore.toFixed(3)}, which is below the configured relevance threshold of ${queryConfig.relevanceThreshold.toFixed(2)}.`;

    const abstainedResponse: QueryResponse = {
      query,
      abstained: true,
      abstentionReason: abstainReason,
      answer: `Abstained from synthesis: ${abstainReason} Lower the relevance threshold in the Retrieval Inspector only if you want to inspect weak matches, or upload documents covering this topic.`,
      citedChunkIds: [],
      citations: [],
      retrievedPassages,
      topScore,
      thresholdUsed: queryConfig.relevanceThreshold,
      promptIsolationApplied: false,
      injectionSignalsDetected,
      modelUsed: null,
      latencyMs: Date.now() - startedAt,
    };
    res.json(abstainedResponse);
    return;
  }

  try {
    const synthesis = await synthesizeGroundedAnswer({
      query,
      passages: passingPassages,
    });

    const result: QueryResponse = {
      query,
      abstained: synthesis.insufficientEvidence,
      abstentionReason: synthesis.insufficientEvidence
        ? 'Retrieved passages met the lexical threshold, but did not contain sufficient evidence to verify a direct answer.'
        : null,
      answer: synthesis.answer,
      citedChunkIds: synthesis.citedChunkIds,
      citations: synthesis.citations,
      retrievedPassages,
      topScore,
      thresholdUsed: queryConfig.relevanceThreshold,
      promptIsolationApplied: true,
      injectionSignalsDetected,
      modelUsed: synthesis.modelUsed,
      latencyMs: Date.now() - startedAt,
    };
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini synthesis request failed.';
    res.status(502).json({
      error: message,
      retrievedPassages,
      topScore,
      thresholdUsed: queryConfig.relevanceThreshold,
      injectionSignalsDetected,
    });
  }
});

// Global error handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({ error: message });
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`VerityRAG server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
