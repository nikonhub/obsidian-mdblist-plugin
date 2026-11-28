import { Notice, Plugin, requestUrl } from "obsidian";
import { MdblistApi } from "./api.ts";
import { migrateLegacyKey } from "./credentials.ts";
import { describeError } from "./errors.ts";
import { SyncPreviewModal } from "./preview.ts";
import { DEFAULT_SETTINGS, MdblistSettingTab } from "./settings.ts";
import type { MdblistSettings } from "./settings.ts";
import { runSync, summarize } from "./sync.ts";

export default class MdblistSyncPlugin extends Plugin {
	settings: MdblistSettings = DEFAULT_SETTINGS;
	private syncController?: AbortController;
	private preview?: SyncPreviewModal;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addCommand({
			id: "sync",
			name: "Sync",
			callback: () => void this.sync(),
		});
		this.addRibbonIcon("film", "Sync MDBList", () => void this.sync());
		const settingsTab = new MdblistSettingTab(this.app, this);
		this.addSettingTab(settingsTab);
		this.register(() => settingsTab.hide());
	}

	onunload(): void {
		this.syncController?.abort();
		this.preview?.close();
	}

	private getApiKey(): string {
		const { secretId } = this.settings;
		const key = secretId && this.app.secretStorage.getSecret(secretId)?.trim();
		if (!key) throw new Error("Choose an MDBList API key in the plugin settings first.");
		return key;
	}

	createApi(signal?: AbortSignal): MdblistApi {
		return new MdblistApi(this.getApiKey(), (request) => {
			signal?.throwIfAborted();
			return requestUrl(request);
		});
	}

	async sync(): Promise<void> {
		if (this.syncController) {
			new Notice("MDBList: a sync is already running.");
			return;
		}
		const controller = new AbortController();
		this.syncController = controller;
		try {
			const result = await runSync(this.app, this.settings, {
				api: this.createApi(controller.signal),
				signal: controller.signal,
				confirm: (preview) => new Promise((resolve) => {
					this.preview = new SyncPreviewModal(this.app, preview, (confirmed) => {
						this.preview = undefined;
						resolve(confirmed);
					});
					this.preview.open();
				}),
			});
			if (!result || controller.signal.aborted) return;
			const summary = summarize(result);
			this.settings.lastSync = { at: Date.now(), summary };
			await this.saveSettings();
			if (!controller.signal.aborted) new Notice(`MDBList: sync done. ${summary}.`);
		} catch (error) {
			if (!controller.signal.aborted) {
				new Notice(`MDBList: sync failed. ${describeError(error)}`, 10000);
			}
		} finally {
			this.syncController = undefined;
		}
	}

	async loadSettings(): Promise<void> {
		const stored = (await this.loadData()) as (Partial<MdblistSettings> & {
			apiKey?: unknown;
			removedItems?: unknown;
		}) | null;
		const { apiKey, removedItems, ...settings } = stored ?? {};
		this.settings = {
			...DEFAULT_SETTINGS,
			...settings,
			// Fresh copies so the defaults are never shared, and a broken value cannot crash `.includes`.
			excludedListIds: Array.isArray(settings.excludedListIds) ? [...settings.excludedListIds] : [],
			knownLists: Array.isArray(settings.knownLists) ? [...settings.knownLists] : [],
		};
		this.settings.secretId = migrateLegacyKey(this.app.secretStorage, this.settings.secretId, apiKey);
		if (apiKey !== undefined || removedItems !== undefined) await this.saveSettings();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
