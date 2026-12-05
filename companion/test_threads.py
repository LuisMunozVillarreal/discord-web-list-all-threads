from email.message import Message
import unittest

import server

G = "/guilds/100"
ACTIVE = G + "/threads/active"
READ = 1024 | 65536


def role(id, bits):
    return dict(id=id, permissions=str(bits))


def member(id, roles=()):
    return dict(user={"id": id}, roles=list(roles))


class ThreadTests(unittest.TestCase):
    def setUp(self):
        self.thread = dict(id="301", name="old but open", guild_id="100", parent_id="201", type=11,
                           thread_metadata=dict(archived=False, locked=False, create_timestamp="2017-01-01T00:00:00Z"))
        self.parent = dict(id="201", name="general", guild_id="100", type=0, permission_overwrites=[])
        self.data = {ACTIVE: {"threads": [self.thread], "members": []}, G + "/channels": [self.parent],
                     G: dict(id="100", owner_id="199", roles=[role("100", READ)]),
                     "/users/@me": dict(id="102", bot=True), G + "/members/101": member("101"),
                     G + "/members/102": member("102")}

    def rows(self):
        return server.list_threads("100", "101", self.data.__getitem__)

    def test_old_active_thread_has_only_four_string_fields(self):
        self.data[ACTIVE]["threads"].append(dict(self.thread, id="302", thread_metadata={"archived": True}))
        self.assertEqual(self.rows(), [dict(id="301", name="old but open", parent_id="201", parent_name="general")])

    def test_parent_permissions_for_each_identity(self):
        for who in ("101", "102"):
            for bit in (1024, 65536):
                with self.subTest(who=who, bit=bit):
                    self.parent['permission_overwrites'] = [dict(id=who, type=1, deny=str(bit), allow="0")]
                    self.assertEqual(self.rows(), [])

    def test_discord_overwrite_order(self):
        guild = self.data[G]
        guild['roles'] += [role("110", 0), role("111", 0)]
        for who in ("101", "102"):
            self.data[G + "/members/" + who]['roles'] = ["110", "111"]
        ow = self.parent['permission_overwrites']
        ow.append(dict(id="100", type=0, allow="0", deny=str(READ)))
        self.assertEqual(self.rows(), [])
        ow += [dict(id="111", type=0, deny="0", allow=str(READ)), dict(id="110", type=0, deny=str(READ), allow="0")]
        self.assertEqual(len(self.rows()), 1)
        ow.append(dict(id="101", type=1, allow="0", deny="1024"))
        self.assertEqual(self.rows(), [])

    def test_missing_or_mismatched_permission_inputs_disclose_nothing(self):
        for obj, key, bad in [(self.data[G], 'id', '999'), (self.data['/users/@me'], 'bot', False),
                              (self.data[G + '/members/101']['user'], 'id', '102'),
                              (self.data[G + '/members/102'], 'roles', ['999']),
                              (self.data[G + '/members/101'], 'pending', True),
                              (self.data[G], 'roles', []), (self.data[G]['roles'][0], 'permissions', '-1'),
                              (self.parent, 'permission_overwrites', None),
                              (self.parent, 'permission_overwrites', [dict(id='101', type=2, deny='1024', allow='0')])]:
            with self.subTest(key=key, bad=bad):
                orig = obj.copy()
                obj[key] = bad
                try:
                    try:
                        rows = self.rows()
                    except (KeyError, ValueError, TypeError):
                        rows = []  # endpoint must redact the whole failure
                    self.assertEqual(rows, [])
                finally:
                    obj.clear()
                    obj.update(orig)

    def test_private_requires_both_positive_memberships_even_for_moderators(self):
        self.thread['type'] = 12
        self.data[G]['roles'][0]['permissions'] = str(8 | (1 << 34))
        for viewer, bot, expected in [(True, True, 1), (False, True, 0), (True, False, 0)]:
            for who, joined in [('101', viewer), ('102', bot)]:
                self.data[f'/channels/301/thread-members/{who}'] = dict(user_id=who if joined else '999', id='301')
            with self.subTest(viewer=viewer, bot=bot):
                self.assertEqual(len(self.rows()), expected)
        self.data['/channels/301/thread-members/102'] = dict(user_id='102', id='999')
        self.assertEqual(self.rows(), [])

    def test_permission_denied_or_not_found_skips_only_unverified_private_thread(self):
        from urllib.error import HTTPError
        self.data[ACTIVE]['threads'].append(dict(self.thread, id='302', type=12))
        for status in (403, 404):
            def get(path):
                if '/thread-members/' in path:
                    raise HTTPError(path, status, 'denied', Message(), None)
                return self.data[path]
            self.assertEqual([r['id'] for r in server.list_threads('100','101',get)], ['301'])

    def test_only_known_threads_and_verified_parents(self):
        for obj, key, bad in [(self.thread, 'type', 99), (self.thread, 'guild_id', '999'),
                              (self.thread, 'id', '3/1'), (self.parent, 'guild_id', '999'),
                              (self.parent, 'type', 4), (self.thread, 'name', None), (self.parent, 'name', 9)]:
            orig = obj[key]
            with self.subTest(key=key, bad=bad):
                obj[key] = bad
                try:
                    try:
                        rows = self.rows()
                    except ValueError:
                        rows = []
                    self.assertEqual(rows, [])
                finally:
                    obj[key] = orig

    def test_contradictory_overwrite_fails_closed(self):
        self.parent['permission_overwrites'] = [dict(id='101', type=1, allow='1024', deny='1024')]
        with self.assertRaises(ValueError):
            self.rows()

    def test_bot_identity_is_not_a_pairable_viewer(self):
        with self.assertRaises(ValueError):
            server.list_threads('100', '102', self.data.__getitem__)
