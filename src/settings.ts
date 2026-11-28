import { AbstractInputSuggest, Notice, PluginSettingTab, SecretComponent, Setting } from "obsidian";
import type { App, TFolder } from "obsidian";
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

class FolderSuggest extends AbstractInputSuggest<TFolder> {
	constructor(app: App, private readonly inputEl: HTMLInputElement) {
		super(app, inputEl);
	}

	getSuggestions(query: string): TFolder[] {
		const needle = query.toLowerCase();
		return this.app.vault
			.getAllFolders()
			.filter((folder) => folder.path.toLowerCase().includes(needle))
			.slice(0, 50);
	}

	renderSuggestion(folder: TFolder, el: HTMLElement): void {
		el.setText(folder.path);
	}

	selectSuggestion(folder: TFolder): void {
		this.setValue(folder.path);
		this.inputEl.trigger("input");
		this.close();
	}
}

export class MdblistSettingTab extends PluginSettingTab {
	private folderSuggest?: FolderSuggest;
	private visible = false;
	constructor(app: App, private readonly plugin: MdblistSyncPlugin) {
		super(app, plugin);
	}

	hide(): void {
		this.visible = false;
		this.folderSuggest?.close();
		this.folderSuggest = undefined;
	}

	display(): void {
		this.folderSuggest?.close();
		this.visible = true;
		const { containerEl } = this;
		const { settings } = this.plugin;
		containerEl.empty();

		new Setting(containerEl)
			.setName("API key")
			.setDesc(
				createFragment((frag) => {
					frag.appendText("Select or add a secret using the key from ");
					frag.createEl("a", { text: "mdblist.com/preferences", href: "https://mdblist.com/preferences/" });
					frag.appendText(".");
				}),
			)
			.addComponent((el) => new SecretComponent(this.app, el)
				.setValue(settings.secretId)
				.onChange(async (value) => {
					settings.secretId = value ?? "";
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

		new Setting(containerEl)
			.setName("Sync folder")
			.setDesc("Notes are created here. The folder is created if it does not exist.")
			.addText((text) => {
				this.folderSuggest = new FolderSuggest(this.app, text.inputEl);
				text.setPlaceholder("MDBList")
					.setValue(settings.folder)
					.onChange(async (value) => {
						settings.folder = value;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName("Sync now")
			.setDesc(
				settings.lastSync
					? `Last sync: ${new Date(settings.lastSync.at).toLocaleString()} (${settings.lastSync.summary})`
					: "Never synced. Syncing is manual: use this button, the ribbon icon or the command.",
			)
			.addButton((button) =>
				button
					.setButtonText("Sync")
					.setCta()
					.onClick(async () => {
						await this.plugin.sync();
						if (this.visible) this.display();
					}),
			);

		new Setting(containerEl).setName("What to sync").setHeading();

		this.addToggle("Watchlist", "Adds a `watchlist` property.", "syncWatchlist");
		this.addToggle("My lists", "Adds a `lists` property with the names of the lists containing the title.", "syncLists", true);

		if (settings.syncLists) {
			new Setting(containerEl)
				.setName("Lists")
				.setDesc(
					settings.knownLists.length > 0
						? "Untick the lists you do not want. New lists are synced by default."
						: "All your lists are synced. Load them to pick which ones.",
				)
				.addButton((button) =>
					button.setButtonText(settings.knownLists.length > 0 ? "Reload" : "Load lists").onClick(async () => {
						try {
							const lists = await this.plugin.createApi().getLists();
							settings.knownLists = lists.map(({ id, name }) => ({ id, name }));
							await this.plugin.saveSettings();
							if (this.visible) this.display();
						} catch (error) {
							new Notice(`MDBList: ${describeError(error)}`);
						}
					}),
				);

			for (const list of settings.knownLists) {
				new Setting(containerEl)
					.setName(list.name)
					.setClass("mdblist-sync-list")
					.addToggle((toggle) =>
						toggle.setValue(!settings.excludedListIds.includes(list.id)).onChange(async (enabled) => {
							const excluded = new Set(settings.excludedListIds);
							if (enabled) excluded.delete(list.id);
							else excluded.add(list.id);
							settings.excludedListIds = [...excluded];
							await this.plugin.saveSettings();
						}),
					);
			}
		}

		this.addToggle("Watched history", "Adds `watched` and `watched_at` properties. Movies and shows only.", "syncWatched");
		this.addToggle("Ratings", "Adds `rating` and `rated_at` properties.", "syncRatings");

		new Setting(containerEl).setName("Notes").setHeading();

		this.addToggle("Separate movies and shows", "Create notes in Movies and Shows subfolders.", "organizeByType");

		const fileNameHelp = "Use {{title}}, {{year}}, {{type}}, or {{imdb}}. Chain Liquid filters as in {{title | slugify | truncate: 80}}. Applies to new notes.";
		const fileName = new Setting(containerEl)
			.setName("File name")
			.setDesc(fileNameHelp)
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.fileNameTemplate)
					.setValue(settings.fileNameTemplate)
					.onChange(async (value) => {
						const template = value.trim() || DEFAULT_SETTINGS.fileNameTemplate;
						try {
							compileFileName(template);
						} catch (error) {
							// Keep the last valid template saved until this one parses.
							fileName.setDesc(`Invalid template: ${describeError(error)}`);
							fileName.descEl.addClass("mod-warning");
							return;
						}
						fileName.setDesc(fileNameHelp);
						fileName.descEl.removeClass("mod-warning");
						settings.fileNameTemplate = template;
						await this.plugin.saveSettings();
					}),
			);

		this.addToggle("Poster, genres and description", "Fetch extra metadata for watchlist and list items.", "extraMetadata");

		new Setting(containerEl)
			.setName("Language")
			.setDesc("Language code for titles and descriptions, like fr or pt-BR. Leave empty for English.")
			.addText((text) =>
				text.setValue(settings.language).onChange(async (value) => {
					settings.language = value.trim();
					await this.plugin.saveSettings();
				}),
			);

	}

	private addToggle(
		name: string,
		desc: string,
		key: "syncWatchlist" | "syncLists" | "syncWatched" | "syncRatings" | "organizeByType" | "extraMetadata",
		redraw = false,
	): void {
		new Setting(this.containerEl)
			.setName(name)
			.setDesc(withCode(desc))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings[key]).onChange(async (value) => {
					this.plugin.settings[key] = value;
					await this.plugin.saveSettings();
					if (redraw && this.visible) this.display();
				}),
			);
	}
}
