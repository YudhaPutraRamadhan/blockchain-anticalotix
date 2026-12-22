"use strict";

function copyText(text, btn) {
  if (!navigator.clipboard) {
    window.prompt("Salin payload QR berikut:", text);
    return;
  }
  navigator.clipboard.writeText(text).then(() => {
    if (!btn) return;
    const orig = btn.textContent;
    btn.textContent = "Tersalin!";
    setTimeout(() => {
      btn.textContent = orig;
    }, 1500);
  });
}

function fillGatekeeperAddress(selectEl, inputId) {
  const input = document.getElementById(inputId);
  if (input && selectEl.value) {
    input.value = selectEl.value;
  }
}
