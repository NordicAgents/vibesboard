# How Vibesboard answers questions from files

Owners choose **Add knowledge** after creating an agent, upload files or add links, then select **Try chat**. The server retrieves references before generation. The model never needs a separate file search tool.

```mermaid
flowchart TD
    U[Upload] --> S[Object storage]
    S --> T[Extract text and check limits]
    T --> P[1200 characters per passage, 200 overlap]
    P --> E[Embed batches of up to 48]
    E --> D[(PostgreSQL and pgvector)]
    E -->|Temporary errors| R[Retry failed batch up to twice]
    R -->|Success| D
    R -->|Exhausted| X[Reason and Retry beside file]
    Q[Question] --> V[Check tenant, agent, attachments and file versions]
    V --> C{Warm index?}
    C -->|Yes| M[Reuse text and BM25 postings]
    C -->|No| L[Rebuild from stored passages]
    D --> L
    L --> M
    M --> A[Smallest whole files up to 18k characters]
    M -->|Overflow| B[BM25 lexical top 32]
    Q -->|Overflow| G[Embed question]
    G --> K[Cosine semantic top 32]
    D --> K
    B --> F[Reciprocal rank fusion]
    K --> F
    F --> H[Top 8 passages]
    A --> Z[Prompt with references]
    H --> Z
    Z --> Y[Model answer]
```

## Retrieval choices

- All readable files are indexed at upload so smaller files can move into retrieval when a collection grows. The direct budget is shared across files. The combined budget for file text, excerpts and up to five source pages is 30,000 characters, excluding labels and separators.
- In the local demo, Gemini Embedding 001 produces 1,536-dimensional vectors for documents and queries. Workspace-specific embedding providers are still supported. Re-index documents when changing model, including models with the same vector width.
- Each overflow passage is one BM25 document. The tokenizer normalizes Unicode and matches letter and number runs. BM25 uses k1 = 1.2 and b = 0.75. Terms are limited to the first 64 unique tokens.
- Both rankings refer to the same file key and chunk position. RRF adds 1 / (60 + rank) from each list, starting at rank 1. Rank fusion avoids comparing raw cosine similarity with BM25 scores. If embeddings fail, lexical retrieval can still supply context.
- Retrieval always checks permissible file keys and current metadata. Each process caches the assembled text and postings for up to five minutes, with a combined budget of four million extracted characters and 128 entries. Concurrent cold requests share one build per version. Deletion or re-indexing changes the cache key. Cold builds read indexed passages from PostgreSQL without loading vectors into application memory. A missing index may require reading original files, four at a time.
- The cache is process-local. A collection over the cache budget rebuilds on demand. This is a scale limit for unusually large collections. The character budget does not represent actual heap bytes.
- The server retries temporary provider errors twice per batch. The browser independently retries interrupted or transient upload-processing requests twice while open. Permanent failures show a reason. The browser has no durable job queue.

## Implementation and references

- [Knowledge editor](../apps/web/components/agents/tools-files-manager.tsx), [ingestion](../packages/ai/src/file-search.ts), [embedding batches](../packages/ai/src/embed-batches.ts)
- [File authorization](../packages/ai/src/context-builder.ts), [corpus cache](../packages/retrieval/src/strategies/corpus.ts), [vector store](../packages/ai/src/rag-store.ts)
- [BM25 and RRF](../packages/retrieval/src/strategies/hybrid.ts), [prompt assembly](../packages/retrieval/src/strategies/direct.ts)
- [Elastic on RRF](https://www.elastic.co/what-is/reciprocal-rank-fusion), [Azure AI Search ranking](https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking), [Gemini embedding models](https://ai.google.dev/gemini-api/docs/embeddings)
