import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getMailboxForOwner, resolveRoutingForRecipient } from "#/db/d1";
import {
	createDomain,
	deleteDomain,
	domainStatus,
	patchDomain,
	provisionDomain,
} from "#/lib/admin/domains";
import migrationInitial from "../../migrations/d1/0001_initial.sql?raw";
import migrationMailboxOwner from "../../migrations/d1/0003_mailbox_owner.sql?raw";
import { splitSqlStatements } from "../helpers/migrations";

const actor = { userId: "owner", email: "owner@example.test", owners: ["owner@example.test"] };
const denied = { userId: "other", email: "other@example.test", owners: ["owner@example.test"] };

beforeAll(async () => {
	for (const statement of splitSqlStatements(`${migrationInitial}\n${migrationMailboxOwner}`))
		await env.INDEX_DB.prepare(statement).run();
});

describe("domain admin service", () => {
	it("creates, checks, updates and disables a domain", async () => {
		const created = await createDomain(env, actor, { domain: "admin.test", zoneId: "zone" });
		expect(created.created).toBe(true);
		expect((await domainStatus(env, actor, { domain: "admin.test" }))?.domain.domain).toBe(
			"admin.test",
		);
		expect(
			(await patchDomain(env, actor, { domain: "admin.test", body: { status: "disabled" } })).domain
				?.status,
		).toBe("disabled");
		expect((await deleteDomain(env, actor, { domain: "admin.test" })).deleted).toBe("soft");
	});
	it("provisions a first mailbox that receives mail and belongs to who added it", async () => {
		await createDomain(env, actor, { domain: "first.test", zoneId: "zone" });
		// Cloudflare refuses everything: the mailbox does not depend on it.
		vi.stubGlobal("fetch", async () => Response.json({ success: false }, { status: 403 }));
		try {
			await provisionDomain({ ...env, CLOUDFLARE_API_TOKEN: "t" } as Env, actor, {
				domain: "first.test",
				body: {
					subdomain: "send",
					dmarc: { policy: "none" },
					mailbox: { address: "Hello@first.test" },
				},
			});
		} finally {
			vi.unstubAllGlobals();
		}
		const route = await resolveRoutingForRecipient(env.INDEX_DB, "hello@first.test");
		if (route.action !== "store") throw new Error(`expected store, got ${route.action}`);
		expect(await getMailboxForOwner(env.INDEX_DB, route.mailboxId, actor.email)).not.toBeNull();
	});
	it("denies a non-owner", async () => {
		await expect(domainStatus(env, denied, { domain: "admin.test" })).rejects.toMatchObject({
			status: 403,
		});
	});
	it("reports missing domains and rejects invalid input", async () => {
		await expect(domainStatus(env, actor, { domain: "missing.test" })).rejects.toMatchObject({
			code: "domain_not_found",
		});
		await expect(deleteDomain(env, actor, { domain: "missing.test" })).rejects.toMatchObject({
			code: "domain_not_found",
		});
		await expect(createDomain(env, actor, { domain: "invalid" })).rejects.toThrow();
	});
});
