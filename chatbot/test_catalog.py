"""Offline startup and chat tests with real FAISS and deterministic embeddings."""

import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import faiss
from fastapi import HTTPException


class Encoder:
    def __init__(self, name):
        self.name = name

    def get_sentence_embedding_dimension(self):
        return 2

    def encode(self, texts):
        return [[1, 0] if "Táo" in text else [0, 1] for text in texts]


with patch.dict(sys.modules, sentence_transformers=SimpleNamespace(SentenceTransformer=Encoder)):
    import gemini


class CatalogTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(directory.name)
        Path("data").mkdir()
        self.catalog = Path("data/database.products.json")
        self.products = [{"name": "Táo", "price": 15000}, {"name": "Cam", "price": 30000}]
        self.save()
        self.enterContext(patch.object(gemini, "rag_db", {}))

    def save(self):
        self.catalog.write_text(json.dumps(self.products), encoding="utf-8")

    def test_unchanged_catalog_reuses_index(self):
        gemini.load_and_index_data()
        with patch.object(Encoder, "encode", side_effect=AssertionError("unexpected rebuild")):
            gemini.rag_db.clear()
            gemini.load_and_index_data()
        self.assertIn("Táo", gemini.retrieve_context("Táo", 1))

    def test_price_change_and_deletion(self):
        gemini.load_and_index_data()
        self.products[0]["price"] = 27000
        self.save()
        gemini.load_and_index_data()
        self.assertIn(gemini.format_price(27000), gemini.retrieve_context("Táo", 1))
        self.products[0]["isDeleted"] = True
        self.save()
        gemini.load_and_index_data()
        self.assertNotIn("Táo", gemini.retrieve_context("Táo"))

    def test_model_change_rebuilds_even_with_same_dimension(self):
        gemini.load_and_index_data()
        with patch.object(gemini, "EMBEDDING_MODEL_NAME", "other"), patch.object(
            faiss, "IndexFlatL2", wraps=faiss.IndexFlatL2
        ) as build:
            gemini.load_and_index_data()
            build.assert_called_once_with(2)

    def test_mismatched_index_is_rebuilt(self):
        gemini.load_and_index_data()
        faiss.write_index(faiss.IndexFlatL2(3), gemini.INDEX_FILE)
        gemini.load_and_index_data()
        self.assertIn("Cam", gemini.retrieve_context("Cam", 1))

    def test_empty_catalog_never_calls_provider(self):
        self.catalog.unlink()
        with patch.object(gemini, "_get_gemini_client") as provider:
            gemini.load_and_index_data()
            with self.assertRaises(HTTPException) as error:
                gemini.chat(gemini.ChatRequest(question="Táo"))
            provider.assert_not_called()
            self.assertEqual(error.exception.status_code, 503)

    def test_read_only_cache_still_serves_current_prices(self):
        with patch.object(gemini, "_save_index", side_effect=PermissionError):
            gemini.load_and_index_data()
        self.assertIn(gemini.format_price(15000), gemini.retrieve_context("Táo", 1))

    def test_invalid_manifest_and_force_refresh(self):
        gemini.load_and_index_data()
        Path(gemini.DOCS_FILE).write_text("{", encoding="utf-8")
        gemini.load_and_index_data()
        manifest = json.loads(Path(gemini.DOCS_FILE).read_text(encoding="utf-8"))
        self.assertEqual(manifest["documents"], gemini.rag_db["documents"])
        with patch.object(gemini, "_restore_index") as restore:
            gemini.load_and_index_data(force_refresh=True)
            restore.assert_not_called()
