// A settings checkbox whose value lives on the server. The browser has flipped the box before the
// handler runs, and a refused save leaves the setting where it was — so Vue has nothing to patch and
// the box would go on showing a value that was never stored.
export async function saveSwitch(e: Event, save: (on: boolean) => Promise<boolean>, setting: { readonly value: boolean }): Promise<void> {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  if (!(await save(input.checked))) input.checked = setting.value;
}
