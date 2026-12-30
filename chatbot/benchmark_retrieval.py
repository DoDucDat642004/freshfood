"""Measure Vietnamese catalog retrieval without calling the generation API."""

import argparse
import hashlib
import json
import os
import unicodedata
from collections import defaultdict
from math import log2
from pathlib import Path
from statistics import mean
from time import perf_counter

import faiss
import numpy as np


def plain(text):
    return "".join(
        c
        for c in unicodedata.normalize("NFD", text.lower().replace("đ", "d"))
        if not unicodedata.combining(c)
    )


def cases(products):
    """Use every matching row as a positive, including distinct SKUs with the same name."""
    groups = defaultdict(list)
    for i, product in enumerate(products):
        groups[product["name"]].append(i)
    names = sorted(groups, key=lambda n: hashlib.sha256(n.encode()).digest())
    for name in names[:30]:
        ids = groups[name]
        yield "name", f"Cửa hàng có {name} không?", ids
        yield "unaccented", f"tim giup toi {plain(name)}", ids
        words = name.split()
        pos = max(range(len(words)), key=lambda j: len(words[j]))
        words[pos] = words[pos][:-1]
        yield "typo", "Giá " + " ".join(words) + " bao nhiêu?", ids
    for name in [
        n for n in names if len({products[i]["price"] for i in groups[n]}) > 1
    ][:30]:
        limit = min(products[i]["price"] for i in groups[name])
        yield (
            "budget",
            f"Tìm {name} giá tối đa {limit:,} đồng",
            [i for i in groups[name] if products[i]["price"] <= limit],
        )


def metrics(found, expected):
    hits = [i for i, doc in enumerate(found[:10]) if doc in expected]
    ideal = sum(1 / log2(i + 2) for i in range(min(10, len(expected))))
    return {
        "recall@5": sum(i < 5 for i in hits) / len(expected),
        "hit@4": float(any(i < 4 for i in hits)),
        "mrr@10": 1 / (hits[0] + 1) if hits else 0,
        "ndcg@10": sum(1 / log2(i + 2) for i in hits) / ideal,
    }


def summarize(rows):
    return {
        "queries": len(rows),
        **{k: round(mean(r["scores"][k] for r in rows), 4) for k in rows[0]["scores"]},
        "p95_ms": round(float(np.percentile([r["ms"] for r in rows], 95)), 2),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    output = parser.parse_args().output.resolve()
    os.chdir(Path(__file__).resolve().parent)
    import gemini
    import torch

    torch.set_num_threads(1)
    faiss.omp_set_num_threads(1)
    products = [
        p
        for p in gemini._load_json_records(gemini.DATA_FILES["products"], "products")
        if not p.get("isDeleted")
    ]
    docs = gemini._collect_all_documents()
    if not products or docs[: len(products)] != gemini._format_product_docs(products):
        raise ValueError("Product rows must align with the first indexed documents")
    model = gemini.SentenceTransformer(gemini.EMBEDDING_MODEL_NAME, device="cpu")
    vectors = np.asarray(
        model.encode(docs, batch_size=8, show_progress_bar=False), dtype="float32"
    )
    index = faiss.IndexFlatL2(vectors.shape[1])
    index.add(vectors)
    queries = list(cases(products))
    for idx, doc in enumerate(docs):
        if doc.startswith("[DANH MỤC] "):
            name = doc.splitlines()[0].removeprefix("[DANH MỤC] ")
            queries.append(("category", f"Cho tôi xem danh mục {name}", [idx]))
    rows = []
    for tag, query, expected in queries:
        start = perf_counter()
        vector = np.asarray(
            model.encode([query], show_progress_bar=False), dtype="float32"
        )
        found = index.search(vector, 10)[1][0].tolist()
        ms = (perf_counter() - start) * 1000
        rows.append(
            {
                "group": tag,
                "query": query,
                "expected": expected,
                "found": found,
                "ms": ms,
                "scores": metrics(found, expected),
            }
        )
    groups = sorted({r["group"] for r in rows})
    summary = {tag: summarize([r for r in rows if r["group"] == tag]) for tag in groups}
    summary["overall"] = summarize(rows)
    result = {
        "model": gemini.EMBEDDING_MODEL_NAME,
        "documents": len(docs),
        "corpus_sha256": hashlib.sha256(json.dumps(docs).encode()).hexdigest(),
        "summary": summary,
        "cases": rows,
    }
    output.write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(summary))


if __name__ == "__main__":
    main()
