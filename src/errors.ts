/** A user-facing message for a caught value. Only `Error` messages are shown, never raw values. */
export function describeError(error: unknown): string {
	return error instanceof Error && error.message ? error.message : "Unexpected error.";
}
