"""Visible Raven destinations for sharing a document from Desk."""

import unittest
from unittest.mock import patch

from dinext_raven.document_channels import api


class TestDocumentRecipients(unittest.TestCase):
	def test_denied_document_is_checked_before_raven_directories(self):
		with (
			patch.object(api, "_assert_can_discuss", side_effect=PermissionError),
			patch("raven.api.raven_channel.get_all_channels") as channels,
		):
			with self.assertRaises(PermissionError):
				api.get_document_recipients("Task", "example")
			channels.assert_not_called()

	def test_chat_ids_and_current_directory_omit_revoked_or_disabled_bots(self):
		directory = {
			"channels": [{"name": "channel-id", "channel_name": "Alex", "workspace": "team"}],
			"dm_channels": [
				{"name": "dm-one", "peer_user_id": "bot-id"},
				{"name": "dm-two", "peer_user_id": "alex@example.test"},
				{"name": "disabled", "peer_user_id": "disabled-bot"},
				{"name": "revoked", "peer_user_id": "invisible-bot"},
			],
		}
		profiles = [
			{"name": "alex@example.test", "full_name": "Alex", "type": "User", "enabled": 1},
			{"name": "bot-id", "full_name": "Alex", "type": "Bot", "enabled": 1},
			{"name": "disabled-bot", "full_name": "Old", "type": "Bot", "enabled": 0},
		]
		with (
			patch.object(api, "_assert_can_discuss") as guard,
			patch("raven.api.raven_channel.get_all_channels", return_value=directory) as channels,
			patch.object(api.frappe, "override_whitelisted_method", return_value="site.directory") as override,
			patch.object(api.frappe, "get_attr", return_value=lambda: profiles) as method,
		):
			recipients = api.get_document_recipients("Task", "example")
		guard.assert_called_once_with("Task", "example")
		channels.assert_called_once_with(hide_archived=True)
		override.assert_called_once_with("raven.api.raven_users.get_list")
		method.assert_called_once_with("site.directory")
		self.assertEqual(
			[(row["name"], row["kind"], row["label"]) for row in recipients],
			[("channel-id", "Channel", "Alex"), ("dm-one", "Bot", "Alex"), ("dm-two", "User", "Alex")],
		)
