import { createCleanup } from "../support/cleanup";

const FORMATTED_LINK = "https://example.com/raven-desk";
const SEND_BUTTON = ".raven-chat .raven-chat-input .send-button";
const activity = ".page-container:visible .activity-title";
const discuss = `${activity} .dinext-raven-discuss`;
const discussToggle = `${discuss} > [data-toggle="dropdown"]`;

function readProjectDefaults() {
	let defaults = Cypress.env("ravenProjectDefaults") ?? {};
	if (typeof defaults === "string") {
		try {
			defaults = JSON.parse(defaults);
		} catch {
			defaults = null;
		}
	}
	if (!defaults || typeof defaults !== "object" || Array.isArray(defaults)) {
		throw new Error("CYPRESS_ravenProjectDefaults must be a JSON object");
	}
	return defaults;
}

function setDeskTheme(theme) {
	cy.window().then((win) => win.frappe.ui.set_theme(theme));
	cy.get("html").should("have.attr", "data-theme", theme);
}

function checkSendIcon() {
	cy.get(SEND_BUTTON)
		.should("be.visible")
		.find("svg path")
		.should(($path) => {
			const path = $path[0];
			const win = path.ownerDocument.defaultView;
			const button = win.getComputedStyle(path.closest("button"));
			const fill = win.getComputedStyle(path).fill;
			expect(fill).to.equal(button.color);
			expect(fill).not.to.equal(button.backgroundColor);
		});
}

