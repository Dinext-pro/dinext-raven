frappe.provide("dinext_raven");

const DINEXT_RAVEN_CTX = "Dinext.Raven";

dinext_raven.DISCUSS_DENYLIST = {
	DocShare: true,
	Version: true,
	"Activity Log": true,
	"Error Log": true,
	"Route History": true,
	Communication: true,
	"Email Queue": true,
	Comment: true,
	"View Log": true,
	"Access Log": true,
};

dinext_raven.has_raven_role = function () {
	const roles = (frappe.boot && frappe.boot.user && frappe.boot.user.roles) || [];
	return roles.includes("Raven User") || frappe.session.user === "Administrator";
};

dinext_raven.is_denied_doctype = function (doctype) {
	return !!(dinext_raven.DISCUSS_DENYLIST[doctype] || String(doctype || "").startsWith("Raven "));
};

dinext_raven.can_discuss_document = function (doctype, name) {
	if (!doctype || !name) {
		return false;
	}
	if (!dinext_raven.has_raven_role()) {
		return false;
	}
	if (dinext_raven.is_denied_doctype(doctype)) {
		return false;
	}
	return true;
};

dinext_raven.can_discuss = function (frm) {
	if (!frm || frm.is_new() || !frm.doc || !frm.doc.name) {
		return false;
	}
	return dinext_raven.can_discuss_document(frm.doctype, frm.doc.name);
};

dinext_raven.document_context = function (source) {
	if (!source) {
		return null;
	}
	const doctype = source.doctype;
	const docname = source.docname || (source.doc && source.doc.name) || source.name;
	if (!doctype || !docname) {
		return null;
	}
	const doc = source.doc || { name: docname };
	const meta = source.meta || (frappe.get_meta && frappe.get_meta(doctype)) || {};
	return { doctype: doctype, docname: docname, doc: doc, meta: meta };
};

dinext_raven.WIDGET_OPEN_TIMEOUT_MS = 8000;
dinext_raven.WIDGET_CHAT_VIEW_WAIT_MS = 1000;
dinext_raven.WIDGET_CHAT_VIEW_SETTLE_MS = 400;
dinext_raven.DEFAULT_CHAT_WORKSPACE = "Dinext";
dinext_raven._open_channel_generation = 0;

dinext_raven.widget_container = function () {
	return document.querySelector(".raven-container");
};

dinext_raven.widget_is_available = function () {
	return !!(dinext_raven.widget_container() || (window.frappe && frappe.raven_chat));
};

dinext_raven.widget_content = function () {
	const root = dinext_raven.widget_container();
	return root ? root.querySelector(".raven-content-container") : null;
};

dinext_raven.widget_toggle_button = function (root) {
	return root
		? root.querySelector(".raven-header > div:not(.raven-channel-header) > .back-button")
		: null;
};

dinext_raven.widget_channel_back_button = function (root) {
	return root ? root.querySelector(".raven-channel-header > .back-button") : null;
};

dinext_raven.widget_has_chat_view = function (root) {
	return !!(root && root.querySelector(".raven-chat-view-container"));
};

dinext_raven.current_widget_channel = function () {
	const content = dinext_raven.widget_content();
	return (content && content.getAttribute("data-channel")) || "";
};

dinext_raven.find_channel_list_items = function (root, channel) {
	return Array.from(root.querySelectorAll(".raven-channel-list-item")).filter((item) => {
		const label = item.querySelector(".raven-channel-list-item__name")?.textContent.trim();
		return label && (label === channel.channel_name || label === channel.name);
	});
};

dinext_raven.next_widget_open_action = function (state) {
	const current = (state && state.current) || "";
	const targetName = (state && state.targetName) || "";
	if (!(state && state.open)) {
		return "expand";
	}
	if (targetName && current === targetName) {
		if (state.hasChatView) {
			return "done";
		}
		if (state.canRetry) {
			return "back";
		}
		return "wait";
	}
	if (state && state.hasMatch) {
		return "select";
	}
	if (current) {
		return "back";
	}
	return "wait";
};

dinext_raven.refresh_widget_channel_list = function () {
	const chat = window.frappe && frappe.raven_chat;
	if (!chat || !chat.$raven_chat || !chat.setup_app) {
		return false;
	}
	try {
		chat.$raven_chat.unmount();
	} catch (err) {
		return false;
	}
	chat.setup_app();
	return true;
};

dinext_raven.wait_ms = function (ms) {
	return new Promise(function (resolve) {
		setTimeout(resolve, ms);
	});
};

