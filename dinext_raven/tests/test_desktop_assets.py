# Copyright (c) 2026, Dinext and contributors
# For license information, please see license.txt

import json
import subprocess
from contextlib import redirect_stderr
from importlib import import_module
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import frappe

from dinext_raven import hooks

LEGACY_LOGO = "/assets/raven_cloud/logo.png"
RAVEN_LOGO = "/assets/raven/icons/icon-96x96.png"
BUNDLE_URL_DIR = "/assets/dinext_raven/dist/raven-desk/"


def resolve_hook(test, hook_name):
	hook = getattr(hooks, hook_name, None)
	test.assertIsNotNone(hook)
	module_name, function_name = hook.rsplit(".", 1)
	return getattr(import_module(module_name), function_name)


def set_test_locals(test, **values):
	missing = object()
	previous = {name: getattr(frappe.local, name, missing) for name in values}

	def restore():
		for name, value in previous.items():
			if value is missing:
				delattr(frappe.local, name)
			else:
				setattr(frappe.local, name, value)

	test.addCleanup(restore)
	for name, value in values.items():
		setattr(frappe.local, name, value)


class TestAppsLauncher(TestCase):
	def setUp(self):
		self.tile = {"name": "raven_cloud", "route": "/dashboard", "logo": LEGACY_LOGO}
		self.request = SimpleNamespace(path="/apps")
		self.db = SimpleNamespace(get_single_value=lambda doctype, field: self.use_website_favicon)
		self.use_website_favicon = False
		self.favicon = None
		set_test_locals(self, request=self.request, db=self.db)

	def update_context(self, apps):
		hook = resolve_hook(self, "update_website_context")
		context = {"apps": apps}
		with patch("frappe.get_website_settings", lambda field: self.favicon):
			context.update(hook(context) or {})
		return context["apps"]

	def test_legacy_logo_uses_raven_png_if_site_favicon_is_disabled(self):
		self.favicon = "/files/custom.png"
		self.assertEqual(self.update_context([self.tile])[0]["logo"], RAVEN_LOGO)

	def test_legacy_logo_uses_configured_website_favicon(self):
		self.use_website_favicon = True
		self.favicon = "/files/custom.png"
		self.assertEqual(self.update_context([self.tile])[0]["logo"], "/files/custom.png")

	def test_missing_website_favicon_uses_raven_png(self):
		self.use_website_favicon = True
		self.assertEqual(self.update_context([self.tile])[0]["logo"], RAVEN_LOGO)

	def test_only_legacy_raven_cloud_tile_receives_new_logo(self):
		raven_tile = {"name": "raven", "logo": LEGACY_LOGO}
		result = self.update_context([raven_tile, self.tile])
		self.assertEqual(result, [raven_tile, {**self.tile, "logo": RAVEN_LOGO}])
		self.assertEqual(raven_tile["logo"], LEGACY_LOGO)
		self.assertEqual(result[1]["route"], "/dashboard")

	def test_no_raven_cloud_tile_is_added(self):
		other_tile = {"name": "raven", "logo": LEGACY_LOGO}
		self.assertEqual(self.update_context([other_tile]), [other_tile])
		self.assertEqual(self.update_context([]), [])

	def test_custom_raven_cloud_tile_logo_is_preserved(self):
		tile = {**self.tile, "logo": "/files/cloud.png"}
		self.assertEqual(self.update_context([tile]), [tile])

	def test_same_tile_outside_the_launcher_is_preserved(self):
		self.request.path = "/another-page"
		self.assertEqual(self.update_context([self.tile])[0]["logo"], LEGACY_LOGO)


