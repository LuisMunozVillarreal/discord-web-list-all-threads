import secrets
import unittest


class ConfigTests(unittest.TestCase):
    def test_fixed_pair_requires_two_ids_and_distinct_secrets(self):
        from server import Config
        env = dict(DISCORD_GUILD_ID="100", DISCORD_VIEWER_ID="101",
                   DISCORD_BOT_TOKEN="test.bot.credential", THREADS_PAIRING_TOKEN=secrets.token_hex(32))
        cfg = Config.from_env(env)
        self.assertEqual((cfg.guild, cfg.viewer), ("100", "101"))
        for key in env:
            with self.subTest(missing=key), self.assertRaises(ValueError):
                Config.from_env({k: v for k, v in env.items() if k != key})
        for k, v in [("THREADS_PAIRING_TOKEN", "short"), ("DISCORD_VIEWER_ID", "me"),
                     ("DISCORD_GUILD_ID", "001"), ("DISCORD_BOT_TOKEN", env["THREADS_PAIRING_TOKEN"])]:
            with self.subTest(key=k), self.assertRaises(ValueError):
                Config.from_env(dict(env, **{k: v}))
        self.assertNotIn(env["DISCORD_BOT_TOKEN"], repr(cfg))
        self.assertNotIn(env["THREADS_PAIRING_TOKEN"], repr(cfg))
