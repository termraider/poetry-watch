"""Tests for deciding which Apple price to trust. Run with: python -m unittest discover tests"""
import json, os, sys, tempfile, unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts"))
import check  # noqa: E402


class PriceRun(unittest.TestCase):
    """Runs the whole check on one book whose last trusted price was $9.99, with made-up Apple answers."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        os.mkdir(os.path.join(tmp.name, "data"))
        for name, value in (("ROOT", tmp.name), ("DATA", os.path.join(tmp.name, "data"))):
            p = mock.patch.object(check, name, value)
            p.start()
            self.addCleanup(p.stop)
        env = mock.patch.dict(os.environ, {"FORCE": "1"})
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("NTFY_TOPIC", None)
        check.save("books.json", {"1": {"poet": "A", "title": "T", "sheet": "S", "lang": "en", "kind": "poetry"}})
        check.save("prices.json", {"checked": "", "books": {"1": [9.99, 9.99, "2026-01-01"]}})
        check.save("history.json", {"1": [["2026-01-01", 9.99]]})
        check.save("drops.json", {"history": []})

    def run_check(self, answers):
        """answers is a list of (data center, price), given out in turn and repeated."""
        turn = iter(answers * check.MAX_ROUNDS)

        def fake(ids):
            center, price = next(turn)
            return center, {"1": {"trackId": 1, "price": price}}
        with mock.patch.object(check, "lookup_center", fake):
            check.main()
        self.prices = check.load("prices.json")
        self.history = [p for _, p in check.load("history.json")["1"]]
        return check.load("drops.json")["history"][-1]["drops"]

    def test_deal_both_centers_agree_on_is_announced(self):
        self.assertEqual(len(self.run_check([("X", 1.99), ("Y", 1.99)])), 1)
        self.assertEqual(self.prices["books"]["1"][:2], [1.99, 1.99])
        self.assertEqual(self.history, [9.99, 1.99])

    def test_disagreement_shows_higher_price_and_announces_nothing(self):
        for answers in ([("X", 1.99), ("Y", 9.99)], [("Y", 9.99), ("X", 1.99)]):
            self.assertEqual(self.run_check(answers), [])
            self.assertEqual(self.prices["books"]["1"][:2], [9.99, 9.99])
            self.assertEqual(self.prices["unsure"]["1"][:2], [1.99, 9.99])
            self.assertEqual(self.history, [9.99])

    def test_disagreement_clears_when_centers_agree(self):
        self.run_check([("X", 1.99), ("Y", 9.99)])
        self.assertEqual(self.run_check([("X", 1.99)]), [])  # one center alone doesn't settle it
        self.assertIn("1", self.prices["unsure"])
        self.assertEqual(self.run_check([("X", 9.99), ("Y", 9.99)]), [])
        self.assertEqual(self.prices["unsure"], {})
        self.assertEqual(self.history, [9.99])

    def test_deal_from_one_center_waits_for_another_day(self):
        self.assertEqual(self.run_check([("X", 1.99)]), [])
        self.assertEqual(self.prices["books"]["1"][0], 9.99)
        self.prices["waiting"]["1"][1] = "2026-01-01"
        check.save("prices.json", self.prices)
        self.assertEqual(len(self.run_check([("X", 1.99)])), 1)
        self.assertEqual(self.prices["waiting"], {})

    def test_price_rise_from_one_center_is_believed(self):
        self.run_check([("X", 12.99)])
        self.assertEqual(self.prices["books"]["1"][0], 12.99)


class PageInfo(unittest.TestCase):
    def test_quotation_marks_in_publisher(self):
        page = r'{"inLanguage":"en-US","publisher":"The \"Little\" Press &amp; Co.","x":1}'
        with mock.patch.object(check, "get", lambda *a, **k: page):
            self.assertEqual(check.page_info("1"), ("en-US", 'The "Little" Press & Co.'))


if __name__ == "__main__":
    unittest.main()
