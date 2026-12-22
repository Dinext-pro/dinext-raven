# Copyright (c) 2026, Dinext and contributors
# For license information, please see license.txt

from __future__ import annotations

import json
from urllib.parse import quote

import frappe
from frappe import _

from dinext_raven.document_channels.service import (
	TRANSLATION_CONTEXT,
	create_linked_channel,
	document_channel_workspace_options,
	get_assignees,
	get_linked_channels,
	get_share_users,
	get_synced_channel,
	is_denied_doctype,
	resolve_document_channel_workspace,
	user_has_document_relationship,
)
from dinext_raven.setup.workspace import CHAT_WORKSPACE


def _parse_list(value) -> list[str]:
	if not value:
		return []
	if isinstance(value, str):
		stripped = value.strip()
		if stripped.startswith("["):
			value = json.loads(stripped)
		else:
			value = [part.strip() for part in stripped.split(",") if part.strip()]
	if not isinstance(value, list):
		return []
	return [str(item) for item in value if item]


def _can_open_channel(channel_name: str) -> bool:
	"""Raven read policy, including Administrator (no Desk bypass)."""
	if not channel_name or not frappe.db.exists("Raven Channel", channel_name):
		return False
	from raven.permissions import channel_has_permission

	channel = frappe.get_cached_doc("Raven Channel", channel_name)
	return bool(channel_has_permission(channel, user=frappe.session.user, ptype="read"))


def _assert_can_discuss(doctype: str, name: str) -> None:
	if is_denied_doctype(doctype):
		frappe.throw(_("This document type cannot have a Raven channel", context=TRANSLATION_CONTEXT))
	if not name or frappe.db.exists(doctype, name) is None:
		frappe.throw(_("Document not found", context=TRANSLATION_CONTEXT))
	if "Raven User" not in frappe.get_roles() and frappe.session.user != "Administrator":
		frappe.throw(_("You need the Raven User role to discuss this document", context=TRANSLATION_CONTEXT))
	if not frappe.has_permission(doctype, "read", doc=name):
		frappe.throw(_("Not permitted", context=TRANSLATION_CONTEXT))


@frappe.whitelist()
def get_accessible_project_channel(project: str) -> dict | None:
	"""Return the synced Project channel when the caller can read it."""
	if not project or not frappe.db.exists("DocType", "Project"):
		return None
	if not frappe.db.exists("Project", project):
		return None
	if "Raven User" not in frappe.get_roles() and frappe.session.user != "Administrator":
		return None
	if not frappe.has_permission("Project", "read", doc=project):
		return None
	channel_name = get_synced_channel("Project", project)
	if not channel_name:
		return None
	values = frappe.db.get_value(
		"Raven Channel",
		channel_name,
		["name", "channel_name", "workspace", "is_archived"],
		as_dict=True,
	)
	if not values or values.is_archived:
		return None
	if not frappe.has_permission("Raven Channel", "read", doc=channel_name):
		return None
	if not frappe.db.exists(
		"Raven Channel Member",
		{"channel_id": values.name, "user_id": frappe.session.user},
	):
		return None
	return {
		"name": values.name,
		"channel_name": values.channel_name,
		"workspace": values.workspace,
	}


def _channel_route(workspace: str, channel: str) -> str:
	return f"/raven/{quote(workspace, safe='')}/{quote(channel, safe='')}"


@frappe.whitelist()
def get_document_channels(doctype: str, name: str) -> list[dict]:
	_assert_can_discuss(doctype, name)
	visible = []
	for channel in get_linked_channels(doctype, name):
		if channel.is_archived:
			continue
		if not _can_open_channel(channel.name):
			continue
		channel["route"] = _channel_route(channel.workspace or CHAT_WORKSPACE, channel.name)
		visible.append(channel)
	return visible


@frappe.whitelist()
def get_document_recipients(doctype: str, name: str) -> list[dict]:
	"""Resolve each channel by ID, using Raven's current-user channel and user directories."""
	from raven.api.raven_channel import get_all_channels

	_assert_can_discuss(doctype, name)
	directory = get_all_channels(hide_archived=True)
	recipients = [
		{"name": row["name"], "label": row["channel_name"], "kind": "Channel", "context": row["workspace"]}
		for row in directory["channels"]
	]
	if directory["dm_channels"]:
		# Use the installed directory handler, including site-specific agent visibility.
		method = frappe.override_whitelisted_method("raven.api.raven_users.get_list")
		profiles = {p["name"]: p for p in frappe.get_attr(method)() if p["enabled"]}
		for channel in directory["dm_channels"]:
			profile = profiles.get(channel["peer_user_id"])
			if profile:
				recipients.append({
					"name": channel["name"],
					"label": profile["full_name"] or profile["name"],
					"kind": profile["type"],
					"context": profile["name"],
				})
	return recipients


@frappe.whitelist()
def get_invite_candidates(doctype: str, name: str) -> list[dict]:
	_assert_can_discuss(doctype, name)
	users = set(get_assignees(doctype, name)) | set(get_share_users(doctype, name))
	for user in frappe.get_all("User", filters={"enabled": 1, "user_type": "System User"}, pluck="name"):
		if user in {"Guest", "Administrator"}:
			continue
		if user_has_document_relationship(doctype, name, user):
			users.add(user)
	rows = []
	for user in sorted(users):
		full_name = frappe.db.get_value("User", user, "full_name") or user
		rows.append({"name": user, "full_name": full_name})
	return rows


@frappe.whitelist()
def get_document_channel_workspaces(doctype: str, name: str) -> dict:
	_assert_can_discuss(doctype, name)
	return document_channel_workspace_options(frappe.session.user)


@frappe.whitelist(methods=["POST"])
def create_document_channel(
	doctype: str,
	name: str,
	channel_name: str | None = None,
	channel_type: str = "Private",
	invitees=None,
	workspace: str | None = None,
) -> dict:
	_assert_can_discuss(doctype, name)
	workspace = resolve_document_channel_workspace(workspace)
	invite_list = _parse_list(invitees)
	members = get_assignees(doctype, name) + get_share_users(doctype, name) + [frappe.session.user]
	channel = create_linked_channel(
		doctype,
		name,
		channel_name=channel_name,
		channel_type=channel_type or "Private",
		is_synced=0,
		members=members,
		invitees=invite_list,
		workspace=workspace,
	)
	values = frappe.db.get_value(
		"Raven Channel",
		channel,
		["channel_name", "workspace"],
		as_dict=True,
	)
	workspace = (values and values.workspace) or workspace
	return {
		"name": channel,
		"channel_name": values.channel_name if values else channel,
		"workspace": workspace,
		"route": _channel_route(workspace, channel),
	}
