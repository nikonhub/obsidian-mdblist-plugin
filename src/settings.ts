import { Notice, PluginSettingTab, SecretComponent } from "obsidian";
import type { App, Setting, SettingDefinitionControl, SettingDefinitionItem } from "obsidian";
import { describeError } from "./errors.ts";
import { compileFileName } from "./filename.ts";
import type MdblistSyncPlugin from "./main.ts";

export interface MdblistSettings {
	secretId: string;
	folder: string;
	syncWatchlist: boolean;
	syncLists: boolean;
	excludedListIds: number[];
	knownLists: { id: number; name: string }[];
	syncWatched: boolean;
	syncRatings: boolean;
	organizeByType: boolean;
	fileNameTemplate: string;
	extraMetadata: boolean;
	language: string;
	lastSync: { at: number; summary: string } | null;
}

export const DEFAULT_SETTINGS: MdblistSettings = {
	secretId: "",
	folder: "MDBList",
	syncWatchlist: true,
	syncLists: true,
	excludedListIds: [],
	knownLists: [],
	syncWatched: false,
	syncRatings: false,
	organizeByType: true,
	fileNameTemplate: "{{title}} ({{year}})",
	extraMetadata: true,
	language: "",
	lastSync: null,
};

/** Renders `name` spans in a setting description as inline code. */
function withCode(text: string): DocumentFragment {
	return createFragment((frag) => {
		text.split("`").forEach((part, index) => {
			if (index % 2 === 1) frag.createEl("code", { text: part });
			else if (part) frag.appendText(part);
		});
	});
}

type ToggleKey = "syncWatchlist" | "syncLists" | "syncWatched" | "syncRatings" | "organizeByType" | "extraMetadata";

const FILE_NAME_HELP =
	"Use `{{title}}`, `{{year}}`, `{{type}}`, or `{{imdb}}`. Chain Liquid filters as in `{{title | slugify | truncate: 80}}`. Applies to new notes.";

export class MdblistSettingTab extends PluginSettingTab {
	private readonly plugin: MdblistSyncPlugin;

	constructor(app: App, plugin: MdblistSyncPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as keyof MdblistSettings];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const { settings } = this.plugin;
		if (key === "fileNameTemplate" && typeof value === "string") value = value.trim() || DEFAULT_SETTINGS.fileNameTemplate;
		if (key === "language" && typeof value === "string") value = value.trim();
		Object.assign(settings, { [key]: value });
		await this.plugin.saveSettings();
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const { settings } = this.plugin;
		const listsVisible = (): boolean => this.plugin.settings.syncLists;

		return [
			{
				name: "API key",
				desc: createFragment((frag) => {
					frag.appendText("Select or add a secret using the key from ");
					frag.createEl("a", { text: "mdblist.com/preferences", href: "https://mdblist.com/preferences/" });
					frag.appendText(".");
				}),
				aliases: ["mdblist", "token"],
				render: (setting) => {
					setting
						.addComponent((el) => new SecretComponent(this.app, el)
							.setValue(this.plugin.settings.secretId)
							.onChange(async (value) => {
								this.plugin.settings.secretId = value ?? "";
								await this.plugin.saveSettings();
							}))
						.addButton((button) =>
							button.setButtonText("Test").onClick(async () => {
								button.setDisabled(true);
								try {
									const user = await this.plugin.createApi().getUser();
									const quota =
										user.api_requests !== undefined && user.api_requests_count !== undefined
											? ` (${user.api_requests_count}/${user.api_requests} requests used today)`
											: "";
									new Notice(`MDBList: connected as ${user.username ?? user.name ?? "unknown"}${quota}`);
								} catch (error) {
									new Notice(`MDBList: ${describeError(error)}`);
								} finally {
									button.setDisabled(false);
								}
							}),
						);
				},
			},
			{
				name: "Sync folder",
				desc: "Notes are created here. The folder is created if it does not exist.",
				control: { type: "folder", key: "folder", placeholder: "MDBList", includeRoot: true },
			},
			{
				name: "Sync now",
				desc: settings.lastSync
					? `Last sync: ${new Date(settings.lastSync.at).toLocaleString()} (${settings.lastSync.summary})`
					: "Never synced. Syncing is manual: use this button, the ribbon icon or the command.",
				render: (setting) => {
					setting.addButton((button) =>
						button
							.setButtonText("Sync")
							.setCta()
							.onClick(async () => {
								await this.plugin.sync();
								// Refreshes the "Last sync" description.
								this.update();
							}),
					);
				},
			},
			{
				type: "group",
				heading: "What to sync",
				items: [
					toggle("Watchlist", "Adds a `watchlist` property.", "syncWatchlist"),
					toggle("My lists", "Adds a `lists` property with the names of the lists containing the title.", "syncLists"),
					{
						name: "Lists",
						desc: settings.knownLists.length > 0
							? "Untick the lists you do not want. New lists are synced by default."
							: "All your lists are synced. Load them to pick which ones.",
						visible: listsVisible,
						render: (setting) => {
							setting.addButton((button) =>
								button.setButtonText(settings.knownLists.length > 0 ? "Reload" : "Load lists").onClick(async () => {
									button.setDisabled(true);
									try {
										const lists = await this.plugin.createApi().getLists();
										this.plugin.settings.knownLists = lists.map(({ id, name }) => ({ id, name }));
										await this.plugin.saveSettings();
										// The list rows come from the definitions, so rebuild them.
										this.update();
									} catch (error) {
										new Notice(`MDBList: ${describeError(error)}`);
									} finally {
										button.setDisabled(false);
									}
								}),
							);
						},
					},
					...settings.knownLists.map((list) => ({
						name: list.name,
						visible: listsVisible,
						render: (setting: Setting) => {
							setting.setClass("mdblist-sync-list").addToggle((toggle) =>
								toggle.setValue(!this.plugin.settings.excludedListIds.includes(list.id)).onChange(async (enabled) => {
									const excluded = new Set(this.plugin.settings.excludedListIds);
									if (enabled) excluded.delete(list.id);
									else excluded.add(list.id);
									this.plugin.settings.excludedListIds = [...excluded];
									await this.plugin.saveSettings();
								}),
							);
						},
					})),
					toggle("Watched history", "Adds `watched` and `watched_at` properties. Movies and shows only.", "syncWatched"),
					toggle("Ratings", "Adds `rating` and `rated_at` properties.", "syncRatings"),
				],
			},
			{
				type: "group",
				heading: "Notes",
				items: [
					toggle("Separate movies and shows", "Create notes in Movies and Shows subfolders.", "organizeByType"),
					{
						name: "File name",
						desc: withCode(FILE_NAME_HELP),
						aliases: ["template", "filename"],
						control: {
							type: "text",
							key: "fileNameTemplate",
							placeholder: DEFAULT_SETTINGS.fileNameTemplate,
							// An invalid template is not saved, so the last valid one keeps working.
							validate: (value) => {
								try {
									compileFileName(value.trim() || DEFAULT_SETTINGS.fileNameTemplate);
								} catch (error) {
									return `Invalid template: ${describeError(error)}`;
								}
							},
						},
					},
					toggle("Poster, genres and description", "Fetch extra metadata for watchlist and list items.", "extraMetadata"),
					{
						name: "Language",
						desc: "Language code for titles and descriptions, like fr or pt-BR. Leave empty for English.",
						control: { type: "text", key: "language" },
					},
				],
			},
		];
	}
}

function toggle(name: string, desc: string, key: ToggleKey): SettingDefinitionControl {
	return { name, desc: withCode(desc), control: { type: "toggle", key } };
}
