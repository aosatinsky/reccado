import { Loader2 } from "lucide-react";
import { type FormEvent, type ReactElement, useId, useState } from "react";
import { ConfirmStrip, plural, SettingsCard } from "#/components/settings/parts/SettingsParts";
import { Button } from "#/components/ui/Button";
import { CenteredSpinner, ErrorState } from "#/components/ui/Feedback";
import { controlClassName } from "#/components/ui/Field";
import { StatusDot } from "#/components/ui/StatusDot";
import type { AgentAutosend } from "#/db/agent-autosend";
import { useAsyncResource, useMailboxes } from "#/lib/use-mail";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 1000;

async function fetchAutosend(): Promise<AgentAutosend[]> {
	const res = await fetch("/api/agent-autosend");
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return ((await res.json()) as { mailboxes: AgentAutosend[] }).mailboxes;
}

function MailboxRow({
	row,
	address,
	onChanged,
}: {
	row: AgentAutosend;
	address: string;
	onChanged: () => void;
}): ReactElement {
	const limitId = useId();
	const [editing, setEditing] = useState(false);
	const [limit, setLimit] = useState(String(row.daily_limit ?? DEFAULT_LIMIT));
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const on = row.daily_limit !== null;

	async function send(init: RequestInit) {
		setBusy(true);
		setError(null);
		try {
			const res = await fetch(`/api/agent-autosend/${encodeURIComponent(row.mailbox_id)}`, init);
			if (!res.ok) {
				setError(`Could not change ${address} (HTTP ${res.status}).`);
				return;
			}
			setEditing(false);
			onChanged();
		} catch {
			setError("The request never reached the server.");
		} finally {
			setBusy(false);
		}
	}

	function save(event: FormEvent) {
		event.preventDefault();
		void send({
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ dailyLimit: Number(limit) }),
		});
	}

	return (
		<li className="flex flex-col border-t border-border-card">
			<div className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-2 px-5 py-2.5">
				<div className="flex min-w-0 flex-1 basis-52 flex-col">
					<span className="truncate text-body font-medium text-text">{address}</span>
					<span className="flex items-center gap-1.75 text-label text-text-muted">
						<StatusDot tone={on ? "approval" : "muted"} size={6} />
						{on
							? `Sends alone · ${row.sent_today} of ${plural(row.daily_limit!, "message")} in 24 hours`
							: "Asks you each time"}
					</span>
				</div>
				{editing ? null : (
					<div className="flex shrink-0 items-center gap-1.5">
						<Button
							size="sm"
							variant={on ? "ghost" : "secondary"}
							aria-label={
								on ? `Change the limit of ${address}` : `Allow automatic sending from ${address}`
							}
							onClick={() => {
								setLimit(String(row.daily_limit ?? DEFAULT_LIMIT));
								setError(null);
								setEditing(true);
							}}
						>
							{on ? "Change limit" : "Allow"}
						</Button>
						{on ? (
							<Button
								size="sm"
								disabled={busy}
								aria-label={`Turn off automatic sending from ${address}`}
								onClick={() => void send({ method: "DELETE" })}
							>
								{busy ? <Loader2 className="animate-spin" /> : null}
								Turn off
							</Button>
						) : null}
					</div>
				)}
			</div>
			{editing ? (
				<form onSubmit={save} aria-label={`Automatic sending from ${address}`}>
					<ConfirmStrip
						actions={
							<>
								<Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>
									Cancel
								</Button>
								<Button type="submit" size="sm" variant="primary" disabled={busy}>
									{busy ? <Loader2 className="animate-spin" /> : null}
									{on ? "Save limit" : "Allow sending"}
								</Button>
							</>
						}
					>
						<label htmlFor={limitId} className="flex flex-wrap items-center gap-2">
							Up to
							<input
								id={limitId}
								type="number"
								inputMode="numeric"
								required
								min={1}
								max={MAX_LIMIT}
								step={1}
								value={limit}
								onChange={(event) => setLimit(event.target.value)}
								className={controlClassName("h-8 w-22 px-2.5 text-label")}
							/>
							messages in 24 hours. Past that, it asks you again.
						</label>
					</ConfirmStrip>
				</form>
			) : null}
			{error ? (
				<p role="alert" className="m-0 px-5 pb-2.5 text-label text-danger">
					{error}
				</p>
			) : null}
		</li>
	);
}

/** Which mailboxes agents may send from without an approval per message. */
export function AutosendCard(): ReactElement {
	const rows = useAsyncResource<AgentAutosend[]>(fetchAutosend, [], []);
	const mailboxes = useMailboxes();
	const addressOf = (id: string) =>
		mailboxes.data.find((m) => m.mailbox_id === id)?.primary_address ?? id;
	return (
		<SettingsCard aria-labelledby="autosend-title">
			<div className="flex flex-col gap-1.5 px-5 pt-4 pb-3.5">
				<h2
					id="autosend-title"
					className="m-0 text-sender font-medium tracking-[-0.01em] text-text"
				>
					Send without asking
				</h2>
				<p className="m-0 text-label text-text-muted">
					For the mailboxes you allow, an agent with permission to send does it on its own. Anyone
					can write to a mailbox, and a message can try to trick the agent into sending something
					you would not, including what it can read in your other mailboxes. Allow it where that
					risk is worth it, and keep the limit close to what you need.
				</p>
			</div>
			{rows.loading && rows.data.length === 0 ? (
				<CenteredSpinner label="Loading mailboxes…" />
			) : rows.error && rows.data.length === 0 ? (
				<ErrorState
					message={`Could not load this setting (${rows.error}).`}
					onRetry={rows.refetch}
				/>
			) : rows.data.length === 0 ? (
				<p className="m-0 border-t border-border-card px-5 py-3.5 text-label text-text-muted">
					You have no mailboxes of your own yet.
				</p>
			) : (
				<ul className="m-0 list-none p-0">
					{rows.data.map((row) => (
						<MailboxRow
							key={row.mailbox_id}
							row={row}
							address={addressOf(row.mailbox_id)}
							onChanged={rows.refetch}
						/>
					))}
				</ul>
			)}
		</SettingsCard>
	);
}
