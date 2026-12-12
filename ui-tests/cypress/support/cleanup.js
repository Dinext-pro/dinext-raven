export function createCleanup() {
	const failures = [];

	function request(method, args) {
		return cy.call(method, args, { failOnStatusCode: false }).then(({ status, body }) => {
			if (status >= 200 && status < 300) return body.message;
			if (
				method === "frappe.client.delete" &&
				status === 404 &&
				body?.exc_type === "DoesNotExistError"
			) {
				return;
			}
			const target = args.doctype ? ` for ${args.doctype}` : "";
			failures.push(`${method}${target} returned HTTP ${status}`);
		});
	}

	return {
		request,
		names(doctype, filters) {
			return request("frappe.client.get_list", { doctype, filters, fields: ["name"] }).then(
				(rows) => (rows || []).map(({ name }) => name)
			);
		},
		remove(doctype, names) {
			for (const name of names) request("frappe.client.delete", { doctype, name });
		},
		check() {
			cy.then(() => {
				if (failures.length) throw new Error(failures.join("\n"));
			});
		},
	};
}
