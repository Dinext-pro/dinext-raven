import { createCleanup } from "../support/cleanup";

const FORMATTED_LINK = "https://example.com/raven-desk";
const SEND_BUTTON = ".raven-chat .raven-chat-input .send-button";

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

describe("Форматирование и отправка сообщения в виджете Desk", () => {
	const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
	const suffix = Cypress.Buffer.from(bytes).toString("hex");
	const member = `cypress.raven.formatting.${suffix}@example.com`;
	const projectName = `CY-RAVEN-PROJECT-${suffix}`;
	const projectTitle = `Cypress Raven formatting project ${suffix}`;
	const taskTitle = `Cypress Raven formatting task ${suffix}`;
	const channel = `cypress-formatting-${suffix}`;
	const reply = `Cypress reply ${suffix}`;
	let fixtureStarted = false;
	let restoreRavenOnDesk = false;
	let taskName;
	let channelId;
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
			.then((project) =>
				cy.call("frappe.client.insert", {
					doc: {
						doctype: "Task",
						__newname: `CY-RAVEN-TASK-${suffix}`,
						subject: taskTitle,
						project: project.name,
						company: project.company,
					},
				})
			)
			.then((task) => {
				taskName = task.name;
				return cy.call("frappe.share.add", {
					doctype: "Task",
					name: taskName,
					user: member,
				});
			});
		cy.login(member, password).then(() => {
			memberSignedIn = true;
		});
		cy.openDesk();
		cy.then(() =>
			cy.createDocumentChannel({ doctype: "Task", name: taskName, channelName: channel })
		).then(({ name }) => {
			channelId = name;
			return cy.call("raven.api.raven_message.send_message", {
				channel_id: name,
				text: `<p><a href="${FORMATTED_LINK}">Cypress link</a> <u>Cypress underline</u></p>`,
				send_silently: true,
			});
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
		for (const [doctype, filters] of [
			["Task", { subject: taskTitle }],
			["Project", { project_name: projectTitle }],
		]) {
			cleanup.names(doctype, filters).then((documents) => {
				if (!documents.length) return;
				return cleanup
					.names("Raven Channel", {
						linked_doctype: doctype,
						linked_document: ["in", documents],
					})
					.then((channels) => {
						cleanup.remove("Raven Channel", channels);
						cleanup.remove(doctype, documents);
					});
			});
		}
		const hufRole = "Huf User Role";
		cleanup.names("DocType", { name: hufRole }).then((doctypes) => {
			if (!doctypes.length) return;
			return cleanup
				.names(hufRole, { user: member })
				.then((roles) => cleanup.remove(hufRole, roles));
		});
		cleanup
			.names("Raven User", { user: member })
			.then((profiles) => cleanup.remove("Raven User", profiles));
		cleanup.names("User", { name: member }).then((users) => cleanup.remove("User", users));
		cleanup.check();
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
		cy.window().then((win) => {
			// Keep the unrelated Desk tour from covering the send button when it redraws.
			win.frappe.ui.currentTourInstance?.driver?.reset(true);
			const style = win.document.createElement("style");
			style.textContent = "#driver-page-overlay, .driver-popover { display: none !important; }";
			win.document.head.append(style);
		});
		cy.intercept("POST", "**/api/method/raven.api.raven_message.send_message").as("sendReply");
		cy.get(".raven-chat-input textarea").type(reply);
		cy.get(SEND_BUTTON).click();
		cy.wait("@sendReply").its("response.statusCode").should("eq", 200);
		cy.contains(".raven-tiptap-renderer", reply).should("be.visible");
		cy.get("@deskWarnings").then((warnings) => {
			const messages = warnings.getCalls().map((call) => call.args.join(" "));
			expect(messages.some((message) => /duplicate extension names/i.test(message))).to.be
				.false;
		});
	});
});
