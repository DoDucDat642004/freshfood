"""Security and cache regression tests for FreshFood chatbot/gemini.py."""

import ast
from pathlib import Path
import unittest


def test_chatbot_avoids_pickle_and_wildcard_default_cors() -> None:
    source_path = Path(__file__).resolve().parent / "gemini.py"
    source = source_path.read_text(encoding="utf-8")
    tree = ast.parse(source)

    imported_modules = {
        alias.name
        for node in ast.walk(tree)
        if isinstance(node, ast.Import)
        for alias in node.names
    } | {
        node.module
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom) and node.module
    }

    assert "pickle" not in imported_modules
    assert "documents.json" in source
    cache_dir = source_path.parent / "cache"
    assert list(cache_dir.glob("*.pkl")) == []
    assert 'os.getenv("CORS_ALLOW_ORIGINS", "*")' not in source


class ChatbotSecurityTests(unittest.TestCase):
    def test_security_and_json_cache_contract(self) -> None:
        test_chatbot_avoids_pickle_and_wildcard_default_cors()


if __name__ == "__main__":
    unittest.main()
