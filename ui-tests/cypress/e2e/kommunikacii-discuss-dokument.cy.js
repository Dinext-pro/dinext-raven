const users = () => Cypress.env("ravenUsers");
const state = {};
const activity = ".page-container:visible .activity-title";
const headerActions = ".page-container:visible .actions-btn-group";
const discuss = ".page-container:visible .activity-title .dinext-raven-discuss";
const discussToggle = `${discuss} > [data-toggle="dropdown"]`;
const link = (kind) => `[data-dinext-raven-action="${kind}"]`;

function openDiscuss() {
	cy.get(discussToggle).click({ scrollBehavior: "center" });
}

function chooseDiscuss(kind) {
	openDiscuss();
	cy.get(discuss).find(link(kind)).click();
}

function chooseOpenChannel() {
	cy.get(activity).find(".dinext-raven-open-channel").click({ scrollBehavior: "center" });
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
		cy.get(headerActions).find(`${link("send")}, ${link("create")}`).should("not.exist");
		cy.get(activity).find(link("open")).should("not.exist");
	});

	it("открывает единственный связанный канал из Activity", () => {
		cy.openDesk(`/app/task/${state.one}`);
		chooseOpenChannel();
		cy.get(".raven-chat-view-container", { timeout: 20000 }).should("be.visible");
		cy.get(".raven-channel-header-name").should("contain", state.oneChannel);
	});

	it("показывает связанные каналы в меню Channels", () => {
		cy.openDesk(`/app/task/${state.many}`);
		cy.get(`${activity} .dinext-raven-channels > button`).click({ scrollBehavior: "center" });
		cy.get(`${activity} .dinext-raven-channels`).find(link("open")).should("have.length", 2);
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
		cy.get(activity).find(".dinext-raven-open-channel", { timeout: 20000 }).should("exist");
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
