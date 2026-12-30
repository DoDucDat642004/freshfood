import unittest

from benchmark_retrieval import cases, metrics, plain


class RetrievalMetricsTests(unittest.TestCase):
    def test_rank_boundaries(self):
        scores = metrics(list(range(10)), [4, 9])
        self.assertEqual(scores["hit@4"], 0)
        self.assertEqual(scores["recall@5"], 0.5)
        self.assertEqual(scores["mrr@10"], 0.2)
        self.assertAlmostEqual(metrics([0, 1], [0, 1])["ndcg@10"], 1)
        self.assertFalse(any(metrics([1, 2], [3]).values()))

    def test_same_name_different_prices(self):
        products = [{"name": "Đậu", "price": price} for price in (10000, 20000, 10000)]
        expected = {tag: ids for tag, _, ids in cases(products)}
        self.assertEqual(expected["name"], [0, 1, 2])
        self.assertEqual(expected["budget"], [0, 2])
        self.assertEqual(plain("Đậu"), "dau")
