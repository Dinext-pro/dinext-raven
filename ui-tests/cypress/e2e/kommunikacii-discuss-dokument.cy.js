const users = () => Cypress.env("ravenUsers");
const state = {};
const actions = ".page-container:visible .actions-btn-group";
const discuss = ".page-container:visible .activity-title .dinext-raven-discuss";
const discussToggle = `${discuss} > [data-toggle="dropdown"]`;
const link = (kind) => `[data-dinext-raven-action="${kind}"]`;

function openActions() {
	cy.get(actions).find(link("open"), { timeout: 20000 }).should("exist");
	cy.get(actions).find("button[data-toggle='dropdown']").click();
}

function openDiscuss() {
	cy.get(discussToggle).click({ scrollBehavior: "center" });
}

function chooseDiscuss(kind) {
	openDiscuss();
	cy.get(discuss).find(link(kind)).click();
}

function chooseOpenChannel() {
	openActions();
	cy.get(actions).find(link("open")).first().click();
}

describe("Обсуждение документа", () => {
	before(() => {
		const stamp = Date.now();
		state.createdName = `Cypress created ${stamp}`;
		state.sent = `Cypress sent ${stamp}`;
		cy.login("Administrator");
		cy.openDesk();
		cy.ensureUser({
			email: users().member,
			firstName: "Cypress Raven Member",
			roles: ["System Manager", "Raven User"],
		});
		cy.setRavenOnDesk(true);
		cy.login(users().member, Cypress.env("uiPassword"));
		cy.openDesk();
		cy.insertTask(`Cypress discuss zero ${stamp}`).then((name) => {
			state.zero = name;
			return cy.call("frappe.client.insert", {
				doc: {
					doctype: "Comment",
					comment_type: "Comment",
					reference_doctype: "Task",
					reference_name: name,
					content: "cypress",
				},
			});
		}).then((doc) => {
			state.comment = doc.name;
		});
		cy.insertTask(`Cypress discuss one ${stamp}`).then((name) => {
			state.one = name;
			cy.createDocumentChannel({
				doctype: "Task",
				name,
				channelName: `Cypress one ${stamp}`,
			}).then((channel) => {
				state.oneChannel = channel.channel_name;
			});
		});
		cy.insertTask(`Cypress discuss many ${stamp}`).then((name) => {
			state.many = name;
			cy.createDocumentChannel({
				doctype: "Task",
				name,
				channelName: `Cypress many a ${stamp}`,
			});
			cy.createDocumentChannel({
				doctype: "Task",
				name,
				channelName: `Cypress many b ${stamp}`,
			});
		});
		cy.call("frappe.client.insert", {
			doc: {
				doctype: "File",
				file_name: `cypress-raven-${stamp}.txt`,
				content: "cypress",
				is_private: 1,
			},
		}).then((doc) => {
			state.file = doc.name;
		});
	});

	beforeEach(() => {
		cy.viewport(1400, 960);
		cy.login(users().member, Cypress.env("uiPassword"));
	});

	after(() => {
		cy.login("Administrator");
		cy.openDesk();
		cy.setRavenOnDesk(true);
	});


	it("показывает отправку и создание в Discuss секции Activity", () => {
		cy.openDesk(`/app/task/${state.zero}`);
		openDiscuss();
		cy.get(discuss).find(link("send")).should("be.visible");
		cy.get(discuss).find(link("create")).should("be.visible");
		cy.get(actions).find(`${link("send")}, ${link("create")}, ${link("open")}`).should("not.exist");
	});

	it("на ширине 390 px позволяет открыть оба диалога клавиатурой", () => {
		cy.viewport(390, 844);
		cy.intercept("POST", "**/api/method/dinext_raven.document_channels.api.get_document_recipients")
			.as("discussRecipients");
		cy.openDesk(`/app/task/${state.zero}`);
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

	it("открывает связанный канал из меню действий", () => {
		cy.openDesk(`/app/task/${state.one}`);
		chooseOpenChannel();
		cy.get(".raven-chat-view-container", { timeout: 20000 }).should("be.visible");
		cy.get(".raven-channel-header-name").should("contain", state.oneChannel);
	});

	it("показывает каждый связанный канал отдельной командой", () => {
		cy.openDesk(`/app/task/${state.many}`);
		openActions();
		cy.get(actions).find(link("open")).should("have.length", 2);
	});

	it("отправляет сообщение в канал с русской подписью диалога", () => {
		cy.openDesk(`/app/task/${state.one}`);
		chooseDiscuss("send");
		cy.get(".modal-title").should("contain", "Отправить Raven");
		cy.get(".modal [data-fieldname='channel'] input").type(state.oneChannel);
		cy.contains(".modal .awesomplete li:visible", state.oneChannel).click();
		cy.get(".modal [data-fieldname='message'] textarea").type(state.sent);
		cy.get(".modal .btn-primary").contains("Отправить").click();
		cy.contains("Сообщение отправлено", { timeout: 20000 }).should("be.visible");
		cy.openWidgetChannel(state.oneChannel);
		cy.get(".raven-chat-view-container").should("contain", state.sent);
	});

	it("создаёт канал и открывает его в виджете", () => {
		cy.openDesk(`/app/task/${state.zero}`);
		chooseDiscuss("create");
		cy.get(".modal-title").should("contain", "Создать канал");
		const help = ".modal [data-fieldname='channel_type'] .help-box";
		cy.get(help).should("contain", "участники канала");
		cy.get(".modal [data-fieldname='channel_type'] select").select("Open");
		cy.get(help).should("contain", "все участники рабочего пространства");
		cy.get(".modal [data-fieldname='channel_type'] select").select("Private");
		cy.get(".modal [data-fieldname='channel_name'] input").clear().type(state.createdName);
		cy.get(".modal .btn-primary").contains("Создать").click();
		cy.contains("Канал создан", { timeout: 20000 }).should("be.visible");
		cy.get(".raven-chat-view-container", { timeout: 20000 }).should("be.visible");
		cy.get(".raven-channel-header-name").should("contain", state.createdName);
		cy.get(actions).find(link("open"), { timeout: 20000 }).should("exist");
	});

	it("не показывает Discuss на новом документе и в denylist, показывает на File", () => {
		cy.openDesk("/app/task/new");
		cy.get(".page-head", { timeout: 20000 }).should("be.visible");
		cy.wait(1000);
		cy.get(".page-container:visible").find(link("send")).should("not.exist");

		cy.visit(`/app/comment/${state.comment}`);
		cy.get(".page-head", { timeout: 20000 }).should("be.visible");
		cy.wait(1000);
		cy.get(".page-container:visible").find(link("send")).should("not.exist");

		cy.visit(`/app/file/${state.file}`);
		cy.get(discuss).find(link("send"), { timeout: 20000 }).should("exist");
	});

	it("без виджета открывает маршрут канала", () => {
		cy.login("Administrator");
		cy.openDesk();
		cy.setRavenOnDesk(false);
		cy.login(users().member, Cypress.env("uiPassword"));
		cy.openDesk(`/app/task/${state.one}`);
		cy.window().then((win) => {
			cy.stub(win, "open").as("channelTab");
		});
		chooseOpenChannel();
		cy.get("@channelTab").should("be.called");
		cy.get("@channelTab").its("lastCall.args.0").should("match", /\/raven\/Dinext\//);
		cy.login("Administrator");
		cy.openDesk();
		cy.setRavenOnDesk(true);
	});
});
