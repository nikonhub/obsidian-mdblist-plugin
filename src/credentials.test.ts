import assert from "node:assert/strict";
import test from "node:test";
import { migrateLegacyKey } from "./credentials.ts";

test("migrates a legacy key without overwriting another secret and can retry safely", () => {
	const secrets = new Map([["mdblist-sync-key", "another key"]]);
	const storage = {
		getSecret: (id: string) => secrets.get(id) ?? null,
		setSecret: (id: string, value: string) => { secrets.set(id, value); },
	};

	assert.equal(migrateLegacyKey(storage, "", " old key "), "mdblist-sync-key-2");
	assert.equal(migrateLegacyKey(storage, "", "old key"), "mdblist-sync-key-2");
	assert.equal(migrateLegacyKey(storage, "user-selected", "old key"), "user-selected");
	assert.equal(migrateLegacyKey(storage, "", undefined), "");
	assert.deepEqual([...secrets], [["mdblist-sync-key", "another key"], ["mdblist-sync-key-2", "old key"]]);
});
