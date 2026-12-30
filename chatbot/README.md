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
