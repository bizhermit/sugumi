import { loadI18n } from "../../../web/_client/i18n.ts";

const { t } = await loadI18n("form");

for (const password of document.querySelectorAll<HTMLInputElement>('input[type="password"]')) {
  const toggleButton = document.createElement("button");
  toggleButton.type = "button";
  toggleButton.textContent = t("form.password.show");
  toggleButton.setAttribute("aria-pressed", "false");
  toggleButton.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggleButton.setAttribute("aria-pressed", String(show));
  });
  (password.closest("label") ?? password).after(toggleButton);

  // 表示したまま送信した場合は、ブラウザがパスワードの保存を提案しないことがある。
  password.form?.addEventListener("submit", () => {
    password.type = "password";
    toggleButton.setAttribute("aria-pressed", "false");
  });
}
