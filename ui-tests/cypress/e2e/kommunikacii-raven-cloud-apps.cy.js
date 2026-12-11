const FALLBACK_ICON = "/assets/raven/icons/icon-96x96.png";
const SITE_ICON = "/assets/raven/icons/icon-192x192.png";
const INTER_CSS = "/assets/frappe/css/fonts/inter/inter.css";

function singleField(doctype, field) {
	return cy.call("frappe.client.get_single_value", { doctype, field });
}

function updateSetting(doctype, field, value) {
	return cy.call("frappe.client.set_value", {
		doctype,
		name: doctype,
		fieldname: { [field]: value },
	});
}

function checkRavenCloudIcon(expected) {
	cy.get('.app-logo[app-name="raven_cloud"] img').should(($image) => {
		const image = $image[0];
		expect(image.getAttribute("src")).to.equal(expected);
		expect(image.naturalWidth).to.be.greaterThan(0);
	});
	cy.request(expected).then((response) => {
		expect(response.status).to.equal(200);
		expect(response.headers["content-type"]).to.include("image/png");
	});
}

describe("Плитка Raven Cloud на странице приложений", () => {
	let savedFavicon;
	let savedPreference;
	let restoreSettings = false;

	before(() => {
		cy.login("Administrator");
		cy.openDesk();
		singleField("Website Settings", "favicon").then((value) => {
			savedFavicon = value || "";
		});
		singleField("Raven Settings", "use_website_favicon").then((value) => {
			savedPreference = Number(value || 0);
			restoreSettings = true;
		});
	});

	beforeEach(() => {
		cy.login("Administrator");
		cy.openDesk();
	});

	after(() => {
		if (!restoreSettings) return;
		cy.login("Administrator");
		cy.openDesk();
		updateSetting("Website Settings", "favicon", savedFavicon);
		updateSetting("Raven Settings", "use_website_favicon", savedPreference);
	});

	it("отображает стандартную иконку Raven Cloud, сетку и шрифт Inter", () => {
		updateSetting("Raven Settings", "use_website_favicon", 0);
		cy.visit("/apps");
		checkRavenCloudIcon(FALLBACK_ICON);
		cy.get(".apps").should("have.css", "display", "grid");
		cy.get(".app-title").first().should("have.css", "font-family").and("include", "Inter");
		cy.get('link[rel="stylesheet"]')
			.then(($links) => [...$links].map((link) => link.getAttribute("href")))
			.then((stylesheets) => {
				const theme = stylesheets.find((url) => url.includes("/website_theme/"));
				expect(theme, "стили активной Website Theme").to.be.a("string");
				cy.request(theme).then((response) => {
					expect(response.status).to.equal(200);
					expect(response.headers["content-type"]).to.include("text/css");
				});
			});
		cy.document()
			.then((document) => document.fonts.ready)
			.then((fonts) => {
				const interLoaded = [...fonts].some(
					(font) =>
						font.family.replaceAll('"', "") === "Inter" && font.status === "loaded"
				);
				expect(interLoaded, "загруженный Inter").to.equal(true);
			});
		cy.window()
			.then((win) =>
				win.performance.getEntriesByType("resource").map((entry) => new URL(entry.name))
			)
			.then((resources) => {
				expect(
					resources.some((url) => url.pathname === INTER_CSS),
					"локальный Inter CSS"
				).to.equal(true);
				const font = resources.find(
					(url) =>
						url.pathname.startsWith("/assets/frappe/css/fonts/inter/") &&
						url.pathname.endsWith(".woff2")
				);
				expect(font, "локальный Inter WOFF2").to.exist;
				cy.request(font.href).its("status").should("eq", 200);
			});
	});

	it("показывает favicon сайта при включённой настройке Raven", () => {
		updateSetting("Website Settings", "favicon", SITE_ICON);
		updateSetting("Raven Settings", "use_website_favicon", 1);
		cy.visit("/apps");
		checkRavenCloudIcon(SITE_ICON);
	});
});