describe("Обсуждение документа и сообщения в виджете Desk", () => {
	const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
	const suffix = Cypress.Buffer.from(bytes).toString("hex");
	const member = `cypress.raven.formatting.${suffix}@example.com`;
	const projectName = `CY-RAVEN-PROJECT-${suffix}`;
	const projectTitle = `Cypress Raven formatting project ${suffix}`;
	const channel = `cypress-formatting-${suffix}`;
	const reply = `Cypress reply ${suffix}`;
	const workspaceTitle = `Рабочая группа QA ${suffix}`;
	const workspaceChannelTitle = `Cypress selection ${suffix}`;
	let fixtureStarted = false;
	let restoreRavenOnDesk = false;
	let savedProject;
	let todo;
	let channelId;
	let defaultWorkspace;
	let workspaceId;
	let memberSignedIn = false;

	before(() => {
		const password = Cypress.env("uiPassword");
		if (!password) throw new Error("CYPRESS_uiPassword is required for Cypress fixture users");
		const projectDefaults = readProjectDefaults();
		cy.login("Administrator");
		cy.openDesk();
		cy.call("frappe.client.get_list", {
			doctype: "User",
			filters: { name: member },
			fields: ["name"],
		}).then((users) => {
			expect(users, "fresh fixture user").to.be.empty;
			fixtureStarted = true;
			return cy
				.call(
					"frappe.client.insert",
					{
						doc: {
							doctype: "User",
							email: member,
							first_name: "Cypress Raven Formatter",
							send_welcome_email: 0,
							user_type: "System User",
							new_password: password,
							language: "ru",
							roles: [{ role: "Raven User" }],
						},
					},
					{ failOnStatusCode: false }
				)
				.its("status")
				.should("eq", 200);
		});
		cy.call("frappe.client.get_single_value", {
			doctype: "Raven Settings",
			field: "show_raven_on_desk",
		}).then((enabled) => {
			if (!Number(enabled)) {
				restoreRavenOnDesk = true;
				return cy.setRavenOnDesk(true);
			}
		});
		cy.call("frappe.client.get_list", {
			doctype: "Company",
			fields: ["name"],
			limit_page_length: 1,
		})
			.then(([company]) =>
				cy.call("frappe.client.insert", {
					doc: {
						company: company.name,
						...projectDefaults,
						doctype: "Project",
						name: projectName,
						__newname: projectName,
						project_name: projectTitle,
						docstatus: 0,
					},
				})
			)
			.then((project) => {
				savedProject = project.name;
				return cy.call("frappe.share.add", {
					doctype: "Project",
					name: savedProject,
					user: member,
				});
			});
		cy.call("frappe.client.insert", {
			doc: { doctype: "Raven Workspace", workspace_name: workspaceTitle, type: "Public" },
		}).then(({ name }) => {
			workspaceId = name;
		});
		cy.login(member, password).then(() => {
			memberSignedIn = true;
		});
		cy.openDesk();
		cy.then(() =>
			cy.createDocumentChannel({ doctype: "Project", name: savedProject, channelName: channel })
		).then(({ name, workspace }) => {
			channelId = name;
			defaultWorkspace = workspace;
			return cy.call("raven.api.raven_message.send_message", {
				channel_id: name,
				text: `<p><a href="${FORMATTED_LINK}">Cypress link</a> <u>Cypress underline</u></p>`,
				send_silently: true,
			});
		});
		cy.then(() =>
			cy.call("frappe.client.insert", {
				doc: {
					doctype: "ToDo",
					description: `Cypress Raven discussion ${suffix}`,
					allocated_to: member,
					assigned_by: member,
					reference_type: "Project",
					reference_name: savedProject,
				},
			})
		).then(({ name }) => {
			todo = name;
			return cy.createDocumentChannel({ doctype: "ToDo", name, channelName: workspaceChannelTitle });
		});
	});

	after(() => {
		if (!fixtureStarted) return;
		const cleanup = createCleanup();
		if (memberSignedIn) {
			cy.login(member, Cypress.env("uiPassword"));
			cy.request({
				url: "/api/method/logout",
				failOnStatusCode: false,
				log: false,
			}).its("status").should("eq", 200);
		}
		cy.login("Administrator");
		cy.openDesk();
		if (channelId) cleanup.remove("Raven Channel", [channelId]);
		if (restoreRavenOnDesk) {
			cleanup.request("frappe.client.set_value", {
				doctype: "Raven Settings",
				name: "Raven Settings",
				fieldname: { show_raven_on_desk: 0 },
			});
		}
		if (todo) {
			cleanup.names("Raven Channel", {
				linked_doctype: "ToDo",
				linked_document: todo,
			}).then((channels) => {
				cleanup.remove("Raven Channel", channels);
				cleanup.remove("ToDo", [todo]);
			});
		}
		cleanup.names("Project", { project_name: projectTitle }).then((projects) => {
			if (!projects.length) return;
			return cleanup.names("Raven Channel", {
				linked_doctype: "Project",
				linked_document: ["in", projects],
			}).then((channels) => {
				cleanup.remove("Raven Channel", channels);
				cleanup.remove("Project", projects);
			});
		});
		const hufRole = "Huf User Role";
		cleanup.names("DocType", { name: hufRole }).then((doctypes) => {
			if (!doctypes.length) return;
			return cleanup
				.names(hufRole, { user: member })
				.then((roles) => cleanup.remove(hufRole, roles));
		});
		cleanup.names("Raven User", { user: member }).then((profiles) => {
			if (!profiles.length) return;
			return cleanup.names("Raven Workspace Member", { user: ["in", profiles] }).then((memberships) => {
				cleanup.remove("Raven Workspace Member", memberships);
				cleanup.remove("Raven User", profiles);
			});
		});
		if (workspaceId) cleanup.remove("Raven Workspace", [workspaceId]);
		cleanup.names("User", { name: member }).then((users) => cleanup.remove("User", users));
		cleanup.check();
	});

	it("показывает Discuss и значок связанного канала в Activity", () => {
		cy.login(member, Cypress.env("uiPassword"));
		cy.openDesk(`/app/project/${savedProject}`);
		cy.dismissDeskTour();
		cy.get(".freeze-message-container:visible").should("not.exist");
		cy.get(discussToggle).click({ scrollBehavior: "center" });
		cy.get(discuss).find('[data-dinext-raven-action="send"]').should("be.visible");
		cy.get(discuss).find('[data-dinext-raven-action="create"]').should("be.visible");
		cy.get(".page-container:visible .actions-btn-group")
			.find('[data-dinext-raven-action="send"], [data-dinext-raven-action="create"]')
			.should("not.exist");
		cy.get(`${activity} .dinext-raven-open-channel`).should("be.visible");
	});

	it("на ширине 390 px позволяет открыть оба диалога клавиатурой", () => {
		cy.login(member, Cypress.env("uiPassword"));
		cy.viewport(390, 844);
		cy.intercept("POST", "**/api/method/dinext_raven.document_channels.api.get_document_recipients")
			.as("discussRecipients");
		cy.openDesk(`/app/project/${savedProject}`);
		cy.dismissDeskTour();
		cy.window().then((win) => win.frappe.after_ajax());
		cy.get(".freeze-message-container:visible").should("not.exist");
		cy.get(discussToggle).then(($toggle) => {
			$toggle[0].scrollIntoView({ block: "center", behavior: "instant" });
		});
		cy.get(".freeze-message-container:visible").should("not.exist");
		cy.get(discussToggle).focus();
		cy.realPress("Enter");
		cy.get(`${discuss} .dropdown-menu`).should(($menu) => {
			const menu = $menu[0];
			const doc = menu.ownerDocument;
			const rect = menu.getBoundingClientRect();
			expect(rect.left).to.be.at.least(0);
			expect(rect.right).to.be.at.most(doc.documentElement.clientWidth + 1);
			expect(rect.top).to.be.at.least(0);
			expect(rect.bottom).to.be.at.most(doc.documentElement.clientHeight);
			for (const item of menu.querySelectorAll(".dropdown-item")) {
				const box = item.getBoundingClientRect();
				const hit = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
				expect(item.contains(hit), item.textContent).to.equal(true);
			}
		});
		cy.realPress("ArrowDown");
		cy.focused().should("have.attr", "data-dinext-raven-action", "send");
		cy.realPress("Escape");
		cy.get(discussToggle).should("have.attr", "aria-expanded", "false").and("be.focused");

		cy.realPress("Enter");
		cy.realPress("ArrowDown");
		cy.focused().should("have.attr", "data-dinext-raven-action", "send");
		cy.realPress("Enter");
		cy.wait("@discussRecipients").its("response.statusCode").should("eq", 200);
		cy.window().its("cur_dialog.fields_dict.channel").should("exist");
		cy.get(".modal.show [data-fieldname='channel']").should("be.visible")
			.closest(".modal").find(".btn-modal-close").click();
		cy.get(".modal.show [data-fieldname='channel']").should("not.exist");

		cy.get(discussToggle).focus();
		cy.realPress("Enter");
		cy.realPress("ArrowDown");
		cy.realPress("ArrowDown");
		cy.focused().should("have.attr", "data-dinext-raven-action", "create");
		cy.realPress("Enter");
		cy.get(".modal.show [data-fieldname='channel_name']").should("be.visible");
	});

	it("на ширине 390 px выбирает пространство клавиатурой и открывает сохранённый канал", () => {
		const workspace = ".modal.show [data-fieldname='workspace'] select";
		let created;
		cy.login(member, Cypress.env("uiPassword"));
		cy.viewport(390, 844);
		cy.intercept("POST", "**/api/method/dinext_raven.document_channels.api.create_document_channel")
			.as("createChannel");
		cy.openDesk(`/app/todo/${encodeURIComponent(todo)}`);
		cy.dismissDeskTour();
		cy.window().then((win) => win.frappe.after_ajax());
		cy.get(".freeze-message-container:visible").should("not.exist");
		cy.get(discussToggle).then(([$toggle]) => {
			$toggle.scrollIntoView({ block: "center", behavior: "instant" });
		});
		cy.get(discussToggle).focus();
		cy.realPress("Enter");
		cy.realPress("ArrowDown");
		cy.realPress("ArrowDown");
		cy.focused().should("have.attr", "data-dinext-raven-action", "create");
		cy.realPress("Enter");
		cy.get(".modal.show [data-fieldname='channel_name'] input").should("be.visible").clear().type(workspaceChannelTitle);
		cy.get(workspace).should("be.visible").and("have.value", defaultWorkspace).focus().then(([$select]) => {
			const selectedIndex = [...$select.options].findIndex(({ value }) => value === workspaceId);
			expect(selectedIndex, "workspace is offered").to.be.greaterThan(-1);
			const steps = selectedIndex - $select.selectedIndex;
			expect(steps, "choose a different workspace").not.to.equal(0);
			const key = steps < 0 ? "ArrowUp" : "ArrowDown";
			for (let index = 0; index < Math.abs(steps); index++) cy.realPress(key);
		});
		cy.get(workspace).should("have.value", workspaceId);
		cy.window().then((win) => {
			cy.stub(win, "open").returns({}).as("createdChannelTab");
		});
		cy.get(".modal.show .btn-primary").should("be.enabled").focus();
		cy.realPress("Enter");
		cy.wait("@createChannel").then(({ response }) => {
			expect(response.statusCode).to.equal(200);
			created = response.body.message;
			expect(created.workspace).to.equal(workspaceId);
			expect(created.channel_name).to.equal(workspaceChannelTitle.toLowerCase().replaceAll(" ", "-"));
			expect(created.route).to.equal(
				`/raven/${encodeURIComponent(workspaceId)}/${encodeURIComponent(created.name)}`
			);
		});
		cy.get("@createdChannelTab").should((open) => expect(open).to.have.been.calledWith(created.route));

		cy.reload();
		cy.dismissDeskTour();
		cy.window().then((win) => {
			cy.stub(win, "open").returns({}).as("reopenedChannelTab");
		});
		const channels = `${activity} .dinext-raven-channels`;
		cy.get(`${channels} > button`).click({ scrollBehavior: "center" });
		cy.then(() => {
			const label = `${created.channel_name} · ${created.workspace}`;
			cy.contains(`${channels} .dropdown-item`, label).click({ scrollBehavior: "center" });
		});
		cy.get("@reopenedChannelTab").should((open) => expect(open).to.have.been.calledWith(created.route));
	});

	it("фильтрует чаты с клавиатуры и сохраняет управление после сужения окна", () => {
		cy.viewport(1400, 960);
		cy.login(member, Cypress.env("uiPassword"));
		cy.openDesk(`/app/project/${encodeURIComponent(savedProject)}`);
		cy.dismissDeskTour();
		cy.get(".freeze-message-container:visible").should("not.exist");
		cy.expandWidget();
		const panel = ".dinext-raven-widget-search";
		const rows = ".raven-chat button.raven-channel-list-item";
		cy.contains(rows, channel).should("be.visible");
		cy.get(panel + " button").focus();
		cy.realPress("Enter");
		cy.get(panel + " input").should("be.focused").type(channel);
		cy.get(panel + " input").should("have.value", channel);
		cy.get(rows + ":visible").should("have.length", 1).and("contain", channel);
		cy.get(panel + " input").clear().type(`missing-${suffix}`);
		cy.get(rows + ":visible").should("not.exist");
		// The status is visual and announced, but its overlay deliberately ignores pointer events.
		cy.get(panel + " [role='status']").should(([$status]) => {
			const win = $status.ownerDocument.defaultView;
			const style = win.getComputedStyle($status);
			expect($status.hidden).to.equal(false);
			expect(style.display).not.to.equal("none");
			expect(style.visibility).to.equal("visible");
			expect($status.getBoundingClientRect().height).to.be.greaterThan(0);
			expect($status.textContent).to.equal(win.__("No matching chats", null, "Dinext.Raven"));
		});
		cy.realPress("Escape");
		cy.get(panel + " button").should("be.focused").and("have.attr", "aria-expanded", "false");
		cy.contains(rows, channel).click();
		cy.get(".raven-chat-view-container").should("be.visible");
		for (const width of [1440, 1280, 768, 390, 360]) {
			cy.viewport(width, 800);
			cy.get(".raven-chat-input button:visible, .raven-header .back-button:visible").should(($buttons) => {
				expect($buttons).to.have.length.at.least(2);
				for (const button of $buttons) {
					const rect = button.getBoundingClientRect();
					expect(rect.left).to.be.gte(0);
					expect(rect.right).to.be.lte(button.ownerDocument.documentElement.clientWidth + 1);
				}
			});
		}
	});

	it("отображает ссылку и подчёркивание и отправляет ответ кнопкой в тёмной теме", () => {
		cy.login(member, Cypress.env("uiPassword"));
		cy.visit("/app", {
			onBeforeLoad(win) {
				cy.spy(win.console, "warn").as("deskWarnings");
			},
		});
		cy.openWidgetChannel(channel);
		cy.window().should((win) => {
			const bundle = win.frappe.boot.dinext_raven_desk_bundle;
			expect(bundle).to.match(
				/^\/assets\/dinext_raven\/dist\/raven-desk\/raven-chat\.bundle\.[0-9a-f]{64}\.js$/
			);
			expect(win.performance.getEntriesByName(new URL(bundle, win.location.origin).href)).not
				.to.be.empty;
		});
		cy.contains(".raven-tiptap-renderer a", "Cypress link")
			.should("be.visible")
			.and("have.attr", "href", FORMATTED_LINK);
		cy.contains(".raven-tiptap-renderer u", "Cypress underline").should("be.visible");
		setDeskTheme("light");
		checkSendIcon();
		setDeskTheme("dark");
		checkSendIcon();
		cy.dismissDeskTour();
		cy.intercept("POST", "**/api/method/raven.api.raven_message.send_message").as("sendReply");
		cy.get(".raven-chat-input textarea").type(reply);
		cy.get(SEND_BUTTON).click();
		cy.wait("@sendReply").its("response.statusCode").should("eq", 200);
		cy.get("@deskWarnings").then((warnings) => {
			const messages = warnings.getCalls().map((call) => call.args.join(" "));
			expect(messages.some((message) => /duplicate extension names/i.test(message))).to.be
				.false;
		});
		cy.reload();
		cy.dismissDeskTour();
		cy.openWidgetChannel(channel);
		cy.contains(".raven-chat-view-container", reply).should("be.visible");
	});
});
