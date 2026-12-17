const buttons = document.querySelectorAll(".switch button");
for (const button of buttons) {
  button.addEventListener("click", () => {
    for (const option of buttons) {
      const selected = option === button;
      option.setAttribute("aria-pressed", String(selected));
      document.getElementById(option.getAttribute("aria-controls")).hidden =
        !selected;
    }
  });
}
