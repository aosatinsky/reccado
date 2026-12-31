import { useAsyncResource } from "./use-mail";

type OAuthClient = { authorized: boolean; granted_scopes: string[] };

export type AgentStatus =
	/** At least one authorized MCP client. */
	| {
			state: "connected";
			clients: number;
			canRead: boolean;
			canDraft: boolean;
			/** May send from at least one mailbox without asking (src/db/agent-autosend.ts). */
			sendsAlone: boolean;
	  }
	/** The owner has no authorized MCP client. */
	| { state: "none" }
	/** Not known (loading, not the MCP owner, endpoint failed) — render nothing. */
	| { state: "unknown" };

async function fetchAgentStatus(): Promise<AgentStatus> {
	const res = await fetch("/api/oauth-clients");
	if (!res.ok) return { state: "unknown" };
	const data = (await res.json()) as { clients?: OAuthClient[] };
	const authorized = (data.clients ?? []).filter((c) => c.authorized);
	if (authorized.length === 0) return { state: "none" };
	const scopes = new Set(authorized.flatMap((c) => c.granted_scopes));
	const autosend = await fetch("/api/agent-autosend");
	// Unknown is not "never": say nothing rather than promise it.
	if (!autosend.ok) return { state: "unknown" };
	const { mailboxes } = (await autosend.json()) as {
		mailboxes: Array<{ daily_limit: number | null }>;
	};
	return {
		state: "connected",
		clients: authorized.length,
		canRead: scopes.has("mail:read"),
		canDraft: scopes.has("mail:draft"),
		sendsAlone: scopes.has("mail:send") && mailboxes.some((m) => m.daily_limit !== null),
	};
}

/**
 * Whether an agent (an authorized MCP client) is connected, from
 * GET /api/oauth-clients, and whether the owner lets it send without asking.
 */
export function useAgentStatus(): AgentStatus {
	const { data } = useAsyncResource<AgentStatus>(
		() => fetchAgentStatus().catch((): AgentStatus => ({ state: "unknown" })),
		{ state: "unknown" },
		[],
	);
	return data;
}
