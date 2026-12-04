// The triggers open their dialog through invoker commands (`commandfor` /
// `command="show-modal"`) and close it through `closedby="any"`; this fills in
// both where the browser lacks them. One delegated listener serves every
// diagram, including ones mounted after a view transition.

declare global {
	interface Window {
		__likec4Dialogs?: true;
	}
}

export function enableDialogs(): void {
	if (window.__likec4Dialogs) return;
	window.__likec4Dialogs = true;

	const invokers = 'command' in HTMLButtonElement.prototype;
	const closedBy = 'closedBy' in HTMLDialogElement.prototype;

	if (invokers && closedBy) return;

	document.addEventListener('click', (event) => {
		const target = event.target instanceof Element ? event.target : null;

		if (!invokers) {
			const opener = target?.closest<HTMLButtonElement>('[data-likec4-open]');
			const id = opener?.getAttribute('commandfor');
			const dialog = id ? document.getElementById(id) : null;

			if (dialog instanceof HTMLDialogElement) {
				dialog.showModal();

				return;
			}
		}

		// A click on the backdrop targets the dialog itself, outside its box.
		if (!closedBy && target instanceof HTMLDialogElement && target.open && target.matches('.likec4-dialog')) {
			const box = target.getBoundingClientRect();
			const inside =
				event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;

			if (!inside) target.close();
		}
	});
}