dinext_raven.wait_for_modals_to_close = function () {
	return new Promise(function (resolve) {
		const deadline = Date.now() + dinext_raven.WIDGET_OPEN_TIMEOUT_MS;
		const step = function () {
			if (!document.querySelector(".modal.show") || Date.now() > deadline) {
				resolve();
				return;
			}
			setTimeout(step, 100);
		};
		step();
	});
};

dinext_raven.leave_open_widget_channel = function () {
	return new Promise(function (resolve) {
		const deadline = Date.now() + dinext_raven.WIDGET_OPEN_TIMEOUT_MS;
		let cleared_at = null;
		const step = function () {
			if (!dinext_raven.current_widget_channel()) {
				if (cleared_at == null) {
					cleared_at = Date.now();
				}
				if (Date.now() - cleared_at >= dinext_raven.WIDGET_CHAT_VIEW_SETTLE_MS) {
					resolve();
					return;
				}
			} else if (Date.now() > deadline) {
				resolve();
				return;
			} else {
				const back = dinext_raven.widget_channel_back_button(dinext_raven.widget_container());
				if (back) {
					back.click();
				}
			}
			setTimeout(step, 100);
		};
		step();
	});
};

dinext_raven.channel_route = function (channel) {
	if (channel && channel.route) {
		return channel.route;
	}
	const name = channel && channel.name;
	if (!name) {
		return "";
	}
	const workspace = (channel && channel.workspace) || dinext_raven.DEFAULT_CHAT_WORKSPACE;
	return "/raven/" + encodeURIComponent(workspace) + "/" + encodeURIComponent(name);
};

dinext_raven.open_channel_in_new_window = function (channel) {
	const route = dinext_raven.channel_route(channel);
	if (!route || typeof window.open !== "function") {
		frappe.show_alert({
			message: __("Could not open the channel in the Raven widget", null, DINEXT_RAVEN_CTX),
			indicator: "orange",
		});
		return false;
	}
	const opened = window.open(route, "_blank", "noopener,noreferrer");
	if (!opened) {
		frappe.show_alert({
			message: __("Could not open the channel", null, DINEXT_RAVEN_CTX),
			indicator: "orange",
		});
		return false;
	}
	return true;
};

dinext_raven.open_channel = function (channel) {
	if (!channel || !channel.name) {
		return;
	}
	if (!dinext_raven.widget_is_available()) {
		dinext_raven.open_channel_in_new_window(channel);
		return;
	}
	dinext_raven.open_channel_in_widget(channel).catch(function (err) {
		if (err?.message === "ambiguous channel") {
			dinext_raven.open_channel_in_new_window(channel);
			return;
		}
		if (err && err.message === "cancelled") {
			return;
		}
		frappe.show_alert({
			message: __("Could not open the channel in the Raven widget", null, DINEXT_RAVEN_CTX),
			indicator: "orange",
		});
	});
};

dinext_raven.open_created_channel = function (channel) {
	return dinext_raven
		.wait_for_modals_to_close()
		.then(function () {
			return dinext_raven.leave_open_widget_channel();
		})
		.then(function () {
			dinext_raven.refresh_widget_channel_list();
			return dinext_raven.wait_ms(dinext_raven.WIDGET_CHAT_VIEW_SETTLE_MS);
		})
		.then(function () {
			dinext_raven.open_channel(channel);
		});
};

