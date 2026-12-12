const users = () => Cypress.env("ravenUsers");

function prepareMember() {
	cy.login("Administrator");
	cy.openDesk();
	cy.ensureUser({
		email: users().member,
		firstName: "Cypress Raven Member",
		roles: ["System Manager", "Raven User"],
	});
	cy.ensureUser({
		email: users().norole,
		firstName: "Cypress Raven NoRole",
		roles: ["System Manager"],
	});
	cy.setRavenOnDesk(true);
}

describe("Виджет чата на Desk", () => {
	before(() => {
		prepareMember();
		cy.insertTask(`Cypress widget ${Date.now()}`).then((name) => {
			cy.createDocumentChannel({
				doctype: "Task",
				name,
				channelName: `Cypress widget channel ${Date.now()}`,
			});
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


	it("фильтрует доступные каналы и ЛС с клавиатуры и сбрасывает поиск", () => {
		cy.openDesk("/app");
		cy.expandWidget();
		const panel = ".dinext-raven-widget-search";
		const rows = ".raven-chat button.raven-channel-list-item";
		cy.get(rows).first().find(".raven-channel-list-item__name").invoke("text").then((name) => {
			cy.get(panel + " button").focus().realPress("Enter");
			cy.get(panel + " input").should("be.focused").type(name, { parseSpecialCharSequences: false });
			cy.get(rows + ":visible").each(($item) => {
				expect($item.text().toLowerCase()).to.include(name.toLowerCase());
			});
			cy.get(panel + " input").clear().type("missing-conversation-a3df5b");
			cy.get(rows + ":visible").should("not.exist");
			cy.get(panel + " [role='status']").should("be.visible");
			cy.get(panel + " input").realPress("Escape");
			cy.get(panel + " button").should("be.focused").and("have.attr", "aria-expanded", "false");
			cy.get(rows).first().click();
			cy.get(".raven-chat-view-container").should("be.visible");
			for (const width of [1440, 1280, 768, 390, 360]) {
				cy.viewport(width, 800);
				cy.get(".raven-chat-input button:visible, .raven-header .back-button:visible").each(($button) => {
					const rect = $button[0].getBoundingClientRect();
					expect(rect.left).to.be.gte(0);
					expect(rect.right).to.be.lte($button[0].ownerDocument.documentElement.clientWidth + 1);
				});
			}
		});
	});

	it("держит свёрнутую полосу без лишнего scroll и раскрывает список", () => {
		cy.openDesk("/app");
		cy.get(".raven-chat", { timeout: 20000 }).should("be.visible");
		cy.get(".main-section").invoke("css", "padding-bottom").should("eq", "0px");
		cy.window().its("scrollY").should("eq", 0);
		cy.get(".raven-chat").should(($chat) => {
			const width = $chat[0].getBoundingClientRect().width;
			expect(width).to.be.within(240, 290);
		});
		cy.get(".raven-chat").invoke("css", "opacity").then(parseFloat).should("be.closeTo", 0.7, 0.05);

		cy.get(".raven-chat").realHover();
		cy.wait(300);
		cy.get(".raven-chat").invoke("css", "opacity").then(parseFloat).should("be.closeTo", 1, 0.05);

		cy.expandWidget();
		cy.get(".raven-channel-list").should("be.visible");
		cy.window().its("scrollY").should("eq", 0);
	});

	it("сохраняет виджет после перехода по Desk", () => {
		cy.openDesk("/app");
		cy.get(".raven-chat", { timeout: 20000 }).should("exist");
		cy.window().then((win) => {
			win.frappe.set_route("List", "User");
		});
		cy.url().should("include", "/app/user");
		cy.get(".page-container:visible").should("have.length", 1);
		cy.get(".raven-chat").should("be.visible");
		cy.window().its("scrollY").should("eq", 0);
	});

	it("остаётся читаемым в светлой и тёмной теме без перезагрузки", function () {
		if (Cypress.env("acceptance")) {
			this.skip();
		}
		cy.openDesk("/app");
		cy.get(".raven-chat", { timeout: 20000 }).should("be.visible");
		cy.expandWidget();
		cy.get(".raven-channel-list").should("be.visible");
		cy.switchDeskTheme("dark");
		cy.get(".raven-channel-list").should("be.visible");
		cy.switchDeskTheme("light");
		cy.get(".raven-channel-list").should("be.visible");
	});

	it("не монтирует виджет без роли Raven User", () => {
		cy.login(users().norole, Cypress.env("uiPassword"));
		cy.openDesk("/app");
		cy.window().its("frappe.boot").should("exist");
		cy.wait(1500);
		cy.get(".raven-chat").should("not.exist");
	});

	it("не монтирует виджет, когда чат на Desk выключен", () => {
		cy.login("Administrator");
		cy.openDesk();
		cy.setRavenOnDesk(false);
		cy.login(users().member, Cypress.env("uiPassword"));
		cy.openDesk("/app");
		cy.window().its("frappe.boot").should("exist");
		cy.wait(1500);
		cy.get(".raven-chat").should("not.exist");
		cy.login("Administrator");
		cy.openDesk();
		cy.setRavenOnDesk(true);
	});

	it("не монтирует виджет на узком viewport", () => {
		cy.viewport(375, 700);
		cy.openDesk("/app");
		cy.window().its("frappe.boot").should("exist");
		cy.wait(1500);
		cy.get(".raven-chat").should("not.exist");
	});

	it("сдвигает виджет вдоль низа в свёрнутом и открытом виде", () => {
		resetWidgetLeft();
		cy.get(".raven-chat").should(($chat) => {
			const box = widgetBox($chat);
			expect(box.left).to.be.closeTo(60, 2);
			expect(box.width).to.be.closeTo((400 * 2) / 3, 2);
			expect(box.bottom).to.be.closeTo(box.viewHeight, 2);
		});
		cy.get(".raven-chat").then(($chat) => {
			const before = widgetBox($chat);
			dragWidgetHeader(140);
			cy.get('.raven-container[data-open-state="false"]').should("exist");
			cy.get(".raven-chat").should(($moved) => {
				const box = widgetBox($moved);
				expect(box.left).to.be.closeTo(before.left + 140, 4);
				expect(box.width).to.be.closeTo(before.width, 2);
				expect(box.bottom).to.be.closeTo(box.viewHeight, 2);
				expect(box.right).to.be.at.most(box.viewWidth + 1);
			});
			cy.get(".raven-header > div:not(.raven-channel-header) > .back-button").click();
			cy.get('.raven-container[data-open-state="true"]', { timeout: 20000 }).should("exist");
			cy.get(".raven-channel-list").should("be.visible");
			dragWidgetToRightEdge();
			cy.get(".raven-chat").should(($moved) => {
				const box = widgetBox($moved);
				expect($moved.find(".raven-container").attr("data-open-state")).to.eq("true");
				expect(box.bottom).to.be.closeTo(box.viewHeight, 2);
				expect(box.left).to.be.at.least(0);
				expect(box.right).to.be.closeTo(box.viewWidth, 2);
			});
			cy.get(".raven-channel-list").should("be.visible");
		});
	});

	it("возвращает сдвинутый виджет после перехода и перезагрузки", () => {
		cy.on("uncaught:exception", (err) => {
			// A fresh site throws this from the User list settings request on reload.
			return !String(err && err.message).includes("reading 'name'");
		});
		resetWidgetLeft();
		dragWidgetHeader(160);
		cy.get(".raven-chat").then(($chat) => {
			const left = widgetBox($chat).left;
			cy.window().then((win) => {
				const stored = win.localStorage.getItem(
					`dinext_raven.desk_widget_left:${win.frappe.session.user}`
				);
				expect(stored, "stored left").to.match(/^\d+$/);
				expect(Number(stored)).to.be.closeTo(left, 2);
				win.frappe.set_route("List", "User");
			});
			cy.url().should("include", "/app/user");
			cy.get(".raven-chat").should(($moved) => {
				expect(widgetBox($moved).left).to.be.closeTo(left, 2);
			});
			cy.reload();
			cy.get(".raven-chat", { timeout: 20000 }).should(($moved) => {
				const box = widgetBox($moved);
				expect(box.left).to.be.closeTo(left, 2);
				expect(box.bottom).to.be.closeTo(box.viewHeight, 2);
			});
		});
	});
});

function widgetBox($chat) {
	const rect = $chat[0].getBoundingClientRect();
	const view = $chat[0].ownerDocument.defaultView;
	return {
		left: rect.left,
		right: rect.right,
		bottom: rect.bottom,
		width: rect.width,
		viewWidth: view.innerWidth,
		viewHeight: view.innerHeight,
	};
}

function resetWidgetLeft() {
	cy.openDesk("/app");
	cy.get(".raven-chat", { timeout: 20000 }).should("be.visible");
	cy.window().then((win) => {
		win.localStorage.removeItem(`dinext_raven.desk_widget_left:${win.frappe.session.user}`);
	});
	cy.reload();
	cy.get(".raven-chat", { timeout: 20000 }).should("be.visible");
	cy.get('.raven-container[data-open-state="false"]').should("exist");
}

function dragWidgetToRightEdge() {
	function step(left) {
		if (left <= 0) {
			return;
		}
		cy.get(".raven-chat").then(($chat) => {
			const box = widgetBox($chat);
			if (box.viewWidth - box.right <= 2) {
				return;
			}
			dragWidgetHeader(40);
			step(left - 1);
		});
	}
	step(30);
}

function dragWidgetHeader(dx) {
	const step = dx < 0 ? -160 : 160;
	let remaining = dx;
	while (remaining !== 0) {
		const part = Math.abs(remaining) > 160 ? step : remaining;
		cy.get(".raven-header").realMouseDown({ position: "center", scrollBehavior: false });
		cy.get(".raven-header").realMouseMove(part, 0, {
			position: "center",
			keepMouseDownButton: "left",
			scrollBehavior: false,
		});
		cy.get(".raven-header").realMouseUp({ position: "center", scrollBehavior: false });
		remaining -= part;
	}
}
