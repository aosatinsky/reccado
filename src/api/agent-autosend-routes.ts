/**
 * Settings > Agent access: which mailboxes agents may send from without an
 * approval per message.
 *
 * Owner web session only, re-read with the cookie cache off, and writes need a
 * matching Origin, like approving a send: turning this on approves every send to
 * come. Never expose it over MCP, or an agent could lift its own limit.
 */
import type { Hono } from "hono";
import { disableAgentAutosend, enableAgentAutosend, listAgentAutosend } from "../db/agent-autosend";
import { insertOpsEvent } from "../db/d1";
import { requireMailboxOwner } from "../lib/admin/access";
import { owner, sameOrigin } from "./approval-routes";
import type { AuthContext } from "./auth";
import type { ApiBindings } from "./hono";
import { agentAutosendSchema } from "./schemas";

export function registerAgentAutosendRoutes(api: Hono<ApiBindings>): void {
	api.get("/api/agent-autosend", async (c) => {
		const auth = await owner(c.req.raw, c.env);
		if (auth instanceof Response) return auth;
		return c.json({ mailboxes: await listAgentAutosend(c.env.INDEX_DB, auth.email) });
	});

	api.put("/api/agent-autosend/:mailboxId", async (c) => {
		const origin = sameOrigin(c.req.raw);
		if (origin instanceof Response) return origin;
		const auth = await owner(c.req.raw, c.env);
		if (auth instanceof Response) return auth;
		const mailboxId = c.req.param("mailboxId");
		await requireMailboxOwner(c.env, auth, mailboxId);
		const { dailyLimit } = agentAutosendSchema.parse(await c.req.json());
		await enableAgentAutosend(c.env.INDEX_DB, { mailboxId, dailyLimit, ownerEmail: auth.email });
		await record(c.env, "agent.autosend_enabled", mailboxId, auth, { dailyLimit });
		return c.json({ mailboxId, dailyLimit });
	});

	api.delete("/api/agent-autosend/:mailboxId", async (c) => {
		const origin = sameOrigin(c.req.raw);
		if (origin instanceof Response) return origin;
		const auth = await owner(c.req.raw, c.env);
		if (auth instanceof Response) return auth;
		const mailboxId = c.req.param("mailboxId");
		await requireMailboxOwner(c.env, auth, mailboxId);
		await disableAgentAutosend(c.env.INDEX_DB, mailboxId);
		await record(c.env, "agent.autosend_disabled", mailboxId, auth);
		return c.json({ mailboxId, dailyLimit: null });
	});
}

function record(
	env: Env,
	eventType: string,
	mailboxId: string,
	auth: AuthContext,
	detail: Record<string, unknown> = {},
): Promise<void> {
	return insertOpsEvent(env.INDEX_DB, {
		id: crypto.randomUUID(),
		event_type: eventType,
		severity: "info",
		subject: mailboxId,
		payload_json: JSON.stringify({ by: auth.email, surface: "web", ...detail }),
	});
}
