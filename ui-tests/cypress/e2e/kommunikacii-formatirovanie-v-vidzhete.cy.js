const FORMATTED_LINK = "https://example.com/raven-desk";
const SEND_BUTTON = ".raven-chat .raven-chat-input .send-button";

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
	const member = () => Cypress.env("ravenUsers").member;
	const stamp = Date.now();
	const channel = `Cypress formatting ${stamp}`;
	const reply = `Cypress reply ${stamp}`;
	let taskName;
	let channelId;
	let ravenOnDesk;

	before(() => {
		cy.login("Administrator");
		cy.openDesk();
		cy.ensureUser({
			email: member(),
			firstName: "Cypress Raven Member",
			roles: ["System Manager", "Raven User"],
		});
		cy.call("frappe.client.get_single_value", {
			doctype: "Raven Settings",
			field: "show_raven_on_desk",
		}).then((enabled) => {
			ravenOnDesk = Boolean(Number(enabled));
		});
		cy.setRavenOnDesk(true);
		cy.login(member(), Cypress.env("uiPassword"));
		cy.openDesk();
		cy.insertTask(`Cypress formatting task ${stamp}`)
			.then((name) => {
				taskName = name;
				return cy.createDocumentChannel({ doctype: "Task", name, channelName: channel });
			})
			.then(({ name }) => {
				channelId = name;
				return cy.call("raven.api.raven_message.send_message", {
					channel_id: name,
					text: `<p><a href="${FORMATTED_LINK}">Cypress link</a> <u>Cypress underline</u></p>`,
					send_silently: true,
				});
			});
	});

	after(() => {
		if (ravenOnDesk === undefined && !taskName) return;
		cy.login("Administrator");
		cy.openDesk();
		if (ravenOnDesk !== undefined) cy.setRavenOnDesk(ravenOnDesk);
		if (channelId)
			cy.call("frappe.client.delete", { doctype: "Raven Channel", name: channelId });
		if (taskName) cy.call("frappe.client.delete", { doctype: "Task", name: taskName });
	});

	it("отображает ссылку и подчёркивание и отправляет ответ кнопкой в тёмной теме", () => {
		cy.login(member(), Cypress.env("uiPassword"));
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
		cy.switchDeskTheme("light");
		checkSendIcon();
		cy.switchDeskTheme("dark");
		checkSendIcon();
		cy.get(".raven-chat-input textarea").type(reply);
		cy.get(SEND_BUTTON).click();
		cy.contains(".raven-tiptap-renderer", reply).should("be.visible");
		cy.get("@deskWarnings").then((warnings) => {
			const messages = warnings.getCalls().map((call) => call.args.join(" "));
			expect(messages.some((message) => /duplicate extension names/i.test(message))).to.be
				.false;
		});
	});
});
