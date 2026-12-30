"""Tests of the variables this package names as secrets, where one gateway serves several profiles."""

from __future__ import annotations

import os
import unittest
from unittest import mock

from support import environment
from test_environment import hermes


class PackageSecretsTest(unittest.TestCase):
    def test_a_profile_gets_its_own_tokens_and_none_of_another_profile(self) -> None:
        gateway = {
            "DISCORD_TOOLS_GRANT_KEY": "gateway",
            "DISCORD_TOOLS_TOKEN_DEFAULT": "gateway",
            "DISCORD_TOOLS_TOKEN_WORK": "gateway",
            "DISCORD_TOOLS_READ_ONLY": "true",
        }
        profile = {"DISCORD_TOOLS_TOKEN_WORK": "caller"}
        with mock.patch.dict(os.environ, gateway, clear=True), hermes(profile, several=True):
            self.assertEqual(environment.child_environment(), {**profile, "DISCORD_TOOLS_READ_ONLY": "true"})


if __name__ == "__main__":
    unittest.main()