dinext_raven.open_channel_in_widget = function (channel) {
	const generation = (dinext_raven._open_channel_generation += 1);
	return new Promise(function (resolve, reject) {
		const deadline = Date.now() + dinext_raven.WIDGET_OPEN_TIMEOUT_MS;
		let last_select_current = null;
		let retried_select = false;
		let matched_without_view_since = null;
		let last_back_at = 0;
		const step = function () {
			if (generation !== dinext_raven._open_channel_generation) {
				reject(new Error("cancelled"));
				return;
			}
			const root = dinext_raven.widget_container();
			if (!root) {
				if (Date.now() > deadline) {
					reject(new Error("missing widget"));
					return;
				}
				setTimeout(step, 100);
				return;
			}
			if (Date.now() > deadline) {
				reject(new Error("timeout"));
				return;
			}
			const current = dinext_raven.current_widget_channel();
			const hasChatView = dinext_raven.widget_has_chat_view(root);
			if (current === channel.name && !hasChatView) {
				if (matched_without_view_since == null) {
					matched_without_view_since = Date.now();
				}
			} else {
				matched_without_view_since = null;
			}
			const waited_for_view =
				matched_without_view_since != null &&
				Date.now() - matched_without_view_since >= dinext_raven.WIDGET_CHAT_VIEW_WAIT_MS;
			const matches = dinext_raven.find_channel_list_items(root, channel);
			if (matches.length > 1 && current !== channel.name) {
				reject(new Error("ambiguous channel"));
				return;
			}
			const [match] = matches;
			const action = dinext_raven.next_widget_open_action({
				open: root.getAttribute("data-open-state") === "true",
				current: current,
				targetName: channel.name,
				hasMatch: !!match,
				hasChatView: hasChatView,
				canRetry: !retried_select && waited_for_view,
			});
			if (action === "done") {
				resolve();
				return;
			}
			if (action === "expand") {
				const toggle = dinext_raven.widget_toggle_button(root);
				if (toggle) {
					toggle.click();
				}
			} else if (action === "select" && match && last_select_current !== current) {
				if (Date.now() - last_back_at < dinext_raven.WIDGET_CHAT_VIEW_SETTLE_MS) {
					setTimeout(step, 100);
					return;
				}
				match.click();
				last_select_current = current;
			} else if (action === "back") {
				const back = dinext_raven.widget_channel_back_button(root);
				if (back) {
					back.click();
				}
				last_back_at = Date.now();
				if (current === channel.name) {
					retried_select = true;
					last_select_current = null;
				}
			}
			setTimeout(step, 100);
		};
		step();
	});
};

dinext_raven.trigger_send_raven = function (frm) {
	return dinext_raven.show_send_raven_dialog(frm);
};

dinext_raven.recipient_options = function (recipients) {
	const labels = {
		Channel: __("Channel", null, DINEXT_RAVEN_CTX),
		User: __("Employee", null, DINEXT_RAVEN_CTX),
		Bot: __("Bot", null, DINEXT_RAVEN_CTX),
	};
	const counts = new Map();
	const stem = (row) => row.label + " · " + (labels[row.kind] || labels.User);
	for (const row of recipients) counts.set(stem(row), (counts.get(stem(row)) || 0) + 1);
	const used = new Set();
	return recipients.map((row) => {
		// Frappe Autocomplete resolves the visible label back to its value on blur.
		// Keep it unique even when people, bots or channels share a display name.
		let label = stem(row);
		if (counts.get(label) > 1) {
			label += " · " + row.context;
		}
		while (used.has(label)) {
			label += " · " + row.name;
		}
		used.add(label);
		return {
			value: row.name,
			label: frappe.utils.escape_html(label),
			description: frappe.utils.escape_html(row.context || ""),
		};
	});
};

dinext_raven.channel_visibility_help = function (type) {
	const help = {
		Private: __("Only channel members can read the conversation.", null, DINEXT_RAVEN_CTX),
		Public: __("Workspace members can read and join this channel.", null, DINEXT_RAVEN_CTX),
		Open: __("Everyone in the workspace belongs to this channel.", null, DINEXT_RAVEN_CTX),
	};
	return help[type] || "";
};

