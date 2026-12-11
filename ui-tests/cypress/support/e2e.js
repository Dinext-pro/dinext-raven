import "cypress-real-events/support";
import "./commands";

before(() => {
	const adminPassword = Cypress.env("adminPassword");
	if (!adminPassword && !Cypress.env("sid")) {
		throw new Error("CYPRESS_ADMIN_PASSWORD or CYPRESS_sid is required");
	}
	if (!Cypress.env("uiPassword") && adminPassword) {
		Cypress.env("uiPassword", `${adminPassword}-ui`);
	}
});
