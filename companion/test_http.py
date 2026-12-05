import json
import secrets
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import ANY, Mock

import server


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.cfg = server.Config("100", "101", "fake.bot", secrets.token_hex(32))
        self.path = "/v1/guilds/100/threads"
        self.rows = [dict(id="301", name="old", parent_id="201", parent_name="general")]
        self.reader = Mock(return_value=self.rows)
        self.httpd = server.make_server(self.cfg, self.reader, port=0)
        self.assertEqual(self.httpd.server_address[0], "127.0.0.1")
        self.worker = threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.01})
        self.worker.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.httpd.shutdown()
        self.worker.join()
        self.httpd.server_close()

    def request(self, method='GET', path=None, headers=None):
        conn = HTTPConnection(*self.httpd.server_address, timeout=3)
        try:
            conn.request(method, path or self.path, headers=self.auth if headers is None else headers)
            response = conn.getresponse()
            return response.status, response.read(), response.headers
        finally:
            conn.close()

    @property
    def auth(self):
        return {"Authorization": "Bearer " + self.cfg.pairing}

    def test_read_fixed_identity(self):
        status, body, headers = self.request(headers=dict(self.auth, **{'X-Viewer-Id': '199'}))
        self.assertEqual((status, json.loads(body)), (200, {'threads': self.rows}))
        self.reader.assert_called_once_with('100', '101', ANY)
        self.assertEqual(headers.get('Cache-Control'), 'no-store')

    def test_auth_before_lookup(self):
        for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": "Bot fake.bot"},
                        {"Authorization": "Bearer café"}):
            self.assertEqual(self.request(headers=headers)[0], 401)
        for path in ('/v1/guilds/200/threads', '/v1/guilds/invalid/threads', self.path+'?viewer=199'):
            self.assertEqual(self.request(path=path)[0], 404)
        self.assertNotEqual(self.request('POST')[0], 200)
        self.reader.assert_not_called()

    def test_upstream_failure_never_returns_data_or_secrets(self):
        self.reader.side_effect = ValueError(self.cfg.bot_token)
        status, body, _ = self.request()
        self.assertEqual(status, 502)
        self.assertNotIn(self.cfg.bot_token.encode(), body)
        self.assertNotIn(b'threads', body)
