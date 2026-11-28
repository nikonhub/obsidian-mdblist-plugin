import type { SecretStorage } from "obsidian";

const LEGACY_SECRET_ID = "mdblist-sync-key";

export function migrateLegacyKey(
	storage: Pick<SecretStorage, "getSecret" | "setSecret">,
	secretId: string,
	legacyKey: unknown,
): string {
	if (secretId || typeof legacyKey !== "string" || !legacyKey.trim()) return secretId;
	const key = legacyKey.trim();

	for (let index = 1; ; index++) {
		const id = index === 1 ? LEGACY_SECRET_ID : `${LEGACY_SECRET_ID}-${index}`;
		const stored = storage.getSecret(id);
		if (stored === key) return id;
		if (stored === null) {
			storage.setSecret(id, key);
			return id;
		}
	}
}
