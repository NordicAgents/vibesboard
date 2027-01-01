# Hybrid retrieval verification

Local release candidate running Next.js 16.5.3 with PostgreSQL, pgvector and MinIO. The interactive tests used real Gemini responses and synthetic reference documents. The local embedding model was gemini-embedding-001 with 1,536 dimensions. See [the design](file-retrieval.md).

## Browser acceptance checks

Created an agent through the builder. Attached one page in the draft and another through Knowledge. Uploaded two PDFs and two CSVs. Left Web Search off to isolate saved references. The initial standalone build lacked the PDF worker. With the worker included in the output trace, both failed uploads became ready after clicking Retry.

| Visitor request | Verified response |
| --- | --- |
| UPC and price for [A Light in the Attic](https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html) | a897fe39b1053632 and £51.77 |
| Office3172 archive code from the 6,001-row CSV | AX-03172 |
| Codes from the short and eight-page PDFs | Brookvale BV-7392-W and Fernhill FH-2594-M |
| Westlake code plus [Tipping the Velvet](https://books.toscrape.com/catalogue/tipping-the-velvet_999/index.html) UPC | WX-8124-K and 90fa61229261140a |
| Missingvale code and an unlisted book price | Both unknown |

Removed the short PDF and second page, refreshed the editor, and opened an independent visitor session. Brookvale and the second UPC became unknown. Fernhill stayed available. Restored both sources through the editor. A separate larger test included a 475,050-character CSV with 476 indexed chunks and verified a middle row and the last row.

## Local load test

The final standalone server used an isolated database copy, a single test agent with 213 indexed passages and five rotating questions. The load driver sent independent POST requests to the public chat endpoint. Test-only rate limits were raised on that instance. A local gateway replayed Gemini query vectors and returned a streaming match signal only when the expected code was present in the supplied model context. The object storage endpoint was replaced with a counting endpoint. It received zero requests. The gateway observed no file search tool.

| Concurrent clients | Requests | Expected context | Requests/s | p95 | p99 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 100 | 100 | 33 | 1,122 ms | 1,139 ms |
| 50 | 500 | 500 | 44 | 1,753 ms | 1,863 ms |
| 100 | 1,000 | 1,000 | 62 | 3,089 ms | 3,143 ms |

Two earlier runs added 4,600 successful requests. The final run shared the machine with other tests. No production service received load. These measurements exclude real provider latency, quotas, live website fetching and multi-tenant cache churn. They do not establish production capacity. Before broad rollout, measure those costs on deployment hardware with representative tenant sizes and agreed latency targets.

The complete Vitest run passed 1,824 tests with 11 skipped. The standalone build and TypeScript checks passed. The npm advisory endpoint reported no matches for the installed Next.js, MDX and Next ESLint config versions. This check covers those packages only.
