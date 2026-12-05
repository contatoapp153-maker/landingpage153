"""Prevent stale local servers from sharing a listening port on Windows."""
import unittest
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

from server import LocalHTTPServer


class LocalServerTests(unittest.TestCase):
    def test_second_listener_is_rejected(self):
        with LocalHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler) as first:
            with self.assertRaises(OSError):
                with LocalHTTPServer(first.server_address, SimpleHTTPRequestHandler):
                    pass

    def test_legacy_listener_is_rejected(self):
        with ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler) as first:
            with self.assertRaises(OSError):
                with LocalHTTPServer(first.server_address, SimpleHTTPRequestHandler):
                    pass


if __name__ == '__main__':
    unittest.main()