dinext_raven.show_create_channel_dialog = function (source, on_created) {
	const ctx = dinext_raven.document_context(source);
	if (!ctx) {
		return;
	}
	const document_args = { doctype: ctx.doctype, name: ctx.docname };
	let candidates;
	let default_workspace;
	const title_field = ctx.meta && ctx.meta.title_field;
	const dialog = new frappe.ui.Dialog({
		title: __("Create channel", null, DINEXT_RAVEN_CTX),
		fields: [
			{
				fieldname: "channel_name",
				label: __("Channel Name", null, DINEXT_RAVEN_CTX),
				fieldtype: "Data",
				default: (title_field && ctx.doc[title_field]) || ctx.docname,
				reqd: 1,
			},
			{
				fieldname: "workspace",
				label: __("Workspace", null, DINEXT_RAVEN_CTX),
				fieldtype: "Select",
				hidden: 1,
			},
			{
				fieldname: "channel_type",
				label: __("Type", null, DINEXT_RAVEN_CTX),
				fieldtype: "Select",
				options: "Private\nPublic\nOpen",
				default: "Private",
				description: dinext_raven.channel_visibility_help("Private"),
				onchange() {
					this.set_description(dinext_raven.channel_visibility_help(this.get_value()));
				},
				reqd: 1,
			},
			{
				fieldname: "invitees",
				label: __("Invite participants", null, DINEXT_RAVEN_CTX),
				fieldtype: "MultiSelectPills",
				description: __("Eligible invitees may receive read access to this document through sharing.", null, DINEXT_RAVEN_CTX),
				get_data: function (txt) {
					candidates ||= frappe.xcall("dinext_raven.document_channels.api.get_invite_candidates", document_args);
					return candidates.then((rows) => {
						const query = String(txt || "").toLocaleLowerCase();
						return rows
							.filter((row) => [row.name, row.full_name].some((value) => value?.toLocaleLowerCase().includes(query)))
							.map((row) => ({
								value: row.name,
								label: frappe.utils.escape_html(row.full_name || row.name),
								description: frappe.utils.escape_html(row.name),
							}));
					});
				},
			},
		],
		primary_action_label: __("Create", null, DINEXT_RAVEN_CTX),
		primary_action(values) {
			if (create_button.prop("disabled")) return;
			frappe.call({
				method: "dinext_raven.document_channels.api.create_document_channel",
				args: {
					...document_args,
					channel_name: values.channel_name,
					channel_type: values.channel_type || "Private",
					invitees: values.invitees || [],
					workspace: values.workspace || default_workspace,
				},
				btn: create_button,
				freeze: true,
				callback: function (created) {
					dialog.hide();
					frappe.show_alert({
						message: __("Channel created", null, DINEXT_RAVEN_CTX),
						indicator: "green",
					});
					if (on_created) {
						on_created(created.message);
					}
				},
			});
		},
	});
	const create_button = dialog.get_primary_btn().prop("disabled", true);
	dialog.show();
	frappe.xcall("dinext_raven.document_channels.api.get_document_channel_workspaces", document_args)
		.then(async ({ workspaces, default_workspace: preferred }) => {
			if (!workspaces.length) {
				dialog.set_message(
					__("You do not have a Raven workspace where you can create channels.", null, DINEXT_RAVEN_CTX)
				);
				return;
			}
			default_workspace = preferred;
			if (workspaces.length > 1) {
				const field = dialog.get_field("workspace");
				field.df.options = [
					{ value: "", label: __("Select a workspace", null, DINEXT_RAVEN_CTX) },
					...workspaces.map(({ name, label }) => ({ value: name, label: frappe.utils.escape_html(label) })),
				];
				field.df.hidden = 0;
				field.df.reqd = 1;
				field.refresh();
				await dialog.set_value("workspace", preferred || "");
			}
			create_button.prop("disabled", false);
		})
		.catch(() => {
			dialog.set_message(
				__("Could not load Raven workspaces. Reopen the dialog to try again.", null, DINEXT_RAVEN_CTX)
			);
		});
};

dinext_raven.send_document_raven = function (opts) {
	const message = (opts && opts.message) || "";
	const insert_message = function (file_url) {
		const ext = file_url ? String(file_url).split(".").pop() : "";
		const is_image = ["jpg", "jpeg", "png", "gif"].includes(ext.toLowerCase());
		return frappe.db.insert({
			doctype: "Raven Message",
			channel_id: opts.channel,
			text: message,
			json: {
				content: [
					{
						content: [{ text: message, type: "text" }],
						type: "paragraph",
					},
				],
				type: "doc",
			},
			message_type: file_url ? (is_image ? "Image" : "File") : "Text",
			file: file_url || "",
			link_doctype: opts.doctype,
			link_document: opts.docname,
		});
	};
	const done = function () {
		frappe.show_alert({
			message: __("Message sent", null, DINEXT_RAVEN_CTX),
			indicator: "green",
		});
		if (frappe.utils && frappe.utils.play_sound) {
			frappe.utils.play_sound("email");
		}
	};
	const fail = function () {
		frappe.throw(__("Error sending message", null, DINEXT_RAVEN_CTX));
	};
	if (opts.file_name) {
		return frappe.db
			.get_value("File", { name: opts.file_name }, "file_url")
			.then(function (res) {
				return insert_message(res && res.message && res.message.file_url);
			})
			.then(done)
			.catch(fail);
	}
	return insert_message(opts.file_url || "").then(done).catch(fail);
};

