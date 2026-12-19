/**
 * The few scripts of the editorial backend (the pages work without them): confirmations, copy buttons,
 * autosubmitting selects, the password prompt, flash toasts and a warning before leaving unsaved edits.
 */

function toast(text: string): void {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.classList.add("is-leaving"), 2600);
  setTimeout(() => el.remove(), 3000);
}

// Flash message of the last action.
const flash = document.querySelector<HTMLElement>("[data-flash]");
if (flash) {
  setTimeout(() => flash.classList.add("is-leaving"), 2600);
  setTimeout(() => flash.remove(), 3000);
}

let dirty = false;

document.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  const question = form.dataset.confirm;
  if (question && !confirm(question)) return e.preventDefault();
  const passwordQuestion = form.dataset.passwordPrompt;
  if (passwordQuestion) {
    const password = prompt(passwordQuestion);
    if (!password) return e.preventDefault();
    (form.elements.namedItem("password") as HTMLInputElement).value = password;
  }
  // No double submits. (Disabling the buttons would drop the clicked one's name=value from the form data.)
  if (form.dataset.busy) return e.preventDefault();
  form.dataset.busy = "1";
  dirty = false;
});
// Back to a page from the history cache: its forms are usable again.
addEventListener("pageshow", () => document.querySelectorAll<HTMLFormElement>("form[data-busy]").forEach((f) => delete f.dataset.busy));

document.addEventListener("click", (e) => {
  const button = (e.target as Element).closest<HTMLElement>("[data-copy]");
  if (!button) return;
  navigator.clipboard.writeText(button.dataset.copy ?? "").then(
    () => toast(button.dataset.copied ?? "Kopiert"),
    () => toast("Kopieren nicht möglich"),
  );
});

document.addEventListener("change", (e) => {
  const el = e.target as HTMLElement;
  if (el.matches("select[data-autosubmit]")) (el as HTMLSelectElement).form?.requestSubmit();
  if (el.closest("form[data-dirty-guard]")) dirty = true;
});
document.addEventListener("input", (e) => {
  if ((e.target as HTMLElement).closest("form[data-dirty-guard]")) dirty = true;
});
addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});
