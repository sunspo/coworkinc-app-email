"use client";

import { useEffect, useState } from "react";
import { Button, Checkbox, confirmDestructive, Input, PageHeader, Panel, Select, Textarea } from "@mailflare/plugin-sdk/host/design-system";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";

type Batch = { id: string; kind: string; subject: string; createdAt: string };
type Draft = { id: string; kind: string; subject: string; bodyHtml: string; secondaryCopies: boolean; personIds: string[]; updatedAt: string };
type Notice = { id: string; status: "draft" | "sent"; kind: string; subject: string; bodyHtml: string; secondaryCopies?: boolean; personIds?: string[] };
type Delivery = { id: string; channel: string; destination: string; status: string };
type Person = { id: string; name: string };
type Template = { id: string; subject: string; htmlBody: string | null; textBody: string | null };

function noticeLabel(t: unknown, key: string, fallback: string) {
	const value = (t as (next: string) => string)(key);
	return !value || value === key ? fallback : value;
}

export default function NoticesPage() {
	const { t } = useLanguage();
	const [kind, setKind] = useState<"individual" | "general">("general");
	const [subject, setSubject] = useState("");
	const [bodyHtml, setBodyHtml] = useState("");
	const [secondaryCopies, setSecondaryCopies] = useState(false);
	const [personId, setPersonId] = useState("");
	const [editingId, setEditingId] = useState<string | null>(null);
	const [people, setPeople] = useState<Person[]>([]);
	const [templates, setTemplates] = useState<Template[]>([]);
	const [batches, setBatches] = useState<Batch[]>([]);
	const [drafts, setDrafts] = useState<Draft[]>([]);
	const [openBatch, setOpenBatch] = useState<string | null>(null);
	const [openNotice, setOpenNotice] = useState<Notice | null>(null);
	const [deliveries, setDeliveries] = useState<Delivery[]>([]);
	const [error, setError] = useState<string | null>(null);

	function resetForm() {
		setKind("general");
		setSubject("");
		setBodyHtml("");
		setSecondaryCopies(false);
		setPersonId("");
		setEditingId(null);
	}

	function payload() {
		return { kind, subject, bodyHtml, secondaryCopies, personIds: kind === "individual" && personId ? [personId] : undefined };
	}

	async function load() {
		const [noticeResponse, membershipResponse, templateResponse] = await Promise.all([
			authFetch("/api/notices"),
			authFetch("/api/membership"),
			authFetch("/api/templates"),
		]);
		if (noticeResponse.ok) {
			const data = (await noticeResponse.json()) as { batches?: Batch[]; drafts?: Draft[] };
			setBatches(data.batches ?? []);
			setDrafts(data.drafts ?? []);
		}
		if (membershipResponse.ok) {
			const roster = ((await membershipResponse.json()) as { roster: { people: Person[] }[] }).roster ?? [];
			setPeople(roster.flatMap((parcel) => parcel.people));
		}
		if (templateResponse.ok) setTemplates(((await templateResponse.json()) as { templates: Template[] }).templates ?? []);
	}

	useEffect(() => {
		void load();
	}, []);

	async function saveDraft() {
		setError(null);
		const response = editingId
			? await authFetch(`/api/notices/${editingId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload()) })
			: await authFetch("/api/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload(), action: "draft" }) });
		const data = await response.json().catch(() => ({})) as { error?: string };
		if (!response.ok) setError(data.error ?? noticeLabel(t, "notices.saveFailed", "Could not save the draft."));
		else {
			resetForm();
			await load();
		}
	}

	async function send(event: React.FormEvent) {
		event.preventDefault();
		setError(null);
		if (editingId) {
			const saved = await authFetch(`/api/notices/${editingId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload()) });
			const savedData = await saved.json().catch(() => ({})) as { error?: string };
			if (!saved.ok) {
				setError(savedData.error ?? noticeLabel(t, "notices.saveFailed", "Could not save the draft."));
				return;
			}
			const response = await authFetch(`/api/notices/${editingId}`, { method: "POST" });
			const data = await response.json().catch(() => ({})) as { error?: string };
			if (!response.ok) setError(data.error ?? t("notices.sendFailed"));
			else {
				resetForm();
				await load();
			}
			return;
		}
		const response = await authFetch("/api/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload()) });
		const data = await response.json().catch(() => ({})) as { error?: string };
		if (!response.ok) setError(data.error ?? t("notices.sendFailed"));
		else {
			resetForm();
			await load();
		}
	}

	async function openNoticeById(id: string) {
		setOpenBatch(id);
		const response = await authFetch(`/api/notices/${id}`);
		if (!response.ok) return;
		const data = (await response.json()) as { notice?: Notice; deliveries?: Delivery[] };
		setOpenNotice(data.notice ?? null);
		setDeliveries(data.deliveries ?? []);
	}

	async function editDraft(id: string) {
		setError(null);
		const response = await authFetch(`/api/notices/${id}`);
		const data = await response.json().catch(() => ({})) as { notice?: Notice; error?: string };
		if (!response.ok || !data.notice || data.notice.status !== "draft") {
			setError(data.error ?? noticeLabel(t, "notices.loadFailed", "Could not open the draft."));
			return;
		}
		setEditingId(data.notice.id);
		setKind(data.notice.kind === "individual" ? "individual" : "general");
		setSubject(data.notice.subject);
		setBodyHtml(data.notice.bodyHtml);
		setSecondaryCopies(Boolean(data.notice.secondaryCopies));
		setPersonId(data.notice.personIds?.[0] ?? "");
	}

	async function sendDraft(id: string) {
		setError(null);
		const response = await authFetch(`/api/notices/${id}`, { method: "POST" });
		const data = await response.json().catch(() => ({})) as { error?: string };
		if (!response.ok) setError(data.error ?? t("notices.sendFailed"));
		else {
			if (editingId === id) resetForm();
			await load();
		}
	}

	async function deleteDraft(id: string) {
		if (!await confirmDestructive(noticeLabel(t, "notices.deleteDraftConfirm", "Delete this draft notice?"))) return;
		setError(null);
		const response = await authFetch(`/api/notices/${id}`, { method: "DELETE" });
		const data = await response.json().catch(() => ({})) as { error?: string };
		if (!response.ok) setError(data.error ?? noticeLabel(t, "notices.deleteFailed", "Could not delete the draft."));
		else {
			if (editingId === id) resetForm();
			await load();
		}
	}

	return (
		<div className="flex h-full min-h-0 flex-col">
			<div className="flex min-h-[4.25rem] shrink-0 items-center border-b border-line px-5 py-3">
				<h1 className="text-xl font-normal text-fg max-md:text-lg">{t("notices.title")}</h1>
			</div>
			<div className="mx-auto w-full max-w-5xl space-y-6 overflow-y-auto px-5 py-6">
			<PageHeader title={t("notices.title")} description={t("notices.description")} className="mb-0 mt-0" />
			<Panel className="space-y-3 p-4">
				<form className="grid gap-2" onSubmit={(event) => void send(event)}>
					<Select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
						<option value="general">{t("notices.general")}</option>
						<option value="individual">{t("notices.individual")}</option>
					</Select>
					{kind === "individual" && (
						<Select value={personId} onChange={(event) => setPersonId(event.target.value)}>
							<option value="">{t("notices.chooseMember")}</option>
							{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
						</Select>
					)}
					{templates.length > 0 && (
						<Select value="" onChange={(event) => {
							const template = templates.find((row) => row.id === event.target.value);
							if (!template) return;
							setSubject(template.subject);
							setBodyHtml(template.htmlBody || template.textBody || "");
						}}>
							<option value="">{t("notices.useTemplate")}</option>
							{templates.map((template) => <option key={template.id} value={template.id}>{template.subject}</option>)}
						</Select>
					)}
					<Input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder={t("notices.subject")} />
					<Textarea value={bodyHtml} onChange={(event) => setBodyHtml(event.target.value)} placeholder={t("notices.body")} />
					<label className="flex items-center gap-2 text-sm text-fg-body">
						<Checkbox checked={secondaryCopies} onChange={(event) => setSecondaryCopies(event.target.checked)} />
						{t("notices.secondaryCopies")}
					</label>
					{error && <p className="text-sm text-danger">{error}</p>}
					<div className="flex flex-wrap gap-2">
						<Button type="button" variant="outline" onClick={() => void saveDraft()}>{noticeLabel(t, "notices.saveDraft", "Save draft")}</Button>
						<Button type="submit">{t("notices.send")}</Button>
						{editingId && <Button type="button" variant="ghost" onClick={() => resetForm()}>{t("common.cancel")}</Button>}
					</div>
				</form>
			</Panel>
			<Panel className="space-y-3 p-4">
				<p className="font-medium text-fg">{t("navigation.drafts")}</p>
				{drafts.length === 0 && <p className="text-sm text-fg-muted">{t("folder.drafts.empty")}</p>}
				{drafts.map((draft) => (
					<div key={draft.id} className="space-y-2 border-t border-line-subtle pt-3 first:border-t-0 first:pt-0">
						<p className="font-medium text-fg">{draft.subject || noticeLabel(t, "notices.untitledDraft", "Untitled draft")}</p>
						<p className="text-sm text-fg-muted">{draft.kind}</p>
						<div className="flex flex-wrap gap-2">
							<Button type="button" variant="outline" size="sm" onClick={() => void editDraft(draft.id)}>{t("common.edit")}</Button>
							<Button type="button" size="sm" onClick={() => void sendDraft(draft.id)}>{t("notices.send")}</Button>
							<Button type="button" variant="destructive" size="sm" onClick={() => void deleteDraft(draft.id)}>{t("common.delete")}</Button>
						</div>
					</div>
				))}
			</Panel>
			{batches.map((batch) => (
				<Panel key={batch.id} className="space-y-2 p-4">
					<p className="font-medium text-fg">{batch.subject}</p>
					<p className="text-sm text-fg-muted">{batch.kind}</p>
					<div className="flex flex-wrap gap-2">
						<Button type="button" variant="outline" onClick={() => void openNoticeById(batch.id)}>{noticeLabel(t, "notices.viewNotice", "View notice")}</Button>
						<Button type="button" onClick={() => void openNoticeById(batch.id)}>{t("notices.deliveryLog")}</Button>
					</div>
					{openBatch === batch.id && openNotice?.id === batch.id && (
						<div className="space-y-2">
							<p className="whitespace-pre-wrap text-sm text-fg-body">{openNotice.bodyHtml}</p>
							{deliveries.map((row) => <p key={row.id} className="text-sm text-fg-muted">{row.channel} · {row.destination} · {row.status}</p>)}
						</div>
					)}
				</Panel>
			))}
			</div>
		</div>
	);
}
