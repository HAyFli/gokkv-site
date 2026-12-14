/* ГОККВД — служебный вход Главного Администратора. */
(function () {
  "use strict";

  var api = window.GOKKV_API;
  if (!api) return;

  var $ = function (selector, context) { return (context || document).querySelector(selector); };
  var $$ = function (selector, context) {
    return Array.prototype.slice.call((context || document).querySelectorAll(selector));
  };

  function message(node, text, type) {
    if (!node) return;
    node.textContent = text;
    node.className = "form-message " + (type || "ok");
    node.hidden = false;
  }

  function clearMessage(node) {
    if (node) node.hidden = true;
  }

  function safeNext() {
    var params = new URLSearchParams(location.search);
    var next = params.get("next") || "";
    if (/^[a-z0-9_-]+\.html(#[a-z0-9_-]+)?$/i.test(next)) return next;
    return "";
  }

  function redirectAfterAuth() {
    var next = safeNext();
    location.href = next || "admin.html";
  }

  /* ---------- демонстрационный доступ ---------- */
  $$("[data-demo-email]").forEach(function (button) {
    button.addEventListener("click", function () {
      var email = $("#loginEmail");
      var password = $("#loginPassword");
      if (email) email.value = button.getAttribute("data-demo-email");
      if (password) password.value = button.getAttribute("data-demo-password");
      if (email) email.focus();
    });
  });

  /* ---------- вход ---------- */
  var loginForm = $("#loginForm");
  if (loginForm) {
    loginForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var node = $("#loginMessage");
      var button = loginForm.querySelector('button[type="submit"]');
      clearMessage(node);
      button.disabled = true;
      button.textContent = "Проверяем…";
      api.login($("#loginEmail").value.trim(), $("#loginPassword").value)
        .then(function (data) {
          if (!data.user || data.user.role !== "admin") {
            throw new Error("Доступ разрешён только Главному Администратору.");
          }
          message(node, "Вход выполнен. Открываем панель администратора…", "ok");
          if (window.GOKKV_PORTAL) window.GOKKV_PORTAL.toast("Добро пожаловать, " + (data.user.full_name || data.user.email));
          setTimeout(function () { redirectAfterAuth(); }, 450);
        })
        .catch(function (error) {
          message(node, error.message, "err");
          button.disabled = false;
          button.textContent = "Войти";
        });
    });
  }

  /* ---------- если администратор уже вошёл ---------- */
  document.addEventListener("gokkv:auth", function (event) {
    var user = event.detail && event.detail.user;
    var box = $("#authSession");
    if (!user || !box || user.role !== "admin") return;
    box.hidden = false;
    box.innerHTML = "";
    var title = document.createElement("strong");
    title.textContent = "Вы уже вошли как " + (user.full_name || user.email);
    var text = document.createElement("p");
    text.textContent = "Роль: Главный Администратор.";
    var link = document.createElement("a");
    link.className = "btn btn-primary btn-sm mt-8";
    link.href = "admin.html";
    link.textContent = "Открыть панель администратора";
    box.appendChild(title);
    box.appendChild(text);
    box.appendChild(link);
  });
})();
