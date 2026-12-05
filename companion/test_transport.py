import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import server


class TransportTests(unittest.TestCase):
    def test_fixed_discord_https_get_and_no_redirect(self):
        with patch('server.HTTPSConnection') as https:
            conn = https.return_value
            response = conn.getresponse.return_value
            response.read.return_value = b'{"id":"100"}'
            response.status = 200
            self.assertEqual(server.discord_get('test.bot', '/users/@me'), {"id":"100"})
            https.assert_called_once_with('discord.com', timeout=10)
            args, kwargs = conn.request.call_args
            self.assertEqual(args, ('GET', '/api/v10/users/@me'))
            self.assertEqual(kwargs['headers']['Authorization'], 'Bot test.bot')
            for code in (301, 401, 429, 500):
                response.status = code
                conn.request.reset_mock()
                with self.assertRaises(HTTPError):
                    server.discord_get('test.bot', '/users/@me')
                self.assertEqual(conn.request.call_count, 1)
            self.assertEqual(conn.close.call_count, 5)