class TestRavenDeskBundle(TestCase):
	def setUp(self):
		scratch = TemporaryDirectory()
		self.addCleanup(scratch.cleanup)
		self.root = Path(scratch.name)
		self.raven_repo = self.root / "raven"
		self.overlay_public = self.root / "overlay" / "public"
		self.assets = self.root / "sites" / "assets"
		set_test_locals(self, sites_path=str(self.assets.parent))

		raven_chat = self.raven_repo / "raven" / "public" / "js" / "raven_chat"
		self.renderer = raven_chat / "components/layout/Chat/MessageRenderer/renderers/TiptapRenderer.jsx"
		self.renderer.parent.mkdir(parents=True)
		(raven_chat / "raven_chat.bundle.jsx").write_text(
			'import extensions from "./components/layout/Chat/MessageRenderer/renderers/TiptapRenderer.jsx";\n'
			"console.log(JSON.stringify(extensions));",
			encoding="utf-8",
		)
		for package, name in (
			("starter-kit", "starterKit"),
			("extension-link", "link"),
			("extension-underline", "underline"),
		):
			dep = self.raven_repo / "node_modules" / "@tiptap" / package
			dep.mkdir(parents=True)
			(dep / "index.js").write_text(
				f'export default {{name: "{name}", configure: options => ({{name: "{name}", options}})}};',
				encoding="utf-8",
			)

		frappe_app = frappe.get_app_path("frappe")

		def app_path(app, *parts):
			app_root = {
				"raven": self.raven_repo / "raven",
				"frappe": Path(frappe_app),
				"dinext_raven": self.overlay_public.parent,
			}[app]
			return str(app_root.joinpath(*parts))

		app_paths = patch.object(frappe, "get_app_path", app_path)
		app_paths.start()
		self.addCleanup(app_paths.stop)

	def write_renderer(self, options):
		self.renderer.write_text(
			"import StarterKit from '@tiptap/starter-kit';\n"
			"import Link from '@tiptap/extension-link';\n"
			"import Underline from '@tiptap/extension-underline';\n"
			f"export default [StarterKit.configure({{{options}}}), "
			"Underline, Link.configure({ HTMLAttributes: {class: 'break-all'} })];\n",
			encoding="utf-8",
		)

	def build(self, *apps):
		resolve_hook(self, "after_app_build")(list(apps))

	def bundle_url(self):
		boot = {}
		resolve_hook(self, "extend_bootinfo")(bootinfo=boot)
		return boot.get("dinext_raven_desk_bundle")

	def test_bundle_disables_only_the_duplicate_starter_kit_marks(self):
		self.write_renderer("bold: true")
		source = self.renderer.read_bytes()
		self.build("raven")
		url = self.bundle_url()
		self.assertRegex(url, rf"^{BUNDLE_URL_DIR}raven-chat\.bundle\.[0-9a-f]{{64}}\.js$")
		output = self.assets.parent / url.lstrip("/")
		extensions = json.loads(subprocess.check_output(["node", str(output)], text=True))
		self.assertEqual(extensions[0]["options"], {"bold": True, "link": False, "underline": False})
		self.assertEqual(extensions[1]["name"], "underline")
		self.assertEqual(
			extensions[2],
			{"name": "link", "options": {"HTMLAttributes": {"class": "break-all"}}},
		)
		self.assertEqual(self.renderer.read_bytes(), source)

	def test_rebuild_of_compatible_input_reuses_the_existing_url(self):
		self.write_renderer("link: false, underline: false")
		self.build("dinext_raven")
		first = self.bundle_url()
		self.assertIsNotNone(first)
		self.build("raven")
		self.assertEqual(self.bundle_url(), first)

	def test_unsupported_renderer_keeps_the_last_successful_bundle(self):
		self.write_renderer("bold: true")
		self.build("dinext_raven")
		previous = self.bundle_url()
		self.assertIsNotNone(previous)
		previous_file = self.assets.parent / previous.lstrip("/")
		payload = previous_file.read_bytes()
		self.write_renderer("...options")
		with redirect_stderr(StringIO()) as stderr:
			self.build("raven")
		self.assertIn("Unsupported Tiptap extensions", stderr.getvalue())
		self.assertEqual(self.bundle_url(), previous)
		self.assertEqual(previous_file.read_bytes(), payload)

	def test_unrelated_app_build_does_not_publish_a_desk_bundle(self):
		self.write_renderer("bold: true")
		self.build("another_app")
		self.assertIsNone(self.bundle_url())

	def test_boot_bundle_is_absent_before_the_first_successful_build(self):
		self.assertIsNone(self.bundle_url())
