# Copyright (c) 2026, Dinext and contributors
# For license information, please see license.txt

import frappe


def update_apps_context(context):
	request = getattr(frappe.local, "request", None)
	if not request or request.path.rstrip("/") != "/apps":
		return

	apps = context.get("apps") or []
	for index, tile in enumerate(apps):
		if tile.get("name") == "raven_cloud" and tile.get("logo") == "/assets/raven_cloud/logo.png":
			from raven.www.raven import get_favicon

			apps = list(apps)
			apps[index] = {**tile, "logo": get_favicon() or "/assets/raven/icons/icon-96x96.png"}
			return {"apps": apps}
