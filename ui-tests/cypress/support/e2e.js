import "cypress-real-events/support";
import "./commands";

before(() => {
	const adminPassword = Cypress.env("adminPassword");
	if (!adminPassword && !Cypress.env("sid")) {
		throw new Error("CYPRESS_ADMIN_PASSWORD or CYPRESS_sid is required");
	}
	const fixturePassword = Cypress.env("uiPassword");
	if (adminPassword && fixturePassword === adminPassword) {
		throw new Error("CYPRESS_uiPassword must differ from the Administrator password");
	}
	if (!fixturePassword && !Cypress.env("sid")) {
		const bytes = globalThis.crypto.getRandomValues(new Uint8Array(20));
		Cypress.env("uiPassword", `Ui!${Cypress.Buffer.from(bytes).toString("hex")}`);
	}
});
