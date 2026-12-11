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
			logo = "/assets/raven/icons/icon-96x96.png"
			if frappe.db.get_single_value("Raven Settings", "use_website_favicon"):
				logo = frappe.get_website_settings("favicon") or logo

			apps = list(apps)
			apps[index] = {**tile, "logo": logo}
			return {"apps": apps}