dinext_raven.show_send_raven_dialog = function (source) {
	const ctx = dinext_raven.document_context(source);
	if (!ctx) {
		frappe.msgprint({
			title: __("Send to chat or channel", null, DINEXT_RAVEN_CTX),
			message: __("The Raven send dialog is not available on this form.", null, DINEXT_RAVEN_CTX),
			indicator: "orange",
		});
		return;
	}
	frappe.call({
		method: "dinext_raven.document_channels.api.get_document_recipients",
		args: { doctype: ctx.doctype, name: ctx.docname },
		callback: function (r) {
			const channels = (r && r.message) || [];
			if (!channels.length) {
				frappe.msgprint({
					title: __("Send a Raven", null, DINEXT_RAVEN_CTX),
					indicator: "blue",
					message: __("No channels found", null, DINEXT_RAVEN_CTX),
				});
				return;
			}
			const options = dinext_raven.recipient_options(channels);
			const destination = new Set(channels.map((row) => row.name));
			let attachments = [];
			const dialog = new frappe.ui.Dialog({
				title: __("Send a Raven", null, DINEXT_RAVEN_CTX),
				minimizable: true,
				fields: [
					{
						fieldname: "channel",
						label: __("Channel or person", null, DINEXT_RAVEN_CTX),
						fieldtype: "Autocomplete",
						options,
						reqd: 1,
					},
					{
						fieldname: "message",
						label: __("Message", null, DINEXT_RAVEN_CTX),
						fieldtype: "Long Text",
					},
					{ fieldtype: "Section Break" },
					{
						label: __("Select Attachments", null, DINEXT_RAVEN_CTX),
						fieldtype: "HTML",
						fieldname: "select_attachments",
					},
				],
				primary_action_label: __("Send", null, DINEXT_RAVEN_CTX),
				primary_action(values) {
					if (!destination.has(values.channel)) {
						frappe.throw(__("Error sending message", null, DINEXT_RAVEN_CTX));
						return;
					}
					const checked =
						$(dialog.wrapper).find("[data-file-url]:checked").attr("data-file-url") || "";
					return dinext_raven.send_document_raven({
						channel: values.channel,
						message: values.message || "",
						file_url: checked,
						doctype: ctx.doctype,
						docname: ctx.docname,
					}).then(() => {
						dialog.hide();
						if (source.docname === ctx.docname && !source.is_dirty?.()) source.reload_doc?.();
					});
				},
				secondary_action_label: __("Discard", null, DINEXT_RAVEN_CTX),
				secondary_action() {
					dialog.hide();
				},
			});
			const render_rows = function () {
				const list = $(dialog.fields_dict.select_attachments.wrapper).find(".attach-list");
				list.empty();
				attachments.forEach(function (file) {
					if (!file.file_name) {
						return;
					}
					const label = $("<label>", { class: "attachment-radio" });
					$("<input>", { type: "radio", name: "attachmentRadioGroup" })
						.attr("data-file-url", file.file_url).appendTo(label);
					$("<span>", { class: "ellipsis" }).text(file.file_name).appendTo(label);
					list.append($("<p>", { class: "flex" }).append(label));
				});
			};
			frappe.call({
				method: "frappe.desk.form.load.get_docinfo",
				args: { doctype: ctx.doctype, name: ctx.docname },
				callback: function (info) {
					const docinfo = info.docinfo || info.message || {};
					attachments = Array.isArray(docinfo.attachments) ? docinfo.attachments.slice() : [];
					const attach = $(dialog.fields_dict.select_attachments.wrapper);
					attach.html(`
						<label class="control-label">${__("Select Attachments", null, DINEXT_RAVEN_CTX)}</label>
						<div class="attach-list"></div>
						<p class="add-more-attachments">
							<button type="button" class="btn btn-xs btn-default">${__(
								"Add Attachment",
								null,
								DINEXT_RAVEN_CTX
							)}</button>
						</p>
					`);
					attach.find(".add-more-attachments button").on("click", function () {
						new frappe.ui.FileUploader({
							doctype: ctx.doctype,
							docname: ctx.docname,
							folder: "Home/Attachments",
							on_success: function (attachment) {
								if (source.docname === ctx.docname) source.attachments?.attachment_uploaded?.(attachment);
								attachments.push(attachment);
								render_rows();
							},
						});
					});
					render_rows();
				},
			});
			dialog.show();
		},
	});
};

dinext_raven.make_activity_menu = function (label, class_name) {
	const escaped_label = frappe.utils.escape_html(label);
	return $(`
		<div class="inner-group-button dinext-raven-activity-menu">
			<button type="button" class="btn btn-xs btn-default" data-toggle="dropdown"
				aria-haspopup="menu" aria-expanded="false">
				${escaped_label}
				${frappe.utils.icon("select", "xs")}
			</button>
			<div class="dropdown-menu" role="menu" aria-label="${escaped_label}"></div>
		</div>
	`).addClass(class_name);
};

