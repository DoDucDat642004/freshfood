# FreshFood shopping assistant

Start Docker from this directory with `GEMINI_API_KEY` set in your shell.

```bash
docker build -t chatbot-freshfood .
docker run --rm -p 127.0.0.1:8000:8000 -e GEMINI_API_KEY chatbot-freshfood
```

Open http://localhost:8000/. The first startup downloads the multilingual embedding model.

## Catalog updates

The assistant reads four JSON exports from `data/` for products, categories, blogs and coupons. It has no live MongoDB connection. Rebuild the image and restart after changing the exports. When running directly from Python, restart the service after replacing the files.

On startup, reuse requires the same ordered documents and model name, a matching index checksum, vector count and dimension. An empty catalog or unavailable retrieval returns HTTP 503 before Gemini is called. A read-only cache still allows in-memory retrieval.

## Offline regression tests

Run `python -m unittest discover -s chatbot -v` from the repository root after installing dependencies. Tests exercise FAISS with a deterministic encoder. They check cache behavior and price updates without measuring model relevance or calling Gemini.

## Vietnamese retrieval benchmark

From the repository root, install the full chatbot requirements in Python 3.11, then run

```bash
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 TOKENIZERS_PARALLELISM=false python chatbot/benchmark_retrieval.py --output /tmp/freshfood-retrieval.json
```

The first run downloads the multilingual encoder. No Gemini key is needed. FAISS searches the full document set. Hit@4 measures whether the chat context includes a relevant document. Recall@5 counts the fraction of relevant rows recovered per query. The timer includes single-query encoding and search on a warm CPU, excluding startup and generation.

The current fixture produces 128 synthetic questions from product names, unaccented text, typos, price limits and categories. Exact-name matches count across duplicate SKUs. Budget cases only accept matching rows at or below the stated limit. Category queries target the category document. The report includes zero-based document IDs, a corpus digest and per-query ranks. These cases are a diagnostic baseline. Validate against independently annotated customer questions before drawing conclusions about live performance.
