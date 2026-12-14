/* ==========================================================================
   ГОККВД — общий портал: аккаунт в шапке, версия для слабовидящих,
   чат-помощник и уведомления. Подключается на всех страницах после api.js.
   ========================================================================== */
(function () {
  "use strict";

  var api = window.GOKKV_API;
  if (!api) return;

  var ICONS = {
    user: '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
    logout: '<path d="M10 5H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h5"/><path d="M15 8l4 4-4 4M9 12h10"/>',
    chat: '<path d="M4.5 5.5h15v10h-8l-4.5 3v-3H4.5v-10Z"/><path d="M8 9h8M8 12h5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    send: '<path d="M4 12 20 4l-4 16-4-6-8-2Z"/>',
    shield: '<path d="M12 3 20 6v5.5c0 4.7-3.4 7.8-8 9.5-4.6-1.7-8-4.8-8-9.5V6l8-3Z"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5A2.5 2.5 0 0 1 20 22V5.5Z"/>',
    panel: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9h17M9 9v11"/>'
  };

  function svg(name, cls) {
    return '<svg class="' + (cls || "icon") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || "") + "</svg>";
  }

  function el(html) {
    var template = document.createElement("template");
    template.innerHTML = html.trim();
    return template.content.firstElementChild;
  }

  function currentPage() {
    var file = location.pathname.split("/").pop() || "index.html";
    return file;
  }

  /* ------------------------------------------------------------------ */
  /* Уведомления (toast)                                                */
  /* ------------------------------------------------------------------ */
  var toastEl = null;
  var toastTimer = null;
  function toast(message, type) {
    if (!toastEl) {
      toastEl = el('<div class="portal-toast" role="status" aria-live="polite"></div>');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = message;
    toastEl.classList.toggle("error", type === "error");
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("is-visible"); }, 4200);
  }

  /* ------------------------------------------------------------------ */
  /* Версия для слабовидящих                                            */
  /* ------------------------------------------------------------------ */
  var A11Y_KEYS = {
    font: "gokkv-a11y-font",
    contrast: "gokkv-a11y-contrast",
    images: "gokkv-a11y-images"
  };

  function readPref(key, fallback) {
    try {
      var value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function writePref(key, value) {
    try { localStorage.setItem(key, value); } catch (error) { /* приватный режим */ }
  }

  var a11y = {
    font: readPref(A11Y_KEYS.font, "normal"),
    contrast: readPref(A11Y_KEYS.contrast, "0") === "1",
    images: readPref(A11Y_KEYS.images, "1") !== "0"
  };

  function applyA11y() {
    var root = document.documentElement;
    root.classList.toggle("a11y-font-large", a11y.font === "large");
    root.classList.toggle("a11y-font-xlarge", a11y.font === "xlarge");
    root.classList.toggle("a11y-contrast", a11y.contrast);
    root.classList.toggle("a11y-no-images", !a11y.images);
    writePref(A11Y_KEYS.font, a11y.font);
    writePref(A11Y_KEYS.contrast, a11y.contrast ? "1" : "0");
    writePref(A11Y_KEYS.images, a11y.images ? "1" : "0");
    syncA11yPanel();
  }

  var a11yPanel = null;
  function buildA11yPanel() {
    a11yPanel = el(
      '<div class="a11y-panel" hidden role="dialog" aria-modal="false" aria-label="Настройки версии для слабовидящих">' +
        '<div class="a11y-panel-head"><strong>Версия для слабовидящих</strong>' +
          '<button type="button" data-a11y-close aria-label="Закрыть настройки">' + svg("close") + "</button></div>" +
        '<div class="a11y-controls">' +
          '<button type="button" data-a11y-font="normal">Обычный шрифт</button>' +
          '<button type="button" data-a11y-font="large">Крупный шрифт</button>' +
          '<button type="button" data-a11y-font="xlarge">Очень крупный</button>' +
          '<button type="button" data-a11y-contrast>Контраст</button>' +
          '<button type="button" data-a11y-images class="wide">Изображения</button>' +
          '<button type="button" data-a11y-reset class="wide">Сбросить настройки</button>' +
        "</div>" +
        '<p class="a11y-hint">Настройки применяются ко всем страницам сайта и сохраняются в браузере.</p>' +
      "</div>"
    );
    document.body.appendChild(a11yPanel);

    a11yPanel.addEventListener("click", function (event) {
      var button = event.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-a11y-close")) {
        a11yPanel.hidden = true;
        return;
      }
      var font = button.getAttribute("data-a11y-font");
      if (font) {
        a11y.font = font;
        applyA11y();
        return;
      }
      if (button.hasAttribute("data-a11y-contrast")) {
        a11y.contrast = !a11y.contrast;
        applyA11y();
        return;
      }
      if (button.hasAttribute("data-a11y-images")) {
        a11y.images = !a11y.images;
        applyA11y();
        return;
      }
      if (button.hasAttribute("data-a11y-reset")) {
        a11y = { font: "normal", contrast: false, images: true };
        applyA11y();
        toast("Настройки отображения сброшены");
      }
    });
  }

  function syncA11yPanel() {
    if (!a11yPanel) return;
    Array.prototype.forEach.call(a11yPanel.querySelectorAll("[data-a11y-font]"), function (button) {
      button.setAttribute("aria-pressed", button.getAttribute("data-a11y-font") === a11y.font ? "true" : "false");
    });
    var contrast = a11yPanel.querySelector("[data-a11y-contrast]");
    if (contrast) contrast.setAttribute("aria-pressed", a11y.contrast ? "true" : "false");
    var images = a11yPanel.querySelector("[data-a11y-images]");
    if (images) {
      images.setAttribute("aria-pressed", a11y.images ? "true" : "false");
      images.textContent = a11y.images ? "Изображения включены" : "Изображения отключены";
    }
  }

  function toggleA11yPanel() {
    if (!a11yPanel) buildA11yPanel();
    syncA11yPanel();
    a11yPanel.hidden = !a11yPanel.hidden;
    if (!a11yPanel.hidden) {
      var first = a11yPanel.querySelector("button");
      if (first) first.focus();
    }
  }

  applyA11y();

  document.addEventListener("click", function (event) {
    var trigger = event.target.closest("[data-a11y]");
    if (trigger) {
      event.preventDefault();
      toggleA11yPanel();
    }
  });

  /* ------------------------------------------------------------------ */
  /* Аккаунт в шапке                                                    */
  /* ------------------------------------------------------------------ */
  var accountWrap = null;

  function accountMarkup(user) {
    if (!user) return "";
    var name = user.full_name || user.email || "Администратор";
    var isAdmin = user.role === "admin";
    var shortName = isAdmin ? "Админ" : name.split(" ").slice(0, 2).join(" ");
    var subline = isAdmin ? (user.email || api.roleLabel(user.role)) : api.roleLabel(user.role);
    if (subline.trim() === shortName.trim()) subline = user.email || "";
    var menu = '<a href="admin.html">' + svg("panel") + "Панель администратора</a>";
    menu += '<button type="button" class="danger" data-account-logout>' + svg("logout") + "Выйти</button>";
    return '<div class="account-menu-wrap">' +
      '<button class="header-account" type="button" aria-haspopup="true" aria-expanded="false" title="Меню администратора">' +
        svg("user") +
        '<span><span class="account-name">' + api.text(shortName) + "</span>" +
        '<span class="account-role">' + api.text(subline) + "</span></span>" +
      "</button>" +
      '<div class="account-menu" hidden>' +
        '<div class="account-menu-head"><strong>' + api.text(name) + "</strong><span>" + api.text(user.email) + "</span></div>" +
        menu +
      "</div></div>";
  }

  function renderAccount(user) {
    document.body.classList.toggle("is-auth", Boolean(user));
    var actions = document.querySelector(".header-actions");
    if (actions) {
      if (accountWrap && accountWrap.parentNode) accountWrap.remove();
      accountWrap = null;
      if (user) {
        accountWrap = el(accountMarkup(user));
        var burger = actions.querySelector(".burger");
        actions.insertBefore(accountWrap, burger || null);
      }
    }
    var mobileNav = document.querySelector(".mobile-nav");
    if (mobileNav) {
      var link = mobileNav.querySelector("[data-mobile-account]");
      if (!user) {
        if (link) link.remove();
        return;
      }
      if (!link) {
        link = document.createElement("a");
        link.setAttribute("data-mobile-account", "");
        mobileNav.appendChild(link);
      }
      link.href = "admin.html";
      link.textContent = "Панель администратора";
    }
  }

  document.addEventListener("click", function (event) {
    var logout = event.target.closest("[data-account-logout]");
    if (logout) {
      event.preventDefault();
      api.logout().then(function () {
        toast("Вы вышли из личного кабинета");
        setTimeout(function () { location.href = "index.html"; }, 350);
      }).catch(function (error) {
        toast(error.message, "error");
      });
      return;
    }
    var toggle = event.target.closest(".header-account[aria-haspopup]");
    if (toggle) {
      var wrap = toggle.closest(".account-menu-wrap");
      var menu = wrap && wrap.querySelector(".account-menu");
      if (menu) {
        menu.hidden = !menu.hidden;
        toggle.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
      }
      return;
    }
    if (!event.target.closest(".account-menu-wrap")) {
      Array.prototype.forEach.call(document.querySelectorAll(".account-menu"), function (menu) {
        menu.hidden = true;
      });
      Array.prototype.forEach.call(document.querySelectorAll(".header-account[aria-haspopup]"), function (button) {
        button.setAttribute("aria-expanded", "false");
      });
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && a11yPanel && !a11yPanel.hidden) {
      a11yPanel.hidden = true;
    }
  });

  /* ------------------------------------------------------------------ */
  /* Чат-помощник                                                       */
  /* ------------------------------------------------------------------ */
  var CHAT_EXCLUDE = ["admin.html", "login.html"];
  var chatPanel = null;
  var chatBody = null;

  function addChatMessage(text, who, links) {
    if (!chatBody) return;
    var message = el('<div class="chat-msg ' + (who === "user" ? "user" : "bot") + '"></div>');
    message.textContent = text;
    if (links && links.length) {
      var wrap = document.createElement("p");
      wrap.style.marginTop = "6px";
      links.forEach(function (link, index) {
        if (index) wrap.appendChild(document.createTextNode(" · "));
        var anchor = document.createElement("a");
        anchor.href = link.href;
        anchor.textContent = link.label;
        wrap.appendChild(anchor);
      });
      message.appendChild(wrap);
    }
    chatBody.appendChild(message);
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function buildChat() {
    chatPanel = el(
      '<div class="chat-panel" hidden role="dialog" aria-label="Чат-помощник">' +
        '<div class="chat-head">' +
          '<span class="chat-avatar">' + svg("chat") + "</span>" +
          "<span><strong>Чат-помощник</strong><span>График, адреса, подготовка к анализам</span></span>" +
          '<button class="chat-close" type="button" data-chat-close aria-label="Закрыть чат">' + svg("close") + "</button>" +
        "</div>" +
        '<div class="chat-body" aria-live="polite"></div>' +
        '<div class="chat-quick">' +
          '<button type="button" data-chat-quick="Какой график работы?">График работы</button>' +
          '<button type="button" data-chat-quick="Как добраться до диспансера?">Адреса</button>' +
          '<button type="button" data-chat-quick="Как подготовиться к анализам?">Подготовка</button>' +
          '<button type="button" data-chat-quick="Сколько стоят платные услуги?">Цены</button>' +
        "</div>" +
        '<form class="chat-form"><input type="text" name="message" placeholder="Задайте вопрос…" autocomplete="off" aria-label="Вопрос чат-помощнику">' +
          '<button type="submit" aria-label="Отправить">' + svg("send") + "</button></form>" +
      "</div>"
    );
    document.body.appendChild(chatPanel);
    chatBody = chatPanel.querySelector(".chat-body");
    addChatMessage("Здравствуйте! Подскажу график работы, адреса отделений, порядок подготовки к анализам и стоимость услуг. Для записи используйте раздел «Запись на приём».");

    chatPanel.querySelector("[data-chat-close]").addEventListener("click", function () {
      chatPanel.hidden = true;
    });
    chatPanel.addEventListener("click", function (event) {
      var quick = event.target.closest("[data-chat-quick]");
      if (quick) sendChat(quick.getAttribute("data-chat-quick"));
    });
    chatPanel.querySelector(".chat-form").addEventListener("submit", function (event) {
      event.preventDefault();
      var input = event.currentTarget.querySelector("input");
      var value = input.value.trim();
      if (!value) return;
      input.value = "";
      sendChat(value);
    });
  }

  function sendChat(text) {
    if (!chatPanel) buildChat();
    addChatMessage(text, "user");
    var form = chatPanel.querySelector(".chat-form");
    var button = form.querySelector("button");
    button.disabled = true;
    api.post("/api/chat", { message: text }).then(function (data) {
      addChatMessage(data.answer || "Ответ не получен.", "bot", data.links || []);
    }).catch(function (error) {
      addChatMessage("Не удалось получить ответ. Позвоните в регистратуру 8 (0152) 55-09-02.", "bot");
    }).finally(function () {
      button.disabled = false;
    });
  }

  function initChat() {
    if (CHAT_EXCLUDE.indexOf(currentPage()) !== -1) return;
    var fab = el('<button class="chat-fab" type="button" aria-label="Открыть чат-помощник">' +
      svg("chat") + "<span>Задать вопрос</span></button>");
    document.body.appendChild(fab);
    fab.addEventListener("click", function () {
      if (!chatPanel) buildChat();
      chatPanel.hidden = false;
      var input = chatPanel.querySelector("input");
      if (input) input.focus();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Настройки сайта и запуск                                           */
  /* ------------------------------------------------------------------ */
  function applySettings(settings) {
    if (!settings) return;
    Array.prototype.forEach.call(document.querySelectorAll("[data-setting]"), function (node) {
      var key = node.getAttribute("data-setting");
      if (settings[key]) node.textContent = settings[key];
    });
  }

  function ready() {
    renderAccount(null);
    initChat();
    api.me().then(function (data) {
      renderAccount(data.user);
      applySettings(data.settings);
      document.dispatchEvent(new CustomEvent("gokkv:auth", { detail: data }));
    }).catch(function () {
      renderAccount(null);
      document.dispatchEvent(new CustomEvent("gokkv:auth", { detail: { user: null, settings: {} } }));
    });
  }

  window.GOKKV_PORTAL = {
    toast: toast,
    toggleA11yPanel: toggleA11yPanel,
    refreshAccount: function () {
      return api.me().then(function (data) {
        renderAccount(data.user);
        return data;
      });
    }
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", ready);
  } else {
    ready();
  }
})();
