# Copyright (c) 2026, Dinext and contributors
# For license information, please see license.txt

import hashlib
import re
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile

import click
import frappe

ASSET_PATH = Path("assets/dinext_raven/dist/raven-desk")
CURRENT_BUNDLE = "current"
BUNDLE_NAME = re.compile(r"raven-chat\.bundle\.[0-9a-f]{64}\.js")


def after_app_build(built_apps: list[str]):
	if not {"dinext_raven", "raven"}.intersection(built_apps):
		return

	try:
		result = subprocess.run(
			[
				"node",
				str(Path(__file__).with_name("build_raven_desk.cjs")),
				frappe.get_app_source_path("frappe"),
				frappe.get_app_source_path("raven"),
			],
			check=True,
			capture_output=True,
		)
		bundle = result.stdout
		if not bundle:
			raise ValueError("the Raven Desk build produced an empty bundle")

		filename = f"raven-chat.bundle.{hashlib.sha256(bundle).hexdigest()}.js"
		app_dist = Path(frappe.get_app_path("dinext_raven", "public", "dist", "raven-desk")).resolve()
		served_dist = _asset_directory().resolve()
		# Keep the app's copy available for Bench builds that copy assets instead of linking them.
		for directory in dict.fromkeys((app_dist, served_dist)):
			directory.mkdir(parents=True, exist_ok=True)
			_atomic_write(directory / filename, bundle)
			_atomic_write(directory / CURRENT_BUNDLE, filename.encode("ascii"))
	except (OSError, ValueError, ImportError, subprocess.CalledProcessError) as error:
		detail = (
			error.stderr.decode("utf-8", errors="replace").strip()
			if isinstance(error, subprocess.CalledProcessError)
			else str(error)
		)
		click.secho(f"Raven Desk compatibility bundle was not updated. {detail}", fg="yellow", err=True)


def extend_bootinfo(bootinfo):
	directory = _asset_directory()
	try:
		filename = (directory / CURRENT_BUNDLE).read_text(encoding="ascii").strip()
	except (OSError, UnicodeError):
		return
	if BUNDLE_NAME.fullmatch(filename) and (directory / filename).is_file():
		bootinfo["dinext_raven_desk_bundle"] = f"/{ASSET_PATH.as_posix()}/{filename}"


def _asset_directory() -> Path:
	return Path(frappe.local.sites_path) / ASSET_PATH


def _atomic_write(path: Path, content: bytes):
	handle = NamedTemporaryFile(dir=path.parent, delete=False)
	temporary = Path(handle.name)
	try:
		with handle:
			handle.write(content)
		temporary.chmod(0o644)
		temporary.replace(path)
	finally:
		temporary.unlink(missing_ok=True)
