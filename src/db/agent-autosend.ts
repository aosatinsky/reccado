/**
 * The owner's standing permission for agents to send from a mailbox without an
 * approval per message (migrations/d1/0037). See src/mcp/send-tool.ts for how it
 * is used: the approval still exists, frozen to the exact payload and single use;
 * what changes is that nobody has to click it.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export type AgentAutosend = {
	mailbox_id: string;
	/** Null when off: every send waits for approval. */
	daily_limit: number | null;
	enabled_at: string | null;
	/** Automatic sends in the last 24 hours. */
	sent_today: number;
};

/** Every active mailbox this owner has, with its permission. Another owner's never counts. */
export async function listAgentAutosend(
	db: D1Database,
	ownerEmail: string,
): Promise<AgentAutosend[]> {
	const result = await db
		.prepare(
			`SELECT m.mailbox_id, p.daily_limit, p.enabled_at,
         (SELECT COUNT(*) FROM approvals a
          WHERE a.mailbox_id = m.mailbox_id AND a.approved_via = 'auto' AND a.created_at > ?2) AS sent_today
       FROM mailboxes m
       LEFT JOIN agent_autosend p ON p.mailbox_id = m.mailbox_id AND p.enabled_by = m.owner_email
       WHERE m.owner_email = ?1 AND m.status = 'active'
       ORDER BY m.primary_address`,
		)
		.bind(ownerEmail.trim().toLowerCase(), new Date(Date.now() - DAY_MS).toISOString())
		.all<AgentAutosend>();
	return result.results;
}

export async function enableAgentAutosend(
	db: D1Database,
	input: { mailboxId: string; dailyLimit: number; ownerEmail: string },
): Promise<void> {
	await db
		.prepare(
			`INSERT INTO agent_autosend (mailbox_id, daily_limit, enabled_by, enabled_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(mailbox_id) DO UPDATE SET
         daily_limit = excluded.daily_limit, enabled_by = excluded.enabled_by, enabled_at = excluded.enabled_at`,
		)
		.bind(
			input.mailboxId,
			input.dailyLimit,
			input.ownerEmail.trim().toLowerCase(),
			new Date().toISOString(),
		)
		.run();
}

export async function disableAgentAutosend(db: D1Database, mailboxId: string): Promise<void> {
	await db.prepare(`DELETE FROM agent_autosend WHERE mailbox_id = ?`).bind(mailboxId).run();
}

export type AutosendClaim = "claimed" | "off" | "limit_reached";

/**
 * Marks a pending send request as covered by the permission, if there is one and
 * today's limit has room.
 *
 * The count and the mark are one statement, so two sends racing for the last
 * place cannot both take it. Anything that goes wrong (the table is not there
 * yet, D1 fails) reads as "off": the send waits for a person.
 */
export async function claimAgentAutosend(
	db: D1Database,
	input: { intentId: string; mailboxId: string; ownerEmail: string },
): Promise<AutosendClaim> {
	try {
		const policy = await db
			.prepare(
				`SELECT p.daily_limit FROM agent_autosend p
         JOIN mailboxes m ON m.mailbox_id = p.mailbox_id
         WHERE p.mailbox_id = ? AND p.enabled_by = ? AND m.owner_email = p.enabled_by AND m.status = 'active'`,
			)
			.bind(input.mailboxId, input.ownerEmail.trim().toLowerCase())
			.first<{ daily_limit: number }>();
		if (!policy) return "off";
		const claimed = await db
			.prepare(
				`UPDATE approvals SET approved_via = 'auto'
         WHERE token = ?1 AND kind = 'send' AND origin = 'mcp' AND mailbox_id = ?2
           AND consumed_at IS NULL AND decision IS NULL
           AND (approved_via = 'auto' OR (
             SELECT COUNT(*) FROM approvals a
             WHERE a.mailbox_id = ?2 AND a.approved_via = 'auto' AND a.created_at > ?3
           ) < ?4)`,
			)
			.bind(
				input.intentId,
				input.mailboxId,
				new Date(Date.now() - DAY_MS).toISOString(),
				policy.daily_limit,
			)
			.run();
		return (claimed.meta?.changes ?? 0) > 0 ? "claimed" : "limit_reached";
	} catch (error) {
		console.warn("agent_autosend.unreadable", error instanceof Error ? error.message : error);
		return "off";
	}
}
