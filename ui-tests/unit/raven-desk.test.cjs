"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

function loadDesk() {
	const scope = {
		dinext_raven: {},
		frappe: { provide() {}, utils: { escape_html: (s) => String(s).replaceAll("<", "&lt;").replaceAll(">", "&gt;") } },
		__: (s, args) => args ? s.replace(/\{(\d+)\}/g, (_, key) => args[key]) : s,
		document: { documentElement: { clientWidth: 345 } }, window: { innerWidth: 360 },
		$: () => ({ on() {} }),
	};
	for (const file of ["dinext_raven_discuss.js", "dinext_raven_widget.js"]) {
		const source = path.join(__dirname, "../../dinext_raven/public/js", file);
		vm.runInNewContext(fs.readFileSync(source, "utf8"), scope);
	}
	return scope.dinext_raven;
}
test("a bot, a colleague and a channel sharing a name remain distinct by ID", () => {
	const ui = loadDesk();
	const rows = [
		{name: "dm_bot", label: "Alex", kind: "Bot", context: "bot-id"},
		{name: "dm_person", label: "Alex", kind: "User", context: "alex@example.test"},
		{name: "channel_id", label: "Alex", kind: "Channel", context: "QA"},
	];
	const opts = ui.recipient_options(rows);
	assert.deepEqual(Array.from(opts, (o) => o.value), rows.map((r) => r.name));
	assert.equal(new Set(opts.map((o) => o.label)).size, 3);
	assert.ok(opts[0].label.includes("Bot"));
	assert.ok(opts[2].description.includes("QA"));
});
test("duplicate employee display names use peer identity and unsafe text is escaped", () => {
	const opts = loadDesk().recipient_options([
		{name:"a",label:"<Alex>",kind:"User",context:"alex1@example.test"},
		{name:"b",label:"<Alex>",kind:"User",context:"alex2@example.test"},
	]);
	assert.notEqual(opts[0].label, opts[1].label);
	assert.ok(opts[0].label.includes("alex1@example.test"));
	assert.ok(!opts[0].label.includes("<Alex>"));
});
test("recipient labels stay unique when an ID suffix matches an existing label", () => {
	const rows = [
		{ name: "channel_1", label: "team", kind: "Channel", context: "North · Employee" },
		{ name: "channel_2", label: "team", kind: "Channel", context: "North · Employee · dm7abc" },
		{ name: "dm7abc", label: "team · Channel · North", kind: "User", context: "Alex" },
	];
	const options = loadDesk().recipient_options(rows);
	assert.deepEqual(Array.from(options, ({ value }) => value), rows.map(({ name }) => name));
	assert.equal(new Set(options.map(({ label }) => label)).size, rows.length);
});

test("the draggable widget clamps its right edge to the layout viewport including its scrollbar", () => {
	const ui = loadDesk();
	assert.equal(ui.widget_max_left({getBoundingClientRect:()=>({width:320})}), 25);
});
test("channel help describes the native visibility of each channel type", () => {
	const ui=loadDesk();
	const descriptions=["Private","Public","Open"].map(type => ui.channel_visibility_help(type));
	assert.equal(new Set(descriptions).size,3);
	assert.ok(descriptions.every(Boolean));
});

test("the widget does not click a channel when the label matches several rows", async () => {
	const ui = loadDesk();
	let clicks = 0;
	const row = () => ({
		querySelector: () => ({ textContent: "discussion" }),
		click: () => { clicks++; },
	});
	const rows = [row(), row()];
	ui.widget_container = () => ({
		querySelectorAll: () => rows,
		getAttribute: () => "true",
	});
	ui.current_widget_channel = () => "";
	ui.widget_has_chat_view = () => false;
	await assert.rejects(
		ui.open_channel_in_widget({ name: "project-team-discussion", channel_name: "discussion" }),
		/ambiguous channel/
	);
	assert.equal(clicks, 0);
});
