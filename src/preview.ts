import { Modal, Setting } from "obsidian";
import type { App } from "obsidian";
import type { SyncPreview } from "./sync.ts";

export class SyncPreviewModal extends Modal {
	private readonly preview: SyncPreview;
	private readonly finish: (confirmed: boolean) => void;
	private confirmed = false;

	constructor(app: App, preview: SyncPreview, finish: (confirmed: boolean) => void) {
		super(app);
		this.preview = preview;
		this.finish = finish;
	}

	onOpen(): void {
		const { folder, created, updated, cleared, unchanged, missingTitle, skipped } = this.preview;
		this.setTitle("Preview MDBList sync");
		this.contentEl.createEl("p", { text: `Destination: ${folder || "Vault root"}` });
		const details = this.contentEl.createEl("ul");
		details.createEl("li", { text: `New notes: ${created}` });
		details.createEl("li", { text: `Notes to update: ${updated}` });
		if (cleared > 0) details.createEl("li", { text: `No longer in selected sources: ${cleared}` });
		details.createEl("li", { text: `Unchanged: ${unchanged}` });
		details.createEl("li", { text: `Skipped: ${missingTitle + skipped}` });

		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((button) => button.setButtonText(created + updated + cleared > 0 ? "Apply changes" : "Done").setCta().onClick(() => {
				this.confirmed = true;
				this.close();
			}));
	}

	onClose(): void {
		this.contentEl.empty();
		this.finish(this.confirmed);
	}
}
