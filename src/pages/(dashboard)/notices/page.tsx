"use client";

import { useEffect, useState } from "react";
import { Button, Checkbox, Input, PageHeader, Panel, Select, Textarea } from "@mailflare/plugin-sdk/host/design-system";
import { authFetch } from "@mailflare/plugin-sdk/host/lib/auth/client";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";

type Batch = { id: string; kind: string; subject: string; createdAt: string };
type Delivery = { id: string; channel: string; destination: string; status: string };
type Person = { id: string; name: string };
type Template = { id: string; subject: string; htmlBody: string | null; textBody: string | null };

export default function NoticesPage() {
	const { t } = useLanguage();
	const [kind, setKind] = useState<"individual" | "general">("general");
	const [subject, setSubject] = useState("");
	const [bodyHtml, setBodyHtml] = useState("");
	const [secondaryCopies, setSecondaryCopies] = useState(false);
	const [personId, setPersonId] = useState("");
	const [people, setPeople] = useState<Person[]>([]);
	const [templates, setTemplates] = useState<Template[]>([]);
	const [batches, setBatches] = useState<Batch[]>([]);
	const [openBatch, setOpenBatch] = useState<string | null>(null);
	const [deliveries, setDeliveries] = useState<Delivery[]>([]);
	const [error, setError] = useState<string | null>(null);

	async function load() {
		const [noticeResponse, membershipResponse, templateResponse] = await Promise.all([
			authFetch("/api/notices"),
			authFetch("/api/membership"),
			authFetch("/api/templates"),
		]);
		if (noticeResponse.ok) setBatches(((await noticeResponse.json()) as { batches: Batch[] }).batches ?? []);
		if (membershipResponse.ok) {
			const roster = ((await membershipResponse.json()) as { roster: { people: Person[] }[] }).roster ?? [];
			setPeople(roster.flatMap((parcel) => parcel.people));
		}
		if (templateResponse.ok) setTemplates(((await templateResponse.json()) as { templates: Template[] }).templates ?? []);
	}

	useEffect(() => {
		void Promise.all([
			authFetch("/api/notices"),
			authFetch("/api/membership"),
			authFetch("/api/templates"),
		]).then(async ([noticeResponse, membershipResponse, templateResponse]) => {
			if (noticeResponse.ok) setBatches(((await noticeResponse.json()) as { batches: Batch[] }).batches ?? []);
			if (membershipResponse.ok) {
				const roster = ((await membershipResponse.json()) as { roster: { people: Person[] }[] }).roster ?? [];
				setPeople(roster.flatMap((parcel) => parcel.people));
			}
			if (templateResponse.ok) setTemplates(((await templateResponse.json()) as { templates: Template[] }).templates ?? []);
		});
	}, []);

	async function send(event: React.FormEvent) {
		event.preventDefault();
		setError(null);
		const response = await authFetch("/api/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, subject, bodyHtml, secondaryCopies, personIds: kind === "individual" && personId ? [personId] : undefined }) });
		const data = await response.json().catch(() => ({})) as { error?: string };
		if (!response.ok) setError(data.error ?? t("notices.sendFailed"));
		else {
			setSubject("");
			setBodyHtml("");
			await load();
		}
	}

	async function showDeliveries(id: string) {
		setOpenBatch(id);
		const response = await authFetch(`/api/notices/${id}`);
		if (response.ok) setDeliveries(((await response.json()) as { deliveries: Delivery[] }).deliveries ?? []);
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
					<Button type="submit">{t("notices.send")}</Button>
				</form>
			</Panel>
			{batches.map((batch) => (
				<Panel key={batch.id} className="space-y-2 p-4">
					<p className="font-medium text-fg">{batch.subject}</p>
					<p className="text-sm text-fg-muted">{batch.kind}</p>
					<Button type="button" onClick={() => void showDeliveries(batch.id)}>{t("notices.deliveryLog")}</Button>
					{openBatch === batch.id && deliveries.map((row) => <p key={row.id} className="text-sm text-fg-muted">{row.channel} · {row.destination} · {row.status}</p>)}
				</Panel>
			))}
			</div>
		</div>
	);
}
