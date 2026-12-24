"use client";

import clsx from "clsx";
import { createContext, useContext, type ReactNode } from "react";
import { MoreVerticalOutline } from "@mailflare/plugin-sdk/host/components/icons";
import { useLanguage } from "@mailflare/plugin-sdk/host/components/language-provider";
import { Tooltip } from "@mailflare/plugin-sdk/host/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger, Preview, ToolbarButton } from "@mailflare/plugin-sdk/host/design-system";
import { useReadingLayout } from "@mailflare/plugin-sdk/host/components/messages/use-two-column-reading";

/** What the reader's header shows after its last button. Null keeps it in the list's header. */
export const ReaderHeaderEndContext = createContext<ReactNode>(null);

export function useReaderHeaderEnd() {
	return useContext(ReaderHeaderEndContext);
}

export function ReadingLayoutMenu() {
	const { t } = useLanguage();
	const [readingLayout, setReadingLayout] = useReadingLayout();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<ToolbarButton label={t("common.quickSettings")} icon={<MoreVerticalOutline size={16} weight="fill" />} />
			</DropdownMenuTrigger>
			<DropdownMenuContent variant="raised" align="end">
				<DropdownMenuLabel>{t("settings.reading.title")}</DropdownMenuLabel>
				<div className="flex gap-1">
					{(["rows", "columns", "split"] as const).map((layout) => {
						const current = readingLayout === layout;
						return (
							<Tooltip key={layout} label={t(`settings.reading.${layout}`)}>
								<DropdownMenuItem onSelect={() => setReadingLayout(layout)} aria-label={t(`settings.reading.${layout}`)} aria-current={current} className="p-1">
									<span aria-hidden="true" className={clsx("block h-12 w-18 overflow-hidden rounded-lg border-2", current ? "border-accent" : "border-transparent")}>
										<Preview layout={layout} />
									</span>
								</DropdownMenuItem>
							</Tooltip>
						);
					})}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