dinext_raven.prepend_activity_menu = function (actions, group) {
	const scrollbar_width = window.innerWidth - document.documentElement.clientWidth;
	const viewport = { boundariesElement: "viewport", padding: 5 + Math.max(0, scrollbar_width) };
	actions.prepend(group);
	group.children("button").dropdown({
		boundary: "viewport",
		popperConfig: {
			modifiers: { flip: viewport, preventOverflow: viewport },
		},
	});
};

dinext_raven.add_activity_menu_item = function (group, type, label, handler) {
	$('<button type="button" class="dropdown-item" role="menuitem"></button>')
		.text(label)
		.attr("data-dinext-raven-action", type)
		.on("click", handler)
		.appendTo(group.children(".dropdown-menu"));
};

dinext_raven.render_activity_discuss = function (frm, actions) {
	if (actions.children(".dinext-raven-discuss").length) {
		return;
	}

	const group = dinext_raven.make_activity_menu(__("Discuss", null, DINEXT_RAVEN_CTX), "dinext-raven-discuss");
	dinext_raven.add_activity_menu_item(group, "send", __("Send to chat or channel", null, DINEXT_RAVEN_CTX), () => {
		dinext_raven.trigger_send_raven(frm);
	});
	dinext_raven.add_activity_menu_item(group, "create", __("Create channel", null, DINEXT_RAVEN_CTX), () => {
		dinext_raven.show_create_channel_dialog(frm, (channel) => {
			dinext_raven.render_discuss(frm);
			dinext_raven.open_created_channel(channel);
		});
	});

	dinext_raven.prepend_activity_menu(actions, group);
};

dinext_raven.render_linked_channels = function (actions, channels) {
	if (channels.length === 1) {
		const channel = channels[0];
		const title = __("Open channel {0}", [channel.channel_name || channel.name], DINEXT_RAVEN_CTX);
		const button = $('<button type="button" class="btn btn-xs btn-default dinext-raven-open-channel dinext-raven-channel-controls"></button>')
			.attr({ title, "aria-label": title, "data-dinext-raven-action": "open" })
			.append(frappe.utils.icon("small-message", "xs"))
			.on("click", () => dinext_raven.open_channel(channel));
		actions.prepend(button);
	} else if (channels.length > 1) {
		const group = dinext_raven.make_activity_menu(
			__("Channels", null, DINEXT_RAVEN_CTX), "dinext-raven-channel-controls dinext-raven-channels"
		);
		const show_workspace = new Set(channels.map((channel) => channel.workspace)).size > 1;
		channels.forEach((channel) => {
			const name = channel.channel_name || channel.name;
			const label = show_workspace && channel.workspace ? `${name} · ${channel.workspace}` : name;
			dinext_raven.add_activity_menu_item(group, "open", label, () => {
				dinext_raven.open_channel(channel);
			});
		});
		dinext_raven.prepend_activity_menu(actions, group);
	}
};

dinext_raven.render_discuss = function (frm) {
	const docname = frm.docname;
	const generation = frm.dinext_raven_actions_generation = (frm.dinext_raven_actions_generation || 0) + 1;
	const timeline_actions = frm.timeline?.timeline_actions_wrapper;
	if (!timeline_actions?.length) {
		return;
	}

	const actions = timeline_actions.find(".action-buttons");
	const linked = actions.children(".dinext-raven-channel-controls");
	linked.children("[data-toggle='dropdown']").dropdown("dispose");
	linked.remove();
	if (!dinext_raven.can_discuss(frm)) {
		const discuss = actions.children(".dinext-raven-discuss");
		discuss.children("[data-toggle='dropdown']").dropdown("dispose");
		discuss.remove();
		return;
	}

	dinext_raven.render_activity_discuss(frm, actions);
	timeline_actions.show();
	frappe.xcall("dinext_raven.document_channels.api.get_document_channels", {
		doctype: frm.doctype, name: docname,
	}).then((channels) => {
		if (frm.docname !== docname || frm.dinext_raven_actions_generation !== generation) {
			return;
		}
		dinext_raven.render_linked_channels(actions, channels);
	});
};

$(document).on("app_ready", function () {
	(frappe.boot.user.can_read || []).forEach(function (doctype) {
		frappe.ui.form.on(doctype, {
			refresh: function (frm) {
				setTimeout(function () {
					dinext_raven.render_discuss(frm);
				}, 0);
			},
		});
	});
});
